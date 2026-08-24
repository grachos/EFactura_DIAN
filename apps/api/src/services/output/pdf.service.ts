/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Representación gráfica: HTML → PDF
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Se usa `puppeteer-core` con el **Chrome del sistema**: a diferencia de
 * `puppeteer`, no descarga un Chromium de ~180 MB en cada `npm install` ni en
 * cada imagen de despliegue.
 *
 * Si no hay Chrome instalado, el sistema NO falla: `generarRepresentacionGrafica`
 * devuelve el HTML imprimible y marca `motor: 'html'`. La ruta HTTP entrega ese
 * HTML con `window.print()`, de modo que el usuario siempre puede obtener su
 * documento — sólo que imprimiendo desde el navegador en lugar de descargando
 * un PDF ya renderizado.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import type { Browser } from 'puppeteer-core';
import { logger } from '../../core/logger.js';
import { DeliveryError, mensajeDeError } from '../../core/errors.js';
import { config } from '../../config/env.js';
import { renderizarFacturaHtml } from './plantillas/factura.template.js';
import type { DatosPlantilla, ItemPlantilla } from './plantillas/factura.template.js';
import { generarQrDocumento } from './qr.service.js';
import type { FacturaRow, ItemRow, Parte, ResolucionRow } from '../../types/dian.js';

/** Rutas habituales de Chrome/Edge por sistema operativo. */
const CANDIDATOS: Record<string, string[]> = {
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  linux: [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/snap/bin/chromium',
  ],
};

let rutaResuelta: string | null | undefined;

/** Localiza el ejecutable de Chrome. `CHROME_PATH` tiene prioridad. */
export const localizarChrome = (): string | null => {
  if (rutaResuelta !== undefined) return rutaResuelta;

  const explicito = config.chromePath;
  if (explicito) {
    if (existsSync(explicito)) {
      rutaResuelta = explicito;
      return rutaResuelta;
    }
    logger.warn('CHROME_PATH apunta a un ejecutable inexistente', { ruta: explicito });
  }

  const candidatos = CANDIDATOS[process.platform] ?? CANDIDATOS.linux!;
  rutaResuelta = candidatos.find((c) => c && existsSync(c)) ?? null;

  if (rutaResuelta) {
    logger.info('Chrome del sistema localizado', { ruta: rutaResuelta });
  } else {
    logger.warn(
      'No se encontró Chrome; la representación gráfica se entregará como HTML imprimible. ' +
      'Defina CHROME_PATH para habilitar la generación de PDF.',
    );
  }
  return rutaResuelta;
};

export const hayChrome = (): boolean => localizarChrome() !== null;

let navegadorPromesa: Promise<Browser> | null = null;

/**
 * Navegador compartido: arrancar Chrome cuesta ~700 ms y es el cuello de
 * botella real del proceso de emisión.
 */
const obtenerNavegador = async (): Promise<Browser> => {
  const executablePath = localizarChrome();
  if (!executablePath) {
    throw new DeliveryError(
      'No hay Chrome disponible para renderizar el PDF. Instale Google Chrome o ' +
      'defina CHROME_PATH en el archivo .env.',
    );
  }

  if (!navegadorPromesa) {
    navegadorPromesa = puppeteer
      .launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      })
      .catch((error: unknown) => {
        navegadorPromesa = null;
        throw new DeliveryError(
          `No se pudo iniciar Chrome en "${executablePath}": ${mensajeDeError(error)}`,
          error,
        );
      });
  }
  return navegadorPromesa;
};

/** Cierra el navegador compartido (llamar en el apagado ordenado). */
export const cerrarNavegador = async (): Promise<void> => {
  if (!navegadorPromesa) return;
  try {
    const navegador = await navegadorPromesa;
    await navegador.close();
  } catch (error) {
    logger.warn('Fallo al cerrar Chrome', { error: mensajeDeError(error) });
  } finally {
    navegadorPromesa = null;
  }
};

