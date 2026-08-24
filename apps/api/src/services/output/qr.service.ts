/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Código bidimensional QR — Anexo Técnico 1.9, §11.7 y §11.7.1
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Hay DOS artefactos distintos que suelen confundirse:
 *
 *  1. `sts:QRCode` dentro del XML (§11.3.1 / campos FAB36, CAB36, DAB36)
 *     Contiene ÚNICAMENTE la URL del catálogo:
 *       https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=<CUFE>
 *
 *  2. La imagen QR impresa en la representación gráfica (§11.7)
 *     Contiene un BLOQUE de campos "Etiqueta: valor", una por línea, y la URL
 *     del catálogo como última línea:
 *
 *       NumFac: 323200000129
 *       FecFac: 2019-01-16
 *       HorFac: 10:53:10-05:00
 *       NitFac: 700085371
 *       DocAdq: 800199436
 *       ValFac: 1500000.00
 *       ValIva: 285000.00
 *       ValOtroIm: 0.00
 *       ValTolFac: 1785000.00
 *       CUFE: <código único>
 *       https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=<CUFE>
 *
 * Nota sobre `ValTolFac`: es la grafía que usa el Anexo Técnico (tanto en la
 * tabla de campos como en el ejemplo). Parece una errata de "ValTotFac", pero
 * se reproduce literalmente porque es el literal contra el que se contrasta.
 */
import QRCode from 'qrcode';
import { DIAN_QR_BASE, USA_CUDE } from '../../config/constants.js';
import { config } from '../../config/env.js';
import { DeliveryError } from '../../core/errors.js';
import { fmt } from '../../utils/money.js';
import type { TipoDocumento } from '../../types/dian.js';

export interface OpcionesQr {
  ancho?: number;
  margen?: number;
  correccion?: 'L' | 'M' | 'Q' | 'H';
}

export interface DatosQrDocumento {
  tipoDocumento?: TipoDocumento | string;
  numeroDocumento: string;
  fechaEmision: string;
  horaEmision: string;
  nitEmisor: string;
  docAdquiriente: string;
  subtotal: number | string;
  totalIva: number | string;
  totalOtrosImpuestos?: number | string;
  totalAPagar: number | string;
  cufe: string;
  urlCatalogo?: string;
}

/**
 * URL oficial del catálogo DIAN — es el valor que va en `sts:QRCode`.
 *
 * @param {string} cufe      CUFE/CUDE que identifica el documento a consultar
 * @param {string} [ambiente]  "1" producción | "2" habilitación
 */
export const construirUrlQr = (cufe: string, ambiente: string = config.dian.ambiente): string => {
  const base = (DIAN_QR_BASE as Record<string, string>)[ambiente];
  if (!base) throw new DeliveryError(`Ambiente DIAN desconocido: ${ambiente}`);
  return `${base}${String(cufe).trim()}`;
};

/**
 * Determina qué código único va en `sts:QRCode` según el tipo de documento.
 *
 * Anexo Técnico 1.9:
 *   FAB36 (Invoice)     -> el CUFE del propio documento (//cbc:UUID)
 *   DAB36 (DebitNote)   -> el CUDE del propio documento
 *   CAB36 (CreditNote)  -> el CUFE/CUDE del DOCUMENTO REFERENCIADO
 *                          (//cac:BillingReference/cac:InvoiceDocumentReference/cbc:UUID)
 *
 * La asimetría entre nota crédito y nota débito es literal en el anexo. Se
 * respeta por defecto; `forzarPropio` permite volver al comportamiento
 * simétrico si el validador de habilitación exige lo contrario.
 *
 * @param {{ tipoDocumento: string, cufe: string, cufeReferencia?: string|null,
 *           forzarPropio?: boolean }} d
 * @returns {string}
 */
export const codigoParaQrXml = (
  { tipoDocumento, cufe, cufeReferencia = null, forzarPropio = false }: {
    tipoDocumento: string; cufe: string; cufeReferencia?: string | null; forzarPropio?: boolean;
  },
): string => {
  if (tipoDocumento === '91' && !forzarPropio && cufeReferencia) return cufeReferencia;
  return cufe;
};

/** URL de `sts:QRCode` ya resuelta para el tipo de documento. */
export const construirQrDataXml = (
  d: { tipoDocumento: string; cufe: string; cufeReferencia?: string | null; forzarPropio?: boolean },
  ambiente: string = config.dian.ambiente,
): string =>
  construirUrlQr(codigoParaQrXml(d), ambiente);

