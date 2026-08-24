/**
 * ════════════════════════════════════════════════════════════════════════════
 *  CUFE / CUDE — Código Único de Facturación / de Documento Electrónico
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Anexo Técnico de Factura Electrónica de Venta (DIAN), sección "Generación
 * del CUFE". La cadena se concatena SIN separadores, SIN espacios y en orden
 * estricto; luego se aplica SHA-384 y se representa en hexadecimal minúscula
 * (96 caracteres).
 *
 *  CUFE (Factura de venta, tipo 01/02/03):
 *    NumFac + FecFac + HorFac + ValFac
 *          + CodImp1 + ValImp1 + CodImp2 + ValImp2 + CodImp3 + ValImp3
 *          + ValTot + NitFE + NumAdq + ClTec + TipoAmbiente
 *
 *  CUDE (Notas crédito 91 / débito 92):  idéntico, pero el penúltimo campo
 *    es el **Software PIN** en lugar de la Clave Técnica.
 *
 * Detalle de cada campo:
 *   NumFac       Número completo del documento: prefijo + consecutivo (p.ej. SETP990000001)
 *   FecFac       Fecha de emisión  "YYYY-MM-DD"
 *   HorFac       Hora de emisión   "HH:MM:SS-05:00"  (zona horaria obligatoria)
 *   ValFac       Valor bruto antes de impuestos (LineExtensionAmount) 2 decimales
 *   CodImpN      Código del impuesto: 01=IVA, 04=INC, 03=ICA  (siempre los tres)
 *   ValImpN      Valor del impuesto N con 2 decimales; "0.00" si no aplica
 *   ValTot       Valor total del documento (PayableAmount) 2 decimales
 *   NitFE        NIT del emisor SIN dígito de verificación y sin puntos/guiones
 *   NumAdq       Número de documento del adquiriente SIN dígito de verificación
 *   ClTec/PIN    Clave técnica de la resolución (CUFE) o Software PIN (CUDE)
 *   TipoAmbiente 1 = Producción, 2 = Habilitación
 */
import { createHash } from 'node:crypto';
import { CUFE_IMPUESTOS, USA_CUDE } from '../config/constants.js';
import { fmtCufe } from '../utils/money.js';
import { ValidationError } from '../core/errors.js';
import type { TipoDocumento, TipoCodigoUnico } from '../types/dian.js';

export interface DatosCufe {
  numeroDocumento: string;
  fechaEmision: string;
  horaEmision: string;
  subtotal: number;
  totalIva?: number;
  totalInc?: number;
  totalIca?: number;
  totalAPagar: number;
  nitEmisor: string;
  docAdquiriente: string;
  ambiente: string;
  claveTecnicaOPin?: string;
}

export interface DatosCodigoUnico extends DatosCufe {
  tipoDocumento: TipoDocumento;
  claveTecnica?: string | null;
  softwarePin?: string | null;
}

/** Normaliza: quita puntos, guiones y espacios de un identificador tributario. */
export const normalizarNit = (nit: string | number | null | undefined): string => String(nit ?? '').replace(/[^0-9A-Za-z]/g, '');

/**
 * Normaliza un campo de la cadena: convierte a string y elimina cualquier
 * espacio en blanco intermedio o de borde. La DIAN rechaza el documento si el
 * hash difiere por un solo carácter.
 */
const campo = (valor: unknown, nombre: string): string => {
  if (valor === null || valor === undefined || valor === '') {
    throw new ValidationError(`Campo obligatorio del CUFE ausente: ${nombre}`);
  }
  return String(valor).replace(/\s+/g, '');
};

