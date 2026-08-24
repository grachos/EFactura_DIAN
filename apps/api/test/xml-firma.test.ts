import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import xpath from 'xpath';

import { calcularTotales } from '../src/services/totales.service.js';
import { construirFacturaXml } from '../src/services/xml/invoice.builder.js';
import { construirNotaXml } from '../src/services/xml/nota.builder.js';
import { firmarXmlXades, verificarFirmaXades } from '../src/services/signature/xades.signer.js';
import { comprimirXmlBase64, descomprimirBase64, nombreArchivoXml } from '../src/services/dian/zip.service.js';
import { construirUrlQr, generarQrBase64 } from '../src/services/output/qr.service.js';
import { parsearRespuestaDian, resumirRespuesta } from '../src/services/dian/response.parser.js';

const totales = calcularTotales([
  { descripcion: 'Servicio de consultoría', cantidad: 2, valorUnitario: 100000, porcentajeIva: 19 },
  { descripcion: 'Licencia', cantidad: 1, valorUnitario: 50000, porcentajeIva: 19, descuento: 5000 },
]);

const emisor = {
  tipoIdentificacion: '31', numeroDocumento: '901234567', digitoVerificacion: '8',
  razonSocial: 'MI EMPRESA SAS', tipoPersona: '1', regimenFiscal: '48',
  responsabilidades: 'O-13;O-15', matricula: '00000000', direccion: 'CALLE 1 # 2-34',
  municipio: '05001', departamento: '05', pais: 'CO',
  email: 'fe@miempresa.com', telefono: '6041234567', nit: '901234567', dv: '8',
};

const adquiriente = {
  tipoIdentificacion: '31', numeroDocumento: '900123456', digitoVerificacion: '1',
  razonSocial: 'CLIENTE & CIA SAS', tipoPersona: '1', regimenFiscal: '48',
  responsabilidades: 'O-13', direccion: 'CRA 5 # 10-20', municipio: '11001',
  departamento: '11', pais: 'CO', email: 'cliente@ejemplo.com',
};

const CUFE = 'a'.repeat(96);

const construirFacturaDePrueba = () => construirFacturaXml({
  numeroDocumento: 'SETP990000001', cufe: CUFE,
  fechaEmision: '2026-08-24', horaEmision: '10:30:00-05:00',
  fechaVencimiento: '2026-09-23', moneda: 'COP', ambiente: '2',
  emisor, adquiriente, totales,
  resolucion: {
    numero: '18760000001', prefijo: 'SETP', desde: 990000000, hasta: 995000000,
    fechaDesde: '2026-01-01', fechaHasta: '2026-12-31',
  },
  software: { id: 'sw-id', securityCode: 'b'.repeat(96) },
  qrData: construirUrlQr(CUFE, '2'),
  pago: { formaPago: '2', medioPago: '31' },
});

const sel = (doc, ruta) => xpath.select(`string(${ruta})`, doc);

test('la factura UBL declara los namespaces y el perfil DIAN', () => {
  const doc = new DOMParser().parseFromString(construirFacturaDePrueba(), 'text/xml');
  assert.equal(doc.documentElement.nodeName, 'Invoice');
  assert.equal(sel(doc, "//*[local-name()='UBLVersionID']"), 'UBL 2.1');
  assert.equal(sel(doc, "//*[local-name()='ProfileID']"), 'DIAN 2.1: Factura Electrónica de Venta');
  assert.equal(sel(doc, "//*[local-name()='ProfileExecutionID']"), '2');
  assert.equal(sel(doc, "//*[local-name()='InvoiceTypeCode']"), '01');
});

test('el CUFE va en cbc:UUID con schemeName CUFE-SHA384', () => {
  const doc = new DOMParser().parseFromString(construirFacturaDePrueba(), 'text/xml');
  const uuid = xpath.select("//*[local-name()='UUID']", doc)[0];
  assert.equal(uuid.textContent, CUFE);
  assert.equal(uuid.getAttribute('schemeName'), 'CUFE-SHA384');
});

test('hay dos UBLExtension: DianExtensions y el contenedor de la firma', () => {
  const doc = new DOMParser().parseFromString(construirFacturaDePrueba(), 'text/xml');
  const extensiones = xpath.select("//*[local-name()='UBLExtension']", doc);
  assert.equal(extensiones.length, 2);
  assert.ok(xpath.select("//*[local-name()='DianExtensions']", doc).length === 1);
  assert.ok(xpath.select("//*[local-name()='SoftwareSecurityCode']", doc).length === 1);
  assert.equal(
    sel(doc, "//*[local-name()='QRCode']"),
    'https://catalogo-vpfe-hab.dian.gov.co/document/searchqr?documentkey=' + CUFE,
  );
});

