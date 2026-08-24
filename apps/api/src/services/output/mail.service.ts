/**
 * Notificación al adquiriente (obligación del artículo sobre entrega de la
 * factura electrónica: el emisor debe entregar el XML y su representación
 * gráfica al adquiriente).
 *
 * Adjuntos obligatorios:
 *   1. <numero>.pdf  — representación gráfica
 *   2. <numero>.zip  — XML legal (AttachedDocument / factura firmada +
 *                      ApplicationResponse devuelto por la DIAN)
 */
import nodemailer from 'nodemailer';
import type { Transporter, SendMailOptions } from 'nodemailer';
import { config } from '../../config/env.js';
import { logger } from '../../core/logger.js';
import { DeliveryError, mensajeDeError } from '../../core/errors.js';
import { comprimirEnMemoria } from '../dian/zip.service.js';
import { fmtMoneda } from '../../utils/money.js';
import type { FacturaRow, Parte } from '../../types/dian.js';
import type { ArchivoZip } from '../dian/zip.service.js';

type DocumentoCorreo = Pick<FacturaRow,
  'tipo_documento' | 'numero_documento' | 'cufe' | 'tipo_codigo_unico' |
  'fecha_emision' | 'hora_emision' | 'moneda' | 'total_a_pagar' |
  'adquiriente_nombre' | 'adquiriente_email' | 'qr_data'>;

type EmisorCorreo = Parte & { nit: string; dv: string };

export interface DatosNotificacion {
  documento: DocumentoCorreo;
  emisor: EmisorCorreo;
  /** PDF ya renderizado; si es null se adjunta el HTML imprimible. */
  pdf: Buffer | null;
  /** HTML de respaldo cuando no hay Chrome disponible. */
  html?: string | null;
  xmlLegales: ArchivoZip[];
  copias?: string[];
}

interface CuerpoCorreo {
  documento: DocumentoCorreo;
  emisor: EmisorCorreo;
  titulo: string;
}

let transporte: Transporter | null = null;

/** Transporte SMTP reutilizable con pool de conexiones. */
export const obtenerTransporte = (): Transporter => {
  if (transporte) return transporte;

  if (!config.smtp.host) {
    throw new DeliveryError('SMTP no configurado: defina SMTP_HOST y credenciales.');
  }

  transporte = nodemailer.createTransport({
    host: config.smtp.host ?? '',
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.password ?? '' } : undefined,
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    tls: { minVersion: 'TLSv1.2' },
  });

  return transporte;
};

/** Verifica credenciales y conectividad SMTP (útil en el arranque). */
export const verificarSmtp = async (): Promise<void> => {
  await obtenerTransporte().verify();
  logger.info('Transporte SMTP verificado', { host: config.smtp.host });
};

const esc = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Cuerpo HTML del correo. */
const cuerpoHtml = ({ documento, emisor, titulo }: CuerpoCorreo): string => `
<div style="font-family:Helvetica,Arial,sans-serif;font-size:14px;color:#1f2937;max-width:600px">
  <h2 style="margin:0 0 4px;font-size:18px">${esc(titulo)} ${esc(documento.numero_documento)}</h2>
  <p style="margin:0 0 16px;color:#6b7280;font-size:13px">
    ${esc(emisor.razonSocial)} — NIT ${esc(emisor.nit)}-${esc(emisor.dv)}
  </p>

  <p>Estimado(a) <strong>${esc(documento.adquiriente_nombre)}</strong>,</p>
  <p>
    Adjuntamos la ${esc(titulo.toLowerCase())} <strong>${esc(documento.numero_documento)}</strong>,
    validada por la DIAN el ${esc(documento.fecha_emision)}.
  </p>

  <table style="border-collapse:collapse;margin:16px 0;font-size:13px">
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Documento</td>
        <td style="padding:4px 0"><strong>${esc(documento.numero_documento)}</strong></td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Fecha</td>
        <td style="padding:4px 0">${esc(documento.fecha_emision)} ${esc(documento.hora_emision)}</td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Total</td>
        <td style="padding:4px 0"><strong>${esc(fmtMoneda(documento.total_a_pagar, documento.moneda))}</strong></td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280;vertical-align:top">${esc(documento.tipo_codigo_unico)}</td>
        <td style="padding:4px 0;font-family:monospace;font-size:11px;word-break:break-all">${esc(documento.cufe)}</td></tr>
  </table>

  <p style="font-size:13px">
    Puede verificar la validez del documento en el catálogo de la DIAN:<br>
    <a href="${esc(documento.qr_data)}" style="color:#2563eb">${esc(documento.qr_data)}</a>
  </p>

  <p style="font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px;margin-top:20px">
    Este correo contiene dos adjuntos: la representación gráfica en PDF y un
    archivo ZIP con el XML legal validado por la DIAN. Conserve ambos archivos.
    Mensaje generado automáticamente; por favor no responda a esta dirección.
  </p>
</div>`;

