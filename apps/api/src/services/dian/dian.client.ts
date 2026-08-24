/**
 * Cliente HTTPS/SOAP hacia el Web Service de Validación Previa de la DIAN.
 *
 * Responsabilidades: transporte, reintentos con backoff, clasificación de
 * fallos (recuperable -> contingencia) y bitácora en `dian_transacciones`.
 * El parseo semántico vive en `response.parser.js`.
 */
import axios from 'axios';
import https from 'node:https';
import { config } from '../../config/env.js';
import { logger } from '../../core/logger.js';
import { DianTransportError, mensajeDeError } from '../../core/errors.js';
import { cargarCertificado } from '../signature/certificate.js';
import { registrarTransaccion } from '../../db/queries/facturas.queries.js';
import { parsearRespuestaDian } from './response.parser.js';
import type { RespuestaDian } from '../../types/dian.js';
import type { OperacionDian } from './soap.envelope.js';

export interface OpcionesInvocacion {
  operacion: OperacionDian;
  cuerpoXml: string;
  facturaId?: number | null;
  reintentos?: number;
}
import {
  construirSobreFirmado, cuerpoSendBillSync, cuerpoSendBillAsync,
  cuerpoSendTestSetAsync, cuerpoGetStatus, cuerpoGetStatusZip,
} from './soap.envelope.js';

/** Agente HTTPS con keep-alive: la DIAN penaliza el handshake repetido. */
const agente = new https.Agent({
  keepAlive: true,
  maxSockets: 8,
  minVersion: 'TLSv1.2',
});

const http = axios.create({
  timeout: config.dian.timeoutMs,
  httpsAgent: agente,
  maxContentLength: 50 * 1024 * 1024,
  maxBodyLength: 50 * 1024 * 1024,
  // La DIAN devuelve 500 con SOAP Fault en el cuerpo: no lo tratamos como
  // error de axios para poder leer el detalle.
  validateStatus: (status) => status >= 200 && status < 600,
  responseType: 'text',
  transitional: { silentJSONParsing: false },
});

/** Códigos de red que justifican reintento y, agotados, contingencia. */
const CODIGOS_RECUPERABLES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNABORTED',
  'EAI_AGAIN', 'ENOTFOUND', 'EPIPE', 'ERR_SOCKET_CONNECTION_TIMEOUT',
]);

const esperar = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * Ejecuta una operación SOAP con reintentos exponenciales.
 *
 * @param {object} opciones
 * @param {string} opciones.operacion   Clave de SOAP_ACTIONS
 * @param {string} opciones.cuerpoXml   Contenido del soap:Body
 * @param {number} [opciones.facturaId] Para la bitácora
 * @param {number} [opciones.reintentos]
 * @returns {Promise<object>} Respuesta parseada
 */
