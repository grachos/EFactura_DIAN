/**
 * Demostración end-to-end SIN base de datos ni red.
 * Genera en `storage/demo/`:
 *   - factura.xml            UBL 2.1 firmado con XAdES-EPES
 *   - factura.html           Representación gráfica (abrir en el navegador)
 *   - sobre-soap.xml         Sobre SendBillSync firmado con WS-Security
 *   - attached-document.xml  Contenedor legal para el adquiriente
 *
 *   node scripts/demo-sin-db.js
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../src/config/env.js';
import { calcularTotales } from '../src/services/totales.service.js';
import { calcularCodigoUnico, calcularCodigoSeguridadSoftware } from '../src/services/cufe.service.js';
import { construirFacturaXml } from '../src/services/xml/invoice.builder.js';
import { construirAttachedDocument } from '../src/services/xml/attachedDocument.builder.js';
import { firmarXmlXades, verificarFirmaXades } from '../src/services/signature/xades.signer.js';
import { validarXsd } from '../src/services/xml/xsd.validator.js';
import { cargarCertificado } from '../src/services/signature/certificate.js';
import { comprimirXmlBase64, nombreArchivoXml } from '../src/services/dian/zip.service.js';
import { construirSobreFirmado, cuerpoSendBillSync } from '../src/services/dian/soap.envelope.js';
import { construirUrlQr, generarQrDocumento } from '../src/services/output/qr.service.js';
import { renderizarFacturaHtml } from '../src/services/output/plantillas/factura.template.js';
import { ahoraDian } from '../src/utils/datetime.js';

const salida = path.join(config.storage, 'demo');
await mkdir(salida, { recursive: true });

const escribir = async (nombre, contenido) => {
  const destino = path.join(salida, nombre);
  await writeFile(destino, contenido);
  console.log(`  ✓ ${nombre.padEnd(24)} ${Buffer.byteLength(contenido)} bytes`);
};

// ─── Datos de entrada ───────────────────────────────────────────────────────
const CONSECUTIVO = 990000001;
const PREFIJO = 'SETP';
const numeroDocumento = `${PREFIJO}${CONSECUTIVO}`;
const { fecha: fechaEmision, hora: horaEmision } = ahoraDian();

const resolucion = {
  numero_resolucion: '18760000001', prefijo: PREFIJO,
  rango_desde: 990000000, rango_hasta: 995000000,
  clave_tecnica: 'fc8eac422eba16e22ffd8c6f94b3f40a6e38162c',
  fecha_desde: '2026-01-01', fecha_hasta: '2026-12-31',
};

const adquiriente = {
  tipoIdentificacion: '31', numeroDocumento: '900123456', digitoVerificacion: '1',
  razonSocial: 'CLIENTE DE PRUEBAS SAS', tipoPersona: '1', regimenFiscal: '48',
  responsabilidades: 'O-13', direccion: 'CRA 5 # 10-20',
  municipio: '11001', municipioNombre: 'Bogotá D.C.',
  departamento: '11', departamentoNombre: 'Bogotá D.C.',
  pais: 'CO', email: 'cliente@ejemplo.com', telefono: '6011234567',
};

const emisor = {
  tipoIdentificacion: '31',
  numeroDocumento: config.emisor.nit, digitoVerificacion: config.emisor.dv,
  razonSocial: config.emisor.razonSocial, nombreComercial: config.emisor.nombreComercial,
  tipoPersona: config.emisor.tipoPersona, regimenFiscal: config.emisor.regimenFiscal,
  responsabilidades: config.emisor.responsabilidades, matricula: config.emisor.matricula,
  direccion: config.emisor.direccion,
  municipio: config.emisor.municipio, municipioNombre: 'Medellín',
  departamento: config.emisor.departamento, departamentoNombre: 'Antioquia',
  pais: config.emisor.pais, email: config.emisor.email, telefono: config.emisor.telefono,
  nit: config.emisor.nit, dv: config.emisor.dv,
};

const items = [
  { descripcion: 'Servicio de consultoría técnica', codigo: 'SRV-001', cantidad: 12, unidadMedida: 'HUR', valorUnitario: 180000, porcentajeIva: 19 },
  { descripcion: 'Licencia de software anual', codigo: 'LIC-100', cantidad: 1, unidadMedida: '94', valorUnitario: 2400000, porcentajeIva: 19, descuento: 200000 },
  { descripcion: 'Soporte técnico (exento)', codigo: 'SOP-EX', cantidad: 1, unidadMedida: '94', valorUnitario: 350000, porcentajeIva: 0, exento: true },
];

console.log(`\nEmitiendo ${numeroDocumento} — ambiente ${config.dian.ambiente} (habilitación)\n`);

// ─── 1. Totales ─────────────────────────────────────────────────────────────
const totales = calcularTotales(items);
console.log('Totales:');
console.table({
  Subtotal: totales.subtotal, IVA: totales.totalIva,
  'Total con impuestos': totales.totalConImpuestos, 'Total a pagar': totales.totalAPagar,
});

// ─── 2. CUFE ────────────────────────────────────────────────────────────────
const { codigo: cufe, tipo, cadena } = calcularCodigoUnico({
  tipoDocumento: '01', numeroDocumento, fechaEmision, horaEmision,
  subtotal: totales.subtotal, totalIva: totales.totalIva,
  totalInc: totales.totalImpoconsumo, totalIca: totales.totalIca,
  totalAPagar: totales.totalAPagar,
  nitEmisor: config.emisor.nit, docAdquiriente: adquiriente.numeroDocumento,
  claveTecnica: resolucion.clave_tecnica, ambiente: config.dian.ambiente,
});
console.log(`\nCadena ${tipo}:\n  ${cadena}`);
console.log(`${tipo} (SHA-384): ${cufe}\n`);

// ─── 3. XML UBL + firma XAdES ───────────────────────────────────────────────
const xml = construirFacturaXml({
  numeroDocumento, cufe, fechaEmision, horaEmision, moneda: 'COP',
  ambiente: config.dian.ambiente, emisor, adquiriente, totales,
  resolucion: {
    numero: resolucion.numero_resolucion, prefijo: resolucion.prefijo,
    desde: resolucion.rango_desde, hasta: resolucion.rango_hasta,
    fechaDesde: resolucion.fecha_desde, fechaHasta: resolucion.fecha_hasta,
  },
  software: {
    id: config.dian.softwareId,
    securityCode: calcularCodigoSeguridadSoftware({
      softwareId: config.dian.softwareId,
      softwarePin: config.dian.softwarePin,
      numeroDocumento,
    }),
  },
  qrData: construirUrlQr(cufe),
  pago: { formaPago: '1', medioPago: '10' },
  notas: ['Documento emitido por Software Propio para pruebas de habilitación.'],
});

const { xmlFirmado } = await firmarXmlXades(xml);
const verificacion = verificarFirmaXades(xmlFirmado);
console.log('Verificación local de la firma XAdES-EPES:', verificacion.valida ? 'VÁLIDA' : 'INVÁLIDA');
console.log('  ', JSON.stringify(verificacion.detalles), '\n');

const xsd = await validarXsd(xmlFirmado);
console.log(`Validacion XSD (${xsd.esquema}):`, xsd.valido ? 'CUMPLE' : 'NO CUMPLE');
xsd.errores.slice(0, 5).forEach((e) => console.log('   ', e.mensaje));
console.log('');

console.log('Artefactos generados:');
const nombreXml = nombreArchivoXml({ tipoDocumento: '01', nitEmisor: config.emisor.nit, consecutivo: CONSECUTIVO });
await escribir('factura.xml', xmlFirmado);

// ─── 4. ZIP + sobre SOAP firmado ────────────────────────────────────────────
const { zipBase64, nombreZip, zipBuffer } = comprimirXmlBase64(xmlFirmado, nombreXml);
await escribir(nombreZip, zipBuffer);

const certificado = await cargarCertificado();
const { xml: sobre, endpoint } = construirSobreFirmado(
  'SendBillSync', cuerpoSendBillSync({ nombreZip, zipBase64 }), certificado,
);
await escribir('sobre-soap.xml', sobre);

// ─── 5. Representación gráfica ──────────────────────────────────────────────
const documento = {
  tipo_documento: '01', numero_documento: numeroDocumento, cufe,
  tipo_codigo_unico: tipo, fecha_emision: fechaEmision, hora_emision: horaEmision,
  fecha_vencimiento: null, moneda: 'COP', estado_dian: 'APROBADO',
  codigo_respuesta: '00', mensaje_respuesta: 'Procesado Correctamente. (simulado)',
  qr_data: construirUrlQr(cufe),
  subtotal: totales.subtotal, total_descuentos: 0, total_cargos: 0,
  total_base_imponible: totales.totalBaseImponible, total_iva: totales.totalIva,
  total_impoconsumo: 0, total_ica: 0, total_anticipos: 0,
  total_a_pagar: totales.totalAPagar, adquiriente_nombre: adquiriente.razonSocial,
  nombre_archivo_xml: nombreXml,
};

// El QR impreso lleva el bloque de campos del Anexo 1.9 §11.7.
const qr = await generarQrDocumento({
  tipoDocumento: '01', numeroDocumento, fechaEmision, horaEmision,
  nitEmisor: config.emisor.nit, docAdquiriente: adquiriente.numeroDocumento,
  subtotal: totales.subtotal, totalIva: totales.totalIva,
  totalOtrosImpuestos: totales.totalImpoconsumo + totales.totalIca,
  totalAPagar: totales.totalAPagar, cufe,
});
console.log('\nContenido del QR impreso (Anexo 1.9 §11.7):');
console.log(qr.contenido.split('\n').map((l) => `  ${l}`).join('\n'), '\n');

const html = renderizarFacturaHtml({
  documento,
  items: totales.lineas.map((l, i) => ({ ...l, linea: i + 1 })),
  emisor, adquiriente, resolucion,
  qrImagen: qr.imagenBase64,
  qrUrl: qr.url,
});
await escribir('factura.html', html);

// ─── 6. AttachedDocument ────────────────────────────────────────────────────
await escribir('attached-document.xml', construirAttachedDocument({
  documento, xmlFactura: xmlFirmado,
  applicationResponse: '<ApplicationResponse><cbc:ID>AR-DEMO</cbc:ID></ApplicationResponse>',
  emisor, adquiriente, ambiente: config.dian.ambiente,
}));

console.log(`\nDestino DIAN: ${endpoint}`);
console.log(`Carpeta:      ${salida}\n`);
console.log('Abra factura.html en el navegador para revisar la representación gráfica.');