const cuerpoTexto = ({ documento, emisor, titulo }: CuerpoCorreo): string => [
  `${titulo} ${documento.numero_documento}`,
  `${emisor.razonSocial} — NIT ${emisor.nit}-${emisor.dv}`,
  '',
  `Estimado(a) ${documento.adquiriente_nombre},`,
  `Adjuntamos la ${titulo.toLowerCase()} ${documento.numero_documento}, validada por la DIAN.`,
  '',
  `Fecha: ${documento.fecha_emision} ${documento.hora_emision}`,
  `Total: ${fmtMoneda(documento.total_a_pagar, documento.moneda)}`,
  `${documento.tipo_codigo_unico}: ${documento.cufe}`,
  `Verificación: ${documento.qr_data}`,
  '',
  'Adjuntos: representación gráfica (PDF) y XML legal validado (ZIP).',
].join('\n');

const ETIQUETA_TIPO: Record<string, string> = {
  '01': 'Factura electrónica de venta',
  '02': 'Factura electrónica de exportación',
  '03': 'Factura electrónica de contingencia',
  91: 'Nota crédito electrónica',
  92: 'Nota débito electrónica',
};

/**
 * Envía la notificación al adquiriente con los dos adjuntos obligatorios.
 *
 * @param {object} d
 * @param {object} d.documento    Fila de `facturas_electronicas`
 * @param {object} d.emisor
 * @param {Buffer} d.pdf
 * @param {Array<{nombre: string, contenido: string}>} d.xmlLegales
 *        XML a incluir en el ZIP (AttachedDocument, factura firmada,
 *        ApplicationResponse de la DIAN).
 * @param {string[]} [d.copias]   Destinatarios en copia
 * @returns {Promise<{ messageId: string, aceptados: string[] }>}
 */
export const enviarNotificacionAdquiriente = async (
  d: DatosNotificacion,
): Promise<{ messageId: string; aceptados: string[]; adjuntoPdf: boolean }> => {
  const { documento, emisor, pdf, xmlLegales } = d;

  const destino = documento.adquiriente_email;
  if (!destino) {
    throw new DeliveryError(
      `El documento ${documento.numero_documento} no tiene correo del adquiriente.`,
    );
  }
  if (!xmlLegales?.length) {
    throw new DeliveryError('No hay XML legal para adjuntar: el ZIP quedaría vacío.');
  }

  const titulo = ETIQUETA_TIPO[documento.tipo_documento] ?? 'Documento electrónico';
  const base = `${documento.numero_documento}`;
  const zip = comprimirEnMemoria(xmlLegales);

  try {
    const opciones: SendMailOptions = {
      from: config.smtp.from ?? undefined,
      to: destino,
      cc: d.copias?.length ? d.copias.join(', ') : undefined,
      replyTo: emisor.email ?? undefined,
      subject: `${titulo} ${documento.numero_documento} — ${emisor.razonSocial}`,
      text: cuerpoTexto({ documento, emisor, titulo }),
      html: cuerpoHtml({ documento, emisor, titulo }),
      attachments: [
        // Si Chrome no estaba disponible se adjunta el HTML imprimible: el
        // adquiriente siempre recibe una representación gráfica legible.
        pdf
          ? { filename: `${base}.pdf`, content: pdf, contentType: 'application/pdf' }
          : { filename: `${base}.html`, content: d.html ?? '<p>Sin representación gráfica.</p>', contentType: 'text/html; charset=utf-8' },
        { filename: `${base}.zip`, content: zip, contentType: 'application/zip' },
      ],
    };

    const info = await obtenerTransporte().sendMail(opciones);

    logger.info('Notificación enviada al adquiriente', {
      numeroDocumento: documento.numero_documento,
      destino,
      messageId: info.messageId,
      adjuntos: { pdfBytes: pdf?.length ?? 0, zipBytes: zip.length, motor: pdf ? 'pdf' : 'html' },
    });

    return {
      messageId: String(info.messageId),
      aceptados: (info.accepted ?? []).map((a: unknown) => String(a)),
      adjuntoPdf: Boolean(pdf),
    };
  } catch (error) {
    throw new DeliveryError(
      `No se pudo enviar la notificación a ${destino}: ${mensajeDeError(error)}`,
      error,
    );
  }
};

/** Cierra el pool SMTP en el apagado ordenado. */
export const cerrarTransporte = (): void => {
  transporte?.close();
  transporte = null;
};