/**
 * Contenido textual del QR impreso en la representación gráfica (§11.7).
 *
 * @param {object} d
 * @param {string} d.numeroDocumento   NumFac
 * @param {string} d.fechaEmision      FecFac "YYYY-MM-DD"
 * @param {string} d.horaEmision       HorFac "HH:MM:SS-05:00"
 * @param {string} d.nitEmisor         NitFac, sin puntos ni guiones
 * @param {string} d.docAdquiriente    DocAdq, sin puntos ni guiones
 * @param {number} d.subtotal          ValFac (LineExtensionAmount)
 * @param {number} d.totalIva          ValIva
 * @param {number} d.totalOtrosImpuestos  ValOtroIm (INC + ICA + demás ≠ 01)
 * @param {number} d.totalAPagar       ValTolFac (PayableAmount)
 * @param {string} d.cufe              CUFE/CUDE del documento
 * @param {string} [d.tipoDocumento]   Para elegir la etiqueta CUFE vs CUDE
 * @param {string} [d.urlCatalogo]     Última línea; se calcula si se omite
 * @returns {string}
 */
export const construirContenidoQr = (d: DatosQrDocumento): string => {
  const etiquetaCodigo = USA_CUDE.has(String(d.tipoDocumento)) ? 'CUDE' : 'CUFE';
  const url = d.urlCatalogo ?? construirUrlQr(d.cufe);

  return [
    `NumFac: ${d.numeroDocumento}`,
    `FecFac: ${d.fechaEmision}`,
    `HorFac: ${d.horaEmision}`,
    `NitFac: ${String(d.nitEmisor).replace(/\D/g, '')}`,
    `DocAdq: ${String(d.docAdquiriente).replace(/\D/g, '')}`,
    `ValFac: ${fmt(d.subtotal, 2)}`,
    `ValIva: ${fmt(d.totalIva, 2)}`,
    `ValOtroIm: ${fmt(d.totalOtrosImpuestos ?? 0, 2)}`,
    `ValTolFac: ${fmt(d.totalAPagar, 2)}`,
    `${etiquetaCodigo}: ${d.cufe}`,
    url,
  ].join('\n');
};

/**
 * Genera el QR como Data URI PNG en Base64, listo para incrustar en el HTML
 * de la representación gráfica sin depender de archivos externos.
 *
 * El bloque del §11.7 ronda los 300 caracteres, así que se usa corrección de
 * errores 'M' y un tamaño generoso para que siga siendo legible impreso.
 *
 * @param {string} contenido
 * @param {{ ancho?: number, margen?: number, correccion?: 'L'|'M'|'Q'|'H' }} opciones
 * @returns {Promise<string>} "data:image/png;base64,..."
 */
export const generarQrBase64 = async (contenido: string, opciones: OpcionesQr = {}): Promise<string> => {
  try {
    return await QRCode.toDataURL(contenido, {
      errorCorrectionLevel: opciones.correccion ?? 'M',
      type: 'image/png',
      width: opciones.ancho ?? 260,
      margin: opciones.margen ?? 1,
      color: { dark: '#000000', light: '#FFFFFF' },
    });
  } catch (error) {
    throw new DeliveryError('No se pudo generar la imagen del código QR.', error);
  }
};

/** Devuelve sólo el Base64 sin el prefijo `data:`. */
export const generarQrBase64Crudo = async (contenido: string, opciones?: OpcionesQr): Promise<string> => {
  const dataUri = await generarQrBase64(contenido, opciones);
  return dataUri.split(',')[1] ?? '';
};

/**
 * Genera el QR completo de la representación gráfica: contenido del §11.7 más
 * la imagen PNG y la URL del catálogo por separado.
 *
 * @param {object} documento  Datos del documento (ver `construirContenidoQr`)
 * @returns {Promise<{ contenido: string, url: string, imagenBase64: string }>}
 */
export const generarQrDocumento = async (
  documento: DatosQrDocumento,
): Promise<{ contenido: string; url: string; imagenBase64: string }> => {
  const url = documento.urlCatalogo ?? construirUrlQr(documento.cufe);
  const contenido = construirContenidoQr({ ...documento, urlCatalogo: url });
  return { contenido, url, imagenBase64: await generarQrBase64(contenido) };
};
