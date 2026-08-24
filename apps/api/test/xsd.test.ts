/**
 * Validación contra los esquemas XSD oficiales UBL 2.1 / DIAN
 * (Caja de Herramientas FE v1.9, carpeta `schemas/XSD/`).
 *
 * La DIAN aplica el XSD antes que cualquier regla de negocio; un fallo aquí es
 * el rechazo "ZB01 Fallo en el Schema XML del documento".
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { calcularTotales } from '../src/services/totales.service.js';
import { construirFacturaXml } from '../src/services/xml/invoice.builder.js';
import { construirNotaXml } from '../src/services/xml/nota.builder.js';
import { construirAttachedDocument } from '../src/services/xml/attachedDocument.builder.js';
import { firmarXmlXades } from '../src/services/signature/xades.signer.js';
import { validarXsd, detectarRaiz, asegurarXsdValido, RAIZ_ESQUEMAS } from '../src/services/xml/xsd.validator.js';
import { construirUrlQr } from '../src/services/output/qr.service.js';

const HAY_ESQUEMAS = existsSync(`${RAIZ_ESQUEMAS}/maindoc/UBL-Invoice-2.1.xsd`);
const saltarSiFaltan = (t) => {
  if (!HAY_ESQUEMAS) {
    t.skip('Faltan los XSD; ejecute `node scripts/sincronizar-esquemas.js`');
    return true;
  }
  return false;
};

const totales = calcularTotales([
  { descripcion: 'Servicio', cantidad: 2, valorUnitario: 100000, porcentajeIva: 19 },
  { descripcion: 'Producto con INC', cantidad: 1, valorUnitario: 50000, porcentajeIva: 19, porcentajeInc: 8 },
  { descripcion: 'Bien exento', cantidad: 1, valorUnitario: 30000, porcentajeIva: 0, exento: true },
]);

const parte = {
  tipoIdentificacion: '31', numeroDocumento: '901234567', digitoVerificacion: '8',
  razonSocial: 'MI EMPRESA SAS', tipoPersona: '1', regimenFiscal: '48',
  responsabilidades: 'O-13;O-15', matricula: '00000000', direccion: 'CALLE 1 # 2-34',
  municipio: '05001', municipioNombre: 'Medellín', departamento: '05',
  departamentoNombre: 'Antioquia', pais: 'CO', email: 'fe@x.co', telefono: '6041234567',
  nit: '901234567', dv: '8',
};

const CUFE = 'a'.repeat(96);

const facturaXml = () => construirFacturaXml({
  numeroDocumento: 'SETP990000001', cufe: CUFE,
  fechaEmision: '2026-08-24', horaEmision: '10:30:00-05:00',
  fechaVencimiento: '2026-09-23', moneda: 'COP', ambiente: '2',
  emisor: parte, adquiriente: parte, totales,
  resolucion: {
    numero: '18760000001', prefijo: 'SETP', desde: 990000000, hasta: 995000000,
    fechaDesde: '2026-01-01', fechaHasta: '2026-12-31',
  },
  software: { id: 'sw-id', securityCode: 'b'.repeat(96) },
  qrData: construirUrlQr(CUFE, '2'),
  pago: { formaPago: '2', medioPago: '31' },
  notas: ['Prueba de esquema.'],
});

const notaXml = (tipo) => construirNotaXml({
  tipoDocumento: tipo, numeroDocumento: `${tipo}1`, cude: 'c'.repeat(96),
  fechaEmision: '2026-08-25', horaEmision: '11:00:00-05:00', moneda: 'COP', ambiente: '2',
  emisor: parte, adquiriente: parte, totales,
  referencia: { numeroDocumento: 'SETP990000001', cufe: CUFE, fechaEmision: '2026-08-24' },
  codigoCorreccion: tipo === '91' ? '2' : '3', razonNota: 'Ajuste de prueba',
  software: { id: 'sw-id', securityCode: 'b'.repeat(96) },
  qrData: construirUrlQr(CUFE, '2'),
});

test('detectarRaiz identifica el elemento raíz ignorando prólogo y comentarios', () => {
  assert.equal(detectarRaiz('<?xml version="1.0"?><!-- x --><Invoice xmlns="u"/>'), 'Invoice');
  assert.equal(detectarRaiz('<CreditNote xmlns="u"><a/></CreditNote>'), 'CreditNote');
  assert.equal(detectarRaiz('<fe:Invoice xmlns:fe="u"/>'), 'Invoice');
});

test('la factura firmada cumple UBL-Invoice-2.1.xsd', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(facturaXml());
  const r = await validarXsd(xmlFirmado);
  assert.equal(r.esquema, 'UBL-Invoice-2.1.xsd');
  assert.equal(r.valido, true, JSON.stringify(r.errores, null, 2));
});

test('la nota crédito firmada cumple UBL-CreditNote-2.1.xsd', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(notaXml('91'));
  const r = await validarXsd(xmlFirmado);
  assert.equal(r.esquema, 'UBL-CreditNote-2.1.xsd');
  assert.equal(r.valido, true, JSON.stringify(r.errores, null, 2));
});

test('la nota débito firmada cumple UBL-DebitNote-2.1.xsd', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(notaXml('92'));
  const r = await validarXsd(xmlFirmado);
  assert.equal(r.esquema, 'UBL-DebitNote-2.1.xsd');
  assert.equal(r.valido, true, JSON.stringify(r.errores, null, 2));
});

test('la nota débito NO emite DebitNoteTypeCode y usa RequestedMonetaryTotal', () => {
  const xml = notaXml('92');
  assert.ok(!xml.includes('DebitNoteTypeCode'),
    'UBL 2.1 no define cbc:DebitNoteTypeCode: emitirlo provoca el rechazo ZB01');
  assert.ok(xml.includes('<cac:RequestedMonetaryTotal>'));
  assert.ok(!xml.includes('<cac:LegalMonetaryTotal>'));

  // La nota crédito sí lleva ambos elementos propios.
  const nc = notaXml('91');
  assert.ok(nc.includes('<cbc:CreditNoteTypeCode>91</cbc:CreditNoteTypeCode>'));
  assert.ok(nc.includes('<cac:LegalMonetaryTotal>'));
});

test('el AttachedDocument cumple UBL-AttachedDocument-2.1.xsd', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(facturaXml());
  const xml = construirAttachedDocument({
    documento: {
      tipo_documento: '01', numero_documento: 'SETP990000001', cufe: CUFE,
      tipo_codigo_unico: 'CUFE', fecha_emision: '2026-08-24',
      hora_emision: '10:30:00-05:00', codigo_respuesta: '02',
    },
    xmlFactura: xmlFirmado,
    applicationResponse: '<ApplicationResponse><ID>AR-1</ID></ApplicationResponse>',
    emisor: parte, adquiriente: parte, ambiente: '2',
  });
  const r = await validarXsd(xml);
  assert.equal(r.esquema, 'UBL-AttachedDocument-2.1.xsd');
  assert.equal(r.valido, true, JSON.stringify(r.errores, null, 2));
});

test('el validador detecta un elemento inexistente', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(facturaXml());
  const roto = xmlFirmado.replace(
    '<cbc:InvoiceTypeCode>01</cbc:InvoiceTypeCode>',
    '<cbc:CampoInventado>x</cbc:CampoInventado>',
  );
  const r = await validarXsd(roto, { raiz: 'Invoice' });
  assert.equal(r.valido, false);
  assert.ok(r.errores.some((e) => /CampoInventado/.test(e.mensaje)));
});

test('el validador detecta elementos fuera de la secuencia UBL', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(facturaXml());
  const desordenado = xmlFirmado.replace(
    /(<cbc:IssueDate>[^<]*<\/cbc:IssueDate>)(<cbc:IssueTime>[^<]*<\/cbc:IssueTime>)/,
    '$2$1',
  );
  assert.notEqual(desordenado, xmlFirmado);
  const r = await validarXsd(desordenado, { raiz: 'Invoice' });
  assert.equal(r.valido, false, 'el orden de los elementos UBL es significativo');
});

test('asegurarXsdValido lanza con el detalle de los errores', async (t) => {
  if (saltarSiFaltan(t)) return;
  const { xmlFirmado } = await firmarXmlXades(facturaXml());
  // cbc:IssueDate es minOccurs="1" en UBL-Invoice-2.1.xsd.
  const roto = xmlFirmado.replace(/<cbc:IssueDate>[^<]*<\/cbc:IssueDate>/, '');
  assert.notEqual(roto, xmlFirmado);

  await assert.rejects(
    () => asegurarXsdValido(roto, { raiz: 'Invoice', contexto: 'SETP990000001' }),
    (error) => {
      assert.equal(error.code, 'XML_BUILD_ERROR');
      assert.match(error.message, /SETP990000001/);
      assert.match(error.message, /UBL-Invoice-2\.1\.xsd/);
      return true;
    },
  );
});

test('el XSD no sustituye a las reglas de negocio de la DIAN', async (t) => {
  if (saltarSiFaltan(t)) return;
  // cbc:UBLVersionID es minOccurs="0" en UBL 2.1: quitarlo NO rompe el esquema,
  // pero la DIAN lo exige (§7.10.1, "Campo versión del UBL es obligatorio").
  // Es la razón por la que la validación XSD es una puerta necesaria pero no
  // suficiente antes de enviar.
  const { xmlFirmado } = await firmarXmlXades(facturaXml());
  const sinVersion = xmlFirmado.replace('<cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>', '');
  assert.notEqual(sinVersion, xmlFirmado);

  const r = await validarXsd(sinVersion, { raiz: 'Invoice' });
  assert.equal(r.valido, true, 'el XSD por sí solo no detecta la falta de UBLVersionID');
});

test('un XML sin esquema asociado se rechaza con un mensaje claro', async () => {
  await assert.rejects(
    () => validarXsd('<Cualquiera xmlns="urn:x"/>'),
    /No hay esquema XSD asociado al elemento raíz "Cualquiera"/,
  );
});