/** Convierte HTML a PDF A4. Lanza `DeliveryError` si no hay Chrome. */
export const htmlAPdf = async (html: string): Promise<Buffer> => {
  const navegador = await obtenerNavegador();
  const pagina = await navegador.newPage();
  try {
    // `domcontentloaded` basta: el HTML es autocontenido, sin recursos remotos.
    await pagina.setContent(html, { waitUntil: 'domcontentloaded' });
    return Buffer.from(await pagina.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '10mm', bottom: '10mm', left: '8mm', right: '8mm' },
    }));
  } catch (error) {
    throw new DeliveryError(`Fallo la conversión de HTML a PDF: ${mensajeDeError(error)}`, error);
  } finally {
    await pagina.close().catch(() => {});
  }
};

/** Inyecta el auto-print en el HTML de respaldo. */
export const conAutoImpresion = (html: string): string =>
  html.replace(
    '</body>',
    '<script>window.addEventListener("load",()=>{setTimeout(()=>window.print(),300)});</script></body>',
  );

export interface DatosRepresentacion {
  documento: FacturaRow;
  items: ItemRow[];
  emisor: Parte & { nit: string; dv: string };
  adquiriente: Parte;
  resolucion?: ResolucionRow | null;
}

export interface Representacion {
  pdf: Buffer | null;
  html: string;
  qrUrl: string;
  qrContenido: string;
  /** 'pdf' si Chrome renderizó; 'html' si se cayó al respaldo imprimible. */
  motor: 'pdf' | 'html';
}

const aItemPlantilla = (i: ItemRow): ItemPlantilla => ({
  linea: i.linea,
  codigo: i.codigo,
  descripcion: i.descripcion,
  cantidad: i.cantidad,
  unidadMedida: i.unidad_medida,
  valorUnitario: i.valor_unitario,
  descuento: i.descuento,
  porcentajeIva: i.porcentaje_iva,
  valorIva: i.valor_iva,
  totalLinea: i.total_linea,
});

/**
 * Genera la representación gráfica de un documento.
 *
 * Nunca lanza por ausencia de Chrome: en ese caso devuelve `pdf: null` y
 * `motor: 'html'` para que la capa HTTP entregue el HTML imprimible.
 */
export const generarRepresentacionGrafica = async (
  d: DatosRepresentacion,
): Promise<Representacion> => {
  const doc = d.documento;

  // El QR impreso lleva el bloque de campos del Anexo 1.9 §11.7; `qr_data`
  // guarda la URL que va en sts:QRCode (en notas crédito puede apuntar al
  // documento referenciado), así que se reutiliza tal cual.
  const { url: qrUrl, imagenBase64: qrImagen, contenido: qrContenido } =
    await generarQrDocumento({
      tipoDocumento: doc.tipo_documento,
      numeroDocumento: doc.numero_documento,
      fechaEmision: doc.fecha_emision,
      horaEmision: doc.hora_emision,
      nitEmisor: doc.emisor_nit ?? d.emisor.nit,
      docAdquiriente: doc.adquiriente_doc,
      subtotal: doc.subtotal,
      totalIva: doc.total_iva,
      totalOtrosImpuestos: Number(doc.total_impoconsumo ?? 0) + Number(doc.total_ica ?? 0),
      totalAPagar: doc.total_a_pagar,
      cufe: doc.cufe,
      urlCatalogo: doc.qr_data ?? undefined,
    });

  const datosPlantilla: DatosPlantilla = {
    documento: doc,
    items: d.items.map(aItemPlantilla),
    emisor: d.emisor,
    adquiriente: d.adquiriente,
    resolucion: d.resolucion ?? null,
    qrImagen,
    qrUrl,
  };

  const html = renderizarFacturaHtml(datosPlantilla);

  if (!hayChrome()) {
    return { pdf: null, html, qrUrl, qrContenido, motor: 'html' };
  }

  try {
    const pdf = await htmlAPdf(html);
    logger.info('Representación gráfica generada', {
      numeroDocumento: doc.numero_documento, bytes: pdf.length, motor: 'pdf',
    });
    return { pdf, html, qrUrl, qrContenido, motor: 'pdf' };
  } catch (error) {
    // Chrome existe pero falló (perfil bloqueado, memoria, permisos…).
    // El documento ya es válido ante la DIAN: no se pierde por un fallo de
    // renderizado, se entrega el HTML imprimible.
    logger.error('Fallo el renderizado del PDF; se entrega HTML imprimible', error);
    return { pdf: null, html, qrUrl, qrContenido, motor: 'html' };
  }
};