export const invocar = async (
  { operacion, cuerpoXml, facturaId = null, reintentos = 3 }: OpcionesInvocacion,
): Promise<RespuestaDian> => {
  const certificado = await cargarCertificado();
  const { xml, endpoint, action } = construirSobreFirmado(operacion, cuerpoXml, certificado);

  let ultimoError: unknown = null;

  for (let intento = 1; intento <= reintentos; intento += 1) {
    const inicio = Date.now();
    let respuesta: { status: number; data: unknown } | null = null;

    try {
      const respuestaHttp = await http.post(endpoint, xml, {
        headers: {
          'Content-Type': `application/soap+xml;charset=UTF-8;action="${action}"`,
          Accept: 'application/soap+xml, text/xml',
          'User-Agent': 'FactElecCOL/1.0 (Software Propio)',
        },
      });
      respuesta = { status: respuestaHttp.status, data: respuestaHttp.data };

      const duracionMs = Date.now() - inicio;

      // 5xx sin cuerpo SOAP interpretable -> reintentar.
      if (respuestaHttp.status >= 500 && !String(respuestaHttp.data).includes('Envelope')) {
        throw new DianTransportError(
          `La DIAN respondió HTTP ${respuestaHttp.status} sin sobre SOAP.`,
          { recuperable: true, httpStatus: respuestaHttp.status },
        );
      }

      const parseada = parsearRespuestaDian(String(respuestaHttp.data));

      await registrarTransaccion({
        facturaId, operacion, httpStatus: respuestaHttp.status,
        exitosa: parseada.aprobado, duracionMs,
        requestSoap: xml, responseSoap: String(respuestaHttp.data),
        errorDetalle: parseada.errores.join(' | ') || null,
      }).catch((e) => logger.warn('No se pudo registrar la transacción DIAN', { error: e.message }));

      logger.info('Respuesta DIAN recibida', {
        operacion, intento, httpStatus: respuestaHttp.status, duracionMs,
        codigo: parseada.codigo, esValida: parseada.esValida,
      });

      return parseada;
    } catch (error) {
      ultimoError = error;
      const duracionMs = Date.now() - inicio;
      const err = error as { code?: string; message?: string; cause?: { code?: string } };
      const codigoRed = err.code ?? err.cause?.code;
      const recuperable =
        error instanceof DianTransportError
          ? error.recuperable
          : CODIGOS_RECUPERABLES.has(codigoRed ?? '') || axios.isAxiosError(error);

      await registrarTransaccion({
        facturaId, operacion, httpStatus: respuesta?.status ?? null,
        exitosa: false, duracionMs,
        requestSoap: xml, responseSoap: respuesta ? String(respuesta.data) : null,
        errorDetalle: `${codigoRed ?? 'ERROR'}: ${err.message ?? String(error)}`,
      }).catch(() => {});

      logger.warn('Falló la invocación a la DIAN', {
        operacion, intento, recuperable, codigo: codigoRed, error: err.message ?? String(error),
      });

      if (!recuperable || intento === reintentos) break;

      // Backoff exponencial con jitter: 1s, 2s, 4s (±25%).
      const espera = 2 ** (intento - 1) * 1000;
      await esperar(espera + Math.random() * espera * 0.5);
    }
  }

  if (ultimoError instanceof DianTransportError) throw ultimoError;
  throw new DianTransportError(
    `No fue posible comunicarse con la DIAN tras ${reintentos} intentos: ${mensajeDeError(ultimoError)}`,
    { cause: ultimoError, recuperable: true },
  );
};

/**
 * Envía un documento a validación previa síncrona.
 *
 * @param {{ nombreZip: string, zipBase64: string, facturaId?: number }} d
 */
export const enviarFacturaSincrona = (
  { nombreZip, zipBase64, facturaId }: { nombreZip: string; zipBase64: string; facturaId?: number },
): Promise<RespuestaDian> =>
  invocar({
    operacion: 'SendBillSync',
    cuerpoXml: cuerpoSendBillSync({ nombreZip, zipBase64 }),
    facturaId,
  });

/** Envío asíncrono (lotes). Devuelve un ZipKey para consultar después. */
export const enviarFacturaAsincrona = (
  { nombreZip, zipBase64, facturaId }: { nombreZip: string; zipBase64: string; facturaId?: number },
): Promise<RespuestaDian> =>
  invocar({
    operacion: 'SendBillAsync',
    cuerpoXml: cuerpoSendBillAsync({ nombreZip, zipBase64 }),
    facturaId,
  });

/** Envío del set de pruebas durante la fase de habilitación. */
export const enviarSetPruebas = (
  { nombreZip, zipBase64, facturaId }: { nombreZip: string; zipBase64: string; facturaId?: number },
): Promise<RespuestaDian> =>
  invocar({
    operacion: 'SendTestSetAsync',
    cuerpoXml: cuerpoSendTestSetAsync({
      nombreZip, zipBase64,
      nitEmisor: config.emisor.nit,
      testSetId: config.dian.testSetId ?? '',
    }),
    facturaId,
  });

/** Consulta el estado de un documento por su CUFE/CUDE. */
export const consultarEstado = (
  { trackId, facturaId }: { trackId: string; facturaId?: number },
): Promise<RespuestaDian> =>
  invocar({ operacion: 'GetStatus', cuerpoXml: cuerpoGetStatus({ trackId }), facturaId });

/** Consulta que devuelve el ApplicationResponse comprimido. */
export const consultarEstadoZip = (
  { trackId, facturaId }: { trackId: string; facturaId?: number },
): Promise<RespuestaDian> =>
  invocar({ operacion: 'GetStatusZip', cuerpoXml: cuerpoGetStatusZip({ trackId }), facturaId });