/**
 * Construye la cadena base del CUFE/CUDE.
 * Se devuelve por separado para poder persistirla y auditar rechazos.
 *
 * @param {object} d
 * @param {string} d.numeroDocumento   Prefijo + consecutivo, sin espacios
 * @param {string} d.fechaEmision      "YYYY-MM-DD"
 * @param {string} d.horaEmision       "HH:MM:SS-05:00"
 * @param {number} d.subtotal          Valor bruto antes de impuestos
 * @param {number} d.totalIva
 * @param {number} d.totalInc          Impuesto nacional al consumo
 * @param {number} d.totalIca
 * @param {number} d.totalAPagar
 * @param {string} d.nitEmisor         Sin DV
 * @param {string} d.docAdquiriente    Sin DV
 * @param {string} d.claveTecnicaOPin  Clave técnica (CUFE) o Software PIN (CUDE)
 * @param {string} d.ambiente          "1" | "2"
 * @returns {string}
 */
export const construirCadenaCufe = (d: DatosCufe): string => {
  const impuestos: Record<string, number> = {
    '01': d.totalIva ?? 0,
    '04': d.totalInc ?? 0,
    '03': d.totalIca ?? 0,
  };

  const bloqueImpuestos = CUFE_IMPUESTOS
    .map((codigo) => `${codigo}${fmtCufe(impuestos[codigo])}`)
    .join('');

  return [
    campo(d.numeroDocumento, 'NumFac'),
    campo(d.fechaEmision, 'FecFac'),
    campo(d.horaEmision, 'HorFac'),
    fmtCufe(d.subtotal),
    bloqueImpuestos,
    fmtCufe(d.totalAPagar),
    campo(normalizarNit(d.nitEmisor), 'NitFE'),
    campo(normalizarNit(d.docAdquiriente), 'NumAdq'),
    campo(d.claveTecnicaOPin, 'ClTec/SoftwarePIN'),
    campo(d.ambiente, 'TipoAmbiente'),
  ].join('');
};

/** SHA-384 en hexadecimal minúscula (96 caracteres). */
export const sha384Hex = (cadena: string): string =>
  createHash('sha384').update(cadena, 'utf8').digest('hex');

/**
 * Calcula el CUFE o CUDE según el tipo de documento.
 *
 * @param {object} datos  Ver `construirCadenaCufe`, más `tipoDocumento`,
 *                        `claveTecnica` y `softwarePin`.
 * @returns {{ codigo: string, tipo: 'CUFE'|'CUDE', cadena: string }}
 */
export const calcularCodigoUnico = (
  datos: DatosCodigoUnico,
): { codigo: string; tipo: TipoCodigoUnico; cadena: string } => {
  const esCude = USA_CUDE.has(datos.tipoDocumento);
  const claveTecnicaOPin = esCude ? datos.softwarePin : datos.claveTecnica;

  if (!claveTecnicaOPin) {
    throw new ValidationError(
      esCude
        ? 'Falta el Software PIN necesario para calcular el CUDE.'
        : 'Falta la clave técnica de la resolución, necesaria para calcular el CUFE.',
    );
  }

  const cadena = construirCadenaCufe({ ...datos, claveTecnicaOPin: claveTecnicaOPin ?? undefined });
  return { codigo: sha384Hex(cadena), tipo: esCude ? 'CUDE' : 'CUFE', cadena };
};

/**
 * SoftwareSecurityCode — Anexo Técnico, sts:SoftwareSecurityCode.
 *   SHA-384(SoftwareID + SoftwarePIN + NumFac)
 */
export const calcularCodigoSeguridadSoftware = (
  { softwareId, softwarePin, numeroDocumento }:
  { softwareId: string; softwarePin: string; numeroDocumento: string },
): string =>
  sha384Hex(
    `${campo(softwareId, 'SoftwareID')}${campo(softwarePin, 'SoftwarePIN')}${campo(numeroDocumento, 'NumFac')}`,
  );

/**
 * Verifica un CUFE recibido contra los datos del documento.
 * Útil para validar documentos de terceros y para pruebas de regresión con
 * los vectores publicados en el Anexo Técnico.
 */
export const verificarCodigoUnico = (codigoEsperado: string, datos: DatosCodigoUnico) => {
  const { codigo, cadena } = calcularCodigoUnico(datos);
  return { valido: codigo === String(codigoEsperado).toLowerCase(), calculado: codigo, cadena };
};
