/**
 * Empaquetado ZIP en memoria (adm-zip). La DIAN recibe el XML firmado
 * comprimido y codificado en Base64 dentro del sobre SOAP; nunca se escribe
 * a disco para el envío.
 *
 * Convención de nombres del Anexo Técnico:
 *   Archivo XML  ->  <tipo><NIT(10)><consecutivo(8) hex>.xml   (ver `nombreArchivoXml`)
 *   Archivo ZIP  ->  mismo nombre con extensión .zip
 */
import AdmZip from 'adm-zip';
import { TIPO_DOC } from '../../config/constants.js';

/** Prefijo del nombre de archivo según el tipo de documento. */
const PREFIJO_ARCHIVO: Record<string, string> = {
  [TIPO_DOC.FACTURA_VENTA]: 'fv',
  [TIPO_DOC.FACTURA_EXPORTACION]: 'fv',
  [TIPO_DOC.FACTURA_CONTINGENCIA]: 'fc',
  [TIPO_DOC.NOTA_CREDITO]: 'nc',
  [TIPO_DOC.NOTA_DEBITO]: 'nd',
};

/**
 * Nombre normalizado del archivo XML.
 * Formato: <prefijo(2)><NIT a 10 dígitos><consecutivo en hex a 8><.xml>
 *
 * @param {{ tipoDocumento: string, nitEmisor: string, consecutivo: number }} d
 */
export const nombreArchivoXml = (
  { tipoDocumento, nitEmisor, consecutivo }:
  { tipoDocumento: string; nitEmisor: string; consecutivo: number },
): string => {
  const prefijo = PREFIJO_ARCHIVO[tipoDocumento] ?? 'fv';
  const nit = String(nitEmisor).replace(/\D/g, '').padStart(10, '0').slice(-10);
  const secuencia = Number(consecutivo).toString(16).toUpperCase().padStart(8, '0');
  return `${prefijo}${nit}${secuencia}.xml`;
};

/** Cambia la extensión .xml por .zip. */
export const nombreArchivoZip = (nombreXml: string): string => nombreXml.replace(/\.xml$/i, '.zip');

/**
 * Comprime uno o varios XML en un ZIP en memoria.
 *
 * @param {Array<{ nombre: string, contenido: string|Buffer }>} archivos
 * @returns {Buffer}
 */
export interface ArchivoZip { nombre: string; contenido: string | Buffer }

export const comprimirEnMemoria = (archivos: ArchivoZip[]): Buffer => {
  const zip = new AdmZip();
  for (const { nombre, contenido } of archivos) {
    zip.addFile(nombre, Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido, 'utf8'));
  }
  return zip.toBuffer();
};

/**
 * Comprime un único XML y devuelve el ZIP en Base64 listo para `contentFile`.
 *
 * @param {string} xmlFirmado
 * @param {string} nombreXml
 * @returns {{ zipBuffer: Buffer, zipBase64: string, nombreZip: string }}
 */
export const comprimirXmlBase64 = (
  xmlFirmado: string, nombreXml: string,
): { zipBuffer: Buffer; zipBase64: string; nombreZip: string } => {
  const zipBuffer = comprimirEnMemoria([{ nombre: nombreXml, contenido: xmlFirmado }]);
  return {
    zipBuffer,
    zipBase64: zipBuffer.toString('base64'),
    nombreZip: nombreArchivoZip(nombreXml),
  };
};

/**
 * Extrae los XML contenidos en un ZIP recibido en Base64 (p.ej. el
 * ApplicationResponse que devuelve GetStatusZip).
 *
 * @param {string} base64
 * @returns {Array<{ nombre: string, contenido: string }>}
 */
export const descomprimirBase64 = (base64: string): ArchivoZip[] => {
  const zip = new AdmZip(Buffer.from(base64, 'base64'));
  return zip
    .getEntries()
    .filter((entry) => !entry.isDirectory)
    .map((entry) => ({
      nombre: entry.entryName,
      contenido: entry.getData().toString('utf8'),
    }));
};
