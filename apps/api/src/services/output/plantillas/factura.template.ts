/**
 * Plantilla HTML de la Representación Gráfica (Anexo Técnico, capítulo
 * "Representación gráfica"). Contenido mínimo exigido:
 *   - Identificación del emisor y del adquiriente
 *   - Número, prefijo, fecha y hora de emisión
 *   - Datos de la resolución de numeración vigente
 *   - Detalle de ítems, impuestos discriminados y totales
 *   - CUFE/CUDE visible en texto
 *   - Código QR con la URL del catálogo DIAN
 *
 * Diseño A4 optimizado para impresión: sin dependencias externas, todo el CSS
 * y las imágenes van embebidos (el renderizador corre sin acceso a red).
 */
import { fmtMoneda, fmt } from '../../../utils/money.js';
import type { FacturaRow, Parte, ResolucionRow } from '../../../types/dian.js';

export interface ItemPlantilla {
  linea: number; codigo?: string | null; descripcion: string;
  cantidad: number | string; unidadMedida: string;
  valorUnitario: number | string; descuento: number | string;
  porcentajeIva: number | string; valorIva: number | string;
  totalLinea: number | string;
}

export interface DatosPlantilla {
  documento: FacturaRow;
  items: ItemPlantilla[];
  emisor: Parte & { nit: string; dv: string };
  adquiriente: Parte;
  resolucion?: ResolucionRow | null;
  qrImagen: string;
  qrUrl: string;
}

const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const ETIQUETA_TIPO: Record<string, string> = {
  '01': 'FACTURA ELECTRÓNICA DE VENTA',
  '02': 'FACTURA ELECTRÓNICA DE EXPORTACIÓN',
  '03': 'FACTURA ELECTRÓNICA DE CONTINGENCIA',
  91: 'NOTA CRÉDITO ELECTRÓNICA',
  92: 'NOTA DÉBITO ELECTRÓNICA',
};

const filaItem = (item: ItemPlantilla, moneda: string): string => `
      <tr>
        <td class="c">${esc(item.linea)}</td>
        <td>${esc(item.codigo ?? '—')}</td>
        <td class="desc">${esc(item.descripcion)}</td>
        <td class="r">${fmt(item.cantidad, 2)}</td>
        <td class="c">${esc(item.unidadMedida)}</td>
        <td class="r">${fmtMoneda(item.valorUnitario, moneda)}</td>
        <td class="r">${fmtMoneda(item.descuento, moneda)}</td>
        <td class="r">${fmt(item.porcentajeIva, 2)}%</td>
        <td class="r">${fmtMoneda(item.valorIva, moneda)}</td>
        <td class="r b">${fmtMoneda(item.totalLinea, moneda)}</td>
      </tr>`;

const filaTotal = (etiqueta: string, valor: number | string, moneda: string, clase = ''): string => `
      <tr class="${clase}">
        <td>${esc(etiqueta)}</td>
        <td class="r">${fmtMoneda(valor, moneda)}</td>
      </tr>`;

/**
 * Renderiza el HTML de la representación gráfica.
 *
 * @param {object} d
 * @param {object} d.documento    Fila de `facturas_electronicas`
 * @param {object[]} d.items      Filas de `facturas_items`
 * @param {object} d.emisor
 * @param {object} d.adquiriente
 * @param {object} d.resolucion
 * @param {string} d.qrImagen     Data URI del QR
 * @param {string} d.qrUrl
 * @returns {string} HTML completo
 */