test('emisor y adquiriente se mapean a las partes UBL correctas', () => {
  const doc = new DOMParser().parseFromString(construirFacturaDePrueba(), 'text/xml');
  assert.equal(
    sel(doc, "//*[local-name()='AccountingSupplierParty']//*[local-name()='RegistrationName'][1]"),
    'MI EMPRESA SAS',
  );
  assert.equal(
    sel(doc, "//*[local-name()='AccountingCustomerParty']//*[local-name()='RegistrationName'][1]"),
    'CLIENTE & CIA SAS',
  );
  const companyId = xpath.select(
    "//*[local-name()='AccountingSupplierParty']//*[local-name()='CompanyID']", doc,
  )[0];
  assert.equal(companyId.getAttribute('schemeID'), '8');
  assert.equal(companyId.getAttribute('schemeName'), '31');
});

test('TaxTotal discrimina el IVA y LegalMonetaryTotal cuadra', () => {
  const doc = new DOMParser().parseFromString(construirFacturaDePrueba(), 'text/xml');
  assert.equal(
    sel(doc, "/*/*[local-name()='TaxTotal']/*[local-name()='TaxAmount']"),
    totales.totalIva.toFixed(2),
  );
  assert.equal(
    sel(doc, "//*[local-name()='LegalMonetaryTotal']/*[local-name()='LineExtensionAmount']"),
    totales.subtotal.toFixed(2),
  );
  assert.equal(
    sel(doc, "//*[local-name()='LegalMonetaryTotal']/*[local-name()='PayableAmount']"),
    totales.totalAPagar.toFixed(2),
  );
  const montos = xpath.select("//*[local-name()='PayableAmount']", doc);
  assert.equal(montos[0].getAttribute('currencyID'), 'COP');
});

test('hay una InvoiceLine por ítem con su cantidad y unidad', () => {
  const doc = new DOMParser().parseFromString(construirFacturaDePrueba(), 'text/xml');
  const lineas = xpath.select("//*[local-name()='InvoiceLine']", doc);
  assert.equal(lineas.length, 2);
  assert.equal(sel(doc, "//*[local-name()='LineCountNumeric']"), '2');
  const cantidad = xpath.select("//*[local-name()='InvoicedQuantity']", doc)[0];
  assert.equal(cantidad.getAttribute('unitCode'), '94');
});

test('los caracteres especiales del adquiriente se escapan', () => {
  const xml = construirFacturaDePrueba();
  assert.ok(xml.includes('CLIENTE &amp; CIA SAS'));
  assert.ok(!xml.includes('CLIENTE & CIA'));
});

test('la nota crédito usa raíz CreditNote, CUDE y referencia el documento afectado', () => {
  const xml = construirNotaXml({
    tipoDocumento: '91', numeroDocumento: 'NC1', cude: 'c'.repeat(96),
    fechaEmision: '2026-08-25', horaEmision: '11:00:00-05:00', moneda: 'COP', ambiente: '2',
    emisor, adquiriente, totales,
    referencia: { numeroDocumento: 'SETP990000001', cufe: CUFE, fechaEmision: '2026-08-24' },
    codigoCorreccion: '2', razonNota: 'Anulación de factura',
    software: { id: 'sw-id', securityCode: 'b'.repeat(96) },
    qrData: construirUrlQr('c'.repeat(96), '2'),
  });

  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  assert.equal(doc.documentElement.nodeName, 'CreditNote');
  assert.equal(sel(doc, "//*[local-name()='CreditNoteTypeCode']"), '91');
  assert.equal(sel(doc, "//*[local-name()='CustomizationID']"), '20');
  assert.equal(
    sel(doc, "//*[local-name()='InvoiceDocumentReference']/*[local-name()='UUID']"), CUFE,
  );
  assert.equal(sel(doc, "//*[local-name()='ResponseCode']"), '2');
  assert.equal(xpath.select("//*[local-name()='CreditNoteLine']", doc).length, 2);
  // Las notas no llevan datos de resolución.
  assert.equal(xpath.select("//*[local-name()='InvoiceControl']", doc).length, 0);
});

