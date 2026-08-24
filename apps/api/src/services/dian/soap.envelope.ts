/**
 * Construcción de los sobres SOAP 1.2 del contrato `IWcfDianCustomerServices`.
 *
 * Operaciones cubiertas:
 *   SendBillSync      Validación previa síncrona (factura y notas)
 *   SendTestSetAsync  Envío del set de pruebas durante la habilitación
 *   SendBillAsync     Envío asíncrono (lotes)
 *   GetStatus         Consulta de estado por CUFE/CUDE
 *   GetStatusZip      Consulta que devuelve el ApplicationResponse comprimido
 */
import { randomUUID } from 'node:crypto';
import { NS, SOAP_ACTIONS, DIAN_ENDPOINTS } from '../../config/constants.js';
import { config } from '../../config/env.js';
import { timestampUtc } from '../../utils/datetime.js';
import { firmarSobreSoap } from './wsse.signer.js';
import type { CertificadoCargado } from '../../types/dian.js';

export type OperacionDian = keyof typeof SOAP_ACTIONS;

const NS_WSA = 'http://www.w3.org/2005/08/addressing';

/** Escapa contenido de texto para inyectarlo en el sobre. */
const esc = (valor: unknown): string =>
  String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * Ensambla el sobre SOAP sin firmar con el Timestamp y los Id de referencia.
 *
 * @param {string} operacion  Clave de SOAP_ACTIONS
 * @param {string} cuerpoXml  Contenido del soap:Body (elemento wcf:*)
 * @param {number} vigenciaSegundos  Ventana de validez del wsu:Timestamp
 */
const construirSobre = (
  operacion: OperacionDian, cuerpoXml: string, vigenciaSegundos = 60000,
) => {
  const idTimestamp = `TS-${randomUUID()}`;
  const idBody = `Body-${randomUUID()}`;
  const ahora = new Date();
  const expira = new Date(ahora.getTime() + vigenciaSegundos * 1000);
  const endpoint = (DIAN_ENDPOINTS as Record<string, string>)[config.dian.ambiente]!;

  const sobre =
    `<soap:Envelope xmlns:soap="${NS.soap}" xmlns:wcf="${NS.wcf}">` +
      '<soap:Header>' +
        `<wsa:Action xmlns:wsa="${NS_WSA}">${SOAP_ACTIONS[operacion]}</wsa:Action>` +
        `<wsa:To xmlns:wsa="${NS_WSA}" xmlns:wsu="${NS.wsu}" wsu:Id="To-${randomUUID()}">` +
          `${endpoint}</wsa:To>` +
        `<wsse:Security xmlns:wsse="${NS.wsse}" xmlns:wsu="${NS.wsu}" soap:mustUnderstand="true">` +
          `<wsu:Timestamp wsu:Id="${idTimestamp}">` +
            `<wsu:Created>${timestampUtc(ahora)}</wsu:Created>` +
            `<wsu:Expires>${timestampUtc(expira)}</wsu:Expires>` +
          '</wsu:Timestamp>' +
        '</wsse:Security>' +
      '</soap:Header>' +
      `<soap:Body xmlns:wsu="${NS.wsu}" wsu:Id="${idBody}">` +
        cuerpoXml +
      '</soap:Body>' +
    '</soap:Envelope>';

  return { sobre, ids: { idTimestamp, idBody }, endpoint, action: SOAP_ACTIONS[operacion] };
};

/**
 * Construye y firma el sobre de una operación.
 *
 * @param {string} operacion
 * @param {string} cuerpoXml
 * @param {object} certificado  Resultado de `cargarCertificado`
 * @returns {{ xml: string, endpoint: string, action: string }}
 */
export const construirSobreFirmado = (
  operacion: OperacionDian, cuerpoXml: string, certificado: CertificadoCargado,
): { xml: string; endpoint: string; action: string } => {
  const { sobre, ids, endpoint, action } = construirSobre(operacion, cuerpoXml);
  return { xml: firmarSobreSoap(sobre, certificado, ids), endpoint, action };
};

// ─── Cuerpos por operación ──────────────────────────────────────────────────

/** SendBillSync(fileName, contentFile) — validación previa síncrona. */
export const cuerpoSendBillSync = ({ nombreZip, zipBase64 }: { nombreZip: string; zipBase64: string }): string =>
  '<wcf:SendBillSync>' +
    `<wcf:fileName>${esc(nombreZip)}</wcf:fileName>` +
    `<wcf:contentFile>${zipBase64}</wcf:contentFile>` +
  '</wcf:SendBillSync>';

/** SendBillAsync(fileName, contentFile) — devuelve un ZipKey para consultar. */
export const cuerpoSendBillAsync = ({ nombreZip, zipBase64 }: { nombreZip: string; zipBase64: string }): string =>
  '<wcf:SendBillAsync>' +
    `<wcf:fileName>${esc(nombreZip)}</wcf:fileName>` +
    `<wcf:contentFile>${zipBase64}</wcf:contentFile>` +
  '</wcf:SendBillAsync>';

/** SendTestSetAsync(fileName, contentFile, testSetId) — fase de habilitación. */
export const cuerpoSendTestSetAsync = (
  { nombreZip, zipBase64, nitEmisor, testSetId }:
  { nombreZip: string; zipBase64: string; nitEmisor: string; testSetId: string },
): string =>
  '<wcf:SendTestSetAsync>' +
    `<wcf:fileName>${esc(nombreZip)}</wcf:fileName>` +
    `<wcf:contentFile>${zipBase64}</wcf:contentFile>` +
    `<wcf:testSetId>${esc(testSetId)}</wcf:testSetId>` +
    `<wcf:providerCode>${esc(nitEmisor)}</wcf:providerCode>` +
  '</wcf:SendTestSetAsync>';

/** GetStatus(trackId) — trackId es el CUFE/CUDE del documento. */
export const cuerpoGetStatus = ({ trackId }: { trackId: string }): string =>
  `<wcf:GetStatus><wcf:trackId>${esc(trackId)}</wcf:trackId></wcf:GetStatus>`;

/** GetStatusZip(trackId) — devuelve el ApplicationResponse dentro de un ZIP. */
export const cuerpoGetStatusZip = ({ trackId }: { trackId: string }): string =>
  `<wcf:GetStatusZip><wcf:trackId>${esc(trackId)}</wcf:trackId></wcf:GetStatusZip>`;