export const renderizarFacturaHtml = (d: DatosPlantilla): string => {
  const { documento: doc, items, emisor, adquiriente, resolucion } = d;
  const moneda = doc.moneda ?? 'COP';
  const titulo = ETIQUETA_TIPO[doc.tipo_documento] ?? 'DOCUMENTO ELECTRÓNICO';
  const etiquetaCodigo = doc.tipo_codigo_unico ?? 'CUFE';

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${esc(titulo)} ${esc(doc.numero_documento)}</title>
<style>
  @page { size: A4; margin: 12mm 10mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    font-size: 9.5px; color: #1a1a1a; margin: 0; line-height: 1.45;
  }
  .marca {
    text-align: center; padding: 4px; margin-bottom: 8px;
    border: 1px solid #b45309; background: #fef3c7; color: #92400e;
    font-weight: 700; letter-spacing: .5px; border-radius: 3px;
  }
  header { display: flex; gap: 12px; align-items: flex-start; border-bottom: 2px solid #1f2937; padding-bottom: 10px; }
  .emisor { flex: 1 1 auto; }
  .emisor h1 { margin: 0 0 2px; font-size: 15px; letter-spacing: -.2px; }
  .emisor p { margin: 1px 0; color: #4b5563; }
  .caja-doc {
    flex: 0 0 210px; border: 1.5px solid #1f2937; border-radius: 4px;
    padding: 8px; text-align: center;
  }
  .caja-doc .tipo { font-weight: 700; font-size: 10px; line-height: 1.2; }
  .caja-doc .numero { font-size: 17px; font-weight: 700; margin: 5px 0; letter-spacing: .5px; }
  .caja-doc .nit { font-size: 9px; color: #4b5563; }
  .resolucion { margin-top: 6px; padding-top: 5px; border-top: 1px dashed #9ca3af; font-size: 7.5px; color: #4b5563; text-align: left; }

  .rejilla { display: flex; gap: 8px; margin: 10px 0; }
  .panel { flex: 1; border: 1px solid #d1d5db; border-radius: 4px; overflow: hidden; }
  .panel h2 {
    margin: 0; padding: 4px 8px; font-size: 9px; text-transform: uppercase;
    letter-spacing: .6px; background: #f3f4f6; border-bottom: 1px solid #d1d5db;
  }
  .panel dl { margin: 0; padding: 6px 8px; display: grid; grid-template-columns: 82px 1fr; gap: 1px 6px; }
  .panel dt { color: #6b7280; }
  .panel dd { margin: 0; font-weight: 600; word-break: break-word; }

  table.items { width: 100%; border-collapse: collapse; margin-top: 6px; }
  table.items thead th {
    background: #1f2937; color: #fff; font-size: 8px; text-transform: uppercase;
    letter-spacing: .4px; padding: 5px 4px; text-align: left; font-weight: 600;
  }
  table.items tbody td { padding: 4px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  table.items tbody tr:nth-child(even) { background: #fafafa; }
  table.items .desc { max-width: 190px; }
  .r { text-align: right; } .c { text-align: center; } .b { font-weight: 700; }

  .pie { display: flex; gap: 10px; margin-top: 12px; align-items: flex-start; }
  .qr-bloque { flex: 0 0 150px; text-align: center; }
  .qr-bloque img { width: 130px; height: 130px; display: block; margin: 0 auto; }
  .qr-bloque .leyenda { font-size: 7px; color: #6b7280; margin-top: 3px; }
  .notas { flex: 1 1 auto; font-size: 8px; color: #4b5563; }
  .notas .cufe {
    font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
    font-size: 7px; word-break: break-all; background: #f3f4f6;
    padding: 5px 6px; border-radius: 3px; border: 1px solid #e5e7eb; margin: 3px 0 8px;
  }
  table.totales { width: 260px; border-collapse: collapse; flex: 0 0 260px; }
  table.totales td { padding: 3px 6px; border-bottom: 1px solid #e5e7eb; }
  table.totales td:first-child { color: #4b5563; }
  table.totales tr.destacado td {
    background: #1f2937; color: #fff; font-weight: 700; font-size: 12px;
    border: none; padding: 6px;
  }
  footer {
    margin-top: 14px; padding-top: 6px; border-top: 1px solid #d1d5db;
    font-size: 7px; color: #6b7280; text-align: center;
  }
</style>
</head>
<body>

${doc.estado_dian !== 'APROBADO'
    ? `<div class="marca">DOCUMENTO EN ESTADO ${esc(doc.estado_dian)} — SIN VALIDACIÓN DIAN</div>`
    : ''}

<header>
  <div class="emisor">
    <h1>${esc(emisor.razonSocial)}</h1>
    <p><strong>NIT:</strong> ${esc(emisor.nit)}-${esc(emisor.dv)} &nbsp;·&nbsp; Régimen: ${esc(emisor.regimenFiscal === '48' ? 'Responsable de IVA' : 'No responsable de IVA')}</p>
    <p>${esc(emisor.direccion)} — ${esc(emisor.municipioNombre ?? emisor.municipio)}, ${esc(emisor.departamentoNombre ?? emisor.departamento)}</p>
    <p>Tel: ${esc(emisor.telefono)} &nbsp;·&nbsp; ${esc(emisor.email)}</p>
    <p>Responsabilidades: ${esc(emisor.responsabilidades)}</p>
  </div>
  <div class="caja-doc">
    <div class="tipo">${esc(titulo)}</div>
    <div class="numero">${esc(doc.numero_documento)}</div>
    <div class="nit">NIT ${esc(emisor.nit)}-${esc(emisor.dv)}</div>
    ${resolucion ? `<div class="resolucion">
      Resolución DIAN ${esc(resolucion.numero_resolucion)} de ${esc(resolucion.fecha_desde)}.
      Autoriza el rango ${esc(resolucion.prefijo)}${esc(resolucion.rango_desde)} al
      ${esc(resolucion.prefijo)}${esc(resolucion.rango_hasta)}, vigente hasta ${esc(resolucion.fecha_hasta)}.
    </div>` : ''}
  </div>
</header>

<div class="rejilla">
  <div class="panel">
    <h2>Adquiriente</h2>
    <dl>
      <dt>Razón social</dt><dd>${esc(adquiriente.razonSocial)}</dd>
      <dt>Identificación</dt><dd>${esc(adquiriente.numeroDocumento)}${adquiriente.digitoVerificacion ? `-${esc(adquiriente.digitoVerificacion)}` : ''}</dd>
      <dt>Dirección</dt><dd>${esc(adquiriente.direccion ?? '—')}</dd>
      <dt>Ciudad</dt><dd>${esc(adquiriente.municipioNombre ?? adquiriente.municipio ?? '—')}</dd>
      <dt>Correo</dt><dd>${esc(adquiriente.email ?? '—')}</dd>
    </dl>
  </div>
  <div class="panel">
    <h2>Datos del documento</h2>
    <dl>
      <dt>Fecha emisión</dt><dd>${esc(doc.fecha_emision)}</dd>
      <dt>Hora emisión</dt><dd>${esc(doc.hora_emision)}</dd>
      <dt>Vencimiento</dt><dd>${esc(doc.fecha_vencimiento ?? '—')}</dd>
      <dt>Moneda</dt><dd>${esc(moneda)}</dd>
      <dt>Estado DIAN</dt><dd>${esc(doc.estado_dian)}${doc.codigo_respuesta ? ` (${esc(doc.codigo_respuesta)})` : ''}</dd>
    </dl>
  </div>
</div>

<table class="items">
  <thead>
    <tr>
      <th class="c">#</th><th>Código</th><th>Descripción</th>
      <th class="r">Cant.</th><th class="c">U.M.</th><th class="r">Vr. unitario</th>
      <th class="r">Descuento</th><th class="r">IVA %</th><th class="r">Vr. IVA</th>
      <th class="r">Total</th>
    </tr>
  </thead>
  <tbody>${items.map((i) => filaItem(i, moneda)).join('')}
  </tbody>
</table>

<div class="pie">
  <div class="qr-bloque">
    <img src="${esc(d.qrImagen)}" alt="Código QR DIAN">
    <div class="leyenda">Verifique este documento en<br>catalogo-vpfe.dian.gov.co</div>
  </div>

  <div class="notas">
    <strong>${esc(etiquetaCodigo)}:</strong>
    <div class="cufe">${esc(doc.cufe)}</div>
    ${doc.razon_nota ? `<p><strong>Motivo del ajuste:</strong> ${esc(doc.razon_nota)}</p>` : ''}
    ${doc.cufe_referencia ? `<p><strong>Documento referenciado:</strong> ${esc(doc.cufe_referencia)}</p>` : ''}
    <p>Documento generado por Software Propio. Autorizado por la DIAN mediante
       el proceso de habilitación como facturador electrónico.</p>
  </div>

  <table class="totales">
    ${filaTotal('Subtotal', doc.subtotal, moneda)}
    ${Number(doc.total_descuentos) > 0 ? filaTotal('Descuentos', doc.total_descuentos, moneda) : ''}
    ${Number(doc.total_cargos) > 0 ? filaTotal('Cargos', doc.total_cargos, moneda) : ''}
    ${filaTotal('Base gravable', doc.total_base_imponible, moneda)}
    ${filaTotal('IVA', doc.total_iva, moneda)}
    ${Number(doc.total_impoconsumo) > 0 ? filaTotal('Impoconsumo', doc.total_impoconsumo, moneda) : ''}
    ${Number(doc.total_ica) > 0 ? filaTotal('ICA', doc.total_ica, moneda) : ''}
    ${Number(doc.total_anticipos) > 0 ? filaTotal('Anticipos', doc.total_anticipos, moneda) : ''}
    ${filaTotal('TOTAL A PAGAR', doc.total_a_pagar, moneda, 'destacado')}
  </table>
</div>

<footer>
  ${esc(doc.mensaje_respuesta ?? '')}
  ${doc.mensaje_respuesta ? '<br>' : ''}
  Representación gráfica de la ${esc(titulo.toLowerCase())} ${esc(doc.numero_documento)} ·
  Generada el ${new Date().toISOString().slice(0, 19).replace('T', ' ')}
</footer>

</body>
</html>`;
};