test('la firma XAdES-EPES se inyecta en UBLExtensions y verifica localmente', async () => {
  const { xmlFirmado } = await firmarXmlXades(construirFacturaDePrueba());
  const doc = new DOMParser().parseFromString(xmlFirmado, 'text/xml');

  const firma = xpath.select(
    "//*[local-name()='UBLExtension'][2]/*[local-name()='ExtensionContent']/*[local-name()='Signature']",
    doc,
  );
  assert.equal(firma.length, 1, 'la firma debe estar en la segunda UBLExtension');

  assert.equal(
    xpath.select("//*[local-name()='SignatureMethod']", doc)[0].getAttribute('Algorithm'),
    'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  );
  assert.equal(
    xpath.select("//*[local-name()='Transform']", doc)[0].getAttribute('Algorithm'),
    'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
  );

  // Perfil EPES: identificador de política de firma presente.
  assert.match(
    sel(doc, "//*[local-name()='SignaturePolicyIdentifier']//*[local-name()='Identifier']"),
    /politicadefirma/,
  );
  assert.equal(sel(doc, "//*[local-name()='ClaimedRole']"), 'supplier');

  // Tres referencias: documento, KeyInfo y SignedProperties.
  assert.equal(xpath.select("//*[local-name()='Reference']", doc).length, 3);

  const verificacion = verificarFirmaXades(xmlFirmado);
  assert.equal(verificacion.valida, true, JSON.stringify(verificacion.detalles));
});

test('alterar el XML firmado invalida la verificación', async () => {
  const { xmlFirmado } = await firmarXmlXades(construirFacturaDePrueba());
  const alterado = xmlFirmado.replace('>291550.00<', '>1.00<');
  assert.notEqual(alterado, xmlFirmado);
  assert.equal(verificarFirmaXades(alterado).valida, false);
});

test('el nombre de archivo sigue la convención del Anexo Técnico', () => {
  assert.equal(
    nombreArchivoXml({ tipoDocumento: '01', nitEmisor: '901234567', consecutivo: 1 }),
    'fv090123456700000001.xml',
  );
  assert.equal(
    nombreArchivoXml({ tipoDocumento: '91', nitEmisor: '901234567', consecutivo: 255 }),
    'nc0901234567000000FF.xml',
  );
});

test('el ZIP en memoria es reversible y produce Base64 válido', () => {
  const xml = '<Invoice>contenido</Invoice>';
  const { zipBase64, nombreZip } = comprimirXmlBase64(xml, 'fv123.xml');
  assert.equal(nombreZip, 'fv123.zip');
  assert.match(zipBase64, /^[A-Za-z0-9+/]+=*$/);

  const [entrada] = descomprimirBase64(zipBase64);
  assert.equal(entrada.nombre, 'fv123.xml');
  assert.equal(entrada.contenido, xml);
});

test('el QR apunta al catálogo DIAN y se codifica como PNG Base64', async () => {
  const url = construirUrlQr(CUFE, '1');
  assert.equal(url, `https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=${CUFE}`);
  const dataUri = await generarQrBase64(url);
  assert.match(dataUri, /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
});

test('parsea una respuesta SendBillSync aprobada', () => {
  const applicationResponse = '<ApplicationResponse><ID>1</ID></ApplicationResponse>';
  const soap = `<?xml version="1.0"?>
    <s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
      <s:Body>
        <SendBillSyncResponse xmlns="http://wcf.dian.colombia">
          <SendBillSyncResult>
            <ErrorMessage/>
            <IsValid>true</IsValid>
            <StatusCode>00</StatusCode>
            <StatusDescription>Procesado Correctamente.</StatusDescription>
            <StatusMessage>La Factura electronica SETP990000001 ha sido autorizada.</StatusMessage>
            <XmlBase64Bytes>${Buffer.from(applicationResponse).toString('base64')}</XmlBase64Bytes>
            <XmlDocumentKey>${CUFE}</XmlDocumentKey>
          </SendBillSyncResult>
        </SendBillSyncResponse>
      </s:Body>
    </s:Envelope>`;

  const r = parsearRespuestaDian(soap);
  assert.equal(r.esValida, true);
  assert.equal(r.aprobado, true);
  assert.equal(r.estado, 'APROBADO');
  assert.equal(r.codigo, '00');
  assert.equal(r.cufe, CUFE);
  assert.equal(r.applicationResponse, applicationResponse);
});

test('parsea un rechazo y consolida los mensajes de error', () => {
  const soap = `<?xml version="1.0"?>
    <s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
      <s:Body>
        <SendBillSyncResponse xmlns="http://wcf.dian.colombia">
          <SendBillSyncResult>
            <ErrorMessage>
              <string>Regla: FAJ26, Rechazo: Valor CUFE procesado no está calculado correctamente.</string>
              <string>Regla: FAD09, Rechazo: NIT del adquiriente no existe.</string>
            </ErrorMessage>
            <IsValid>false</IsValid>
            <StatusCode>99</StatusCode>
            <StatusDescription>Validación contiene errores en campos mandatorios.</StatusDescription>
          </SendBillSyncResult>
        </SendBillSyncResponse>
      </s:Body>
    </s:Envelope>`;

  const r = parsearRespuestaDian(soap);
  assert.equal(r.aprobado, false);
  assert.equal(r.estado, 'RECHAZADO');
  assert.equal(r.errores.length, 2);
  assert.match(resumirRespuesta(r), /FAJ26/);
});

test('un SOAP Fault se convierte en error de transporte no recuperable', () => {
  const soap = `<?xml version="1.0"?>
    <s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
      <s:Body><s:Fault>
        <s:Code><s:Value>s:Sender</s:Value></s:Code>
        <s:Reason><s:Text xml:lang="es">Token de seguridad inválido</s:Text></s:Reason>
      </s:Fault></s:Body>
    </s:Envelope>`;
  assert.throws(() => parsearRespuestaDian(soap), /SOAP Fault/);
});
