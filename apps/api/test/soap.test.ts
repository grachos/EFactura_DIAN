import test from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, X509Certificate } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import xpath from 'xpath';
import { ExclusiveCanonicalization, findAncestorNs } from 'xml-crypto';

import { cargarCertificado } from '../src/services/signature/certificate.js';
import { construirSobreFirmado, cuerpoSendBillSync } from '../src/services/dian/soap.envelope.js';
import { construirAttachedDocument } from '../src/services/xml/attachedDocument.builder.js';

const sel = (doc, ruta) => xpath.select(`string(${ruta})`, doc);
const excC14n = new ExclusiveCanonicalization();

const construirSobreDePrueba = async () => {
  const certificado = await cargarCertificado();
  const { xml, endpoint, action } = construirSobreFirmado(
    'SendBillSync',
    cuerpoSendBillSync({ nombreZip: 'fv090123456700000001.zip', zipBase64: 'UEsDBBQ=' }),
    certificado,
  );
  return { xml, endpoint, action, certificado };
};

test('el sobre apunta al endpoint de habilitación con la SOAPAction correcta', async () => {
  const { endpoint, action } = await construirSobreDePrueba();
  assert.equal(endpoint, 'https://vpfe-hab.dian.gov.co/WcfDianCustomerServices.svc');
  assert.equal(action, 'http://wcf.dian.colombia/IWcfDianCustomerServices/SendBillSync');
});

test('el cuerpo lleva fileName y contentFile en el namespace wcf.dian.colombia', async () => {
  const { xml } = await construirSobreDePrueba();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  const sendBill = xpath.select("//*[local-name()='SendBillSync']", doc)[0];
  assert.equal(sendBill.namespaceURI, 'http://wcf.dian.colombia');
  assert.equal(sel(doc, "//*[local-name()='fileName']"), 'fv090123456700000001.zip');
  assert.equal(sel(doc, "//*[local-name()='contentFile']"), 'UEsDBBQ=');
});

test('la cabecera wsse:Security lleva el BinarySecurityToken con el certificado', async () => {
  const { xml, certificado } = await construirSobreDePrueba();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  const security = xpath.select("//*[local-name()='Security']", doc)[0];
  assert.ok(security, 'debe existir wsse:Security');
  assert.equal(security.getAttribute('soap:mustUnderstand'), 'true');

  const token = xpath.select("//*[local-name()='BinarySecurityToken']", doc)[0];
  assert.equal(token.textContent, certificado.certificateDerBase64);
  assert.match(token.getAttribute('ValueType'), /X509v3$/);
  assert.match(token.getAttribute('EncodingType'), /Base64Binary$/);
});

test('se firman exactamente el Timestamp y el Body con c14n exclusiva', async () => {
  const { xml } = await construirSobreDePrueba();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  const referencias = xpath.select(
    "//*[local-name()='Security']//*[local-name()='Reference'][@URI]", doc,
  ).filter((r) => r.getAttribute('URI').startsWith('#TS-') || r.getAttribute('URI').startsWith('#Body-'));
  assert.equal(referencias.length, 2);

  const uris = referencias.map((r) => r.getAttribute('URI'));
  assert.ok(uris.some((u) => u.startsWith('#TS-')), 'debe firmarse el wsu:Timestamp');
  assert.ok(uris.some((u) => u.startsWith('#Body-')), 'debe firmarse el soap:Body');

  const c14nMethod = xpath.select(
    "//*[local-name()='Security']//*[local-name()='CanonicalizationMethod']", doc,
  )[0];
  assert.equal(c14nMethod.getAttribute('Algorithm'), 'http://www.w3.org/2001/10/xml-exc-c14n#');
});

test('el KeyInfo referencia el token vía SecurityTokenReference', async () => {
  const { xml } = await construirSobreDePrueba();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  const idToken = xpath.select("//*[local-name()='BinarySecurityToken']", doc)[0]
    .getAttribute('wsu:Id');
  const referencia = xpath.select(
    "//*[local-name()='SecurityTokenReference']/*[local-name()='Reference']", doc,
  )[0];
  assert.equal(referencia.getAttribute('URI'), `#${idToken}`);
});

test('la firma WS-Security valida contra la clave pública del certificado', async () => {
  const { xml, certificado } = await construirSobreDePrueba();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  const firma = xpath.select("//*[local-name()='Security']/*[local-name()='Signature']", doc)[0];
  const idFirma = firma.getAttribute('Id');
  const rutaSignedInfo =
    `//*[local-name()='Signature'][@Id='${idFirma}']/*[local-name()='SignedInfo']`;
  const nodoSignedInfo = xpath.select(rutaSignedInfo, doc)[0];

  const canonico = excC14n.process(nodoSignedInfo, {
    ancestorNamespaces: findAncestorNs(doc, rutaSignedInfo),
    inclusiveNamespacesPrefixList: [],
  });

  const valor = sel(doc, `//*[local-name()='Signature'][@Id='${idFirma}']/*[local-name()='SignatureValue']`)
    .replace(/\s/g, '');

  const x509 = new X509Certificate(certificado.certificatePem);
  const verify = createVerify('RSA-SHA256');
  verify.update(Buffer.from(canonico, 'utf8'));
  verify.end();

  assert.equal(verify.verify(x509.publicKey, valor, 'base64'), true);
});

test('el Timestamp declara una ventana de validez en UTC', async () => {
  const { xml } = await construirSobreDePrueba();
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  const creado = sel(doc, "//*[local-name()='Created']");
  const expira = sel(doc, "//*[local-name()='Expires']");
  assert.match(creado, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(new Date(expira) > new Date(creado));
});

test('el AttachedDocument envuelve la factura y el ApplicationResponse en CDATA', () => {
  const documento = {
    tipo_documento: '01', numero_documento: 'SETP990000001', cufe: 'a'.repeat(96),
    tipo_codigo_unico: 'CUFE', fecha_emision: '2026-08-24', hora_emision: '10:30:00-05:00',
    codigo_respuesta: '02',
  };
  const parte = {
    razonSocial: 'X SAS', numeroDocumento: '901234567', digitoVerificacion: '8',
    tipoIdentificacion: '31', regimenFiscal: '48', responsabilidades: 'O-13',
  };

  const xml = construirAttachedDocument({
    documento,
    xmlFactura: '<Invoice><cbc:ID>SETP990000001</cbc:ID></Invoice>',
    applicationResponse: '<ApplicationResponse><ID>AR-1</ID></ApplicationResponse>',
    emisor: parte, adquiriente: parte, ambiente: '2',
  });

  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  assert.equal(doc.documentElement.nodeName, 'AttachedDocument');
  assert.equal(sel(doc, "//*[local-name()='DocumentType'][1]"), 'Contenedor de Factura Electrónica');
  assert.ok(xml.includes('<![CDATA[<Invoice>'));
  assert.ok(xml.includes('<![CDATA[<ApplicationResponse>'));
  assert.equal(
    sel(doc, "//*[local-name()='ResultOfVerification']/*[local-name()='ValidationResultCode']"), '02',
  );
});

test('el AttachedDocument exige que el documento ya esté validado por la DIAN', () => {
  assert.throws(
    () => construirAttachedDocument({
      documento: { numero_documento: 'X' },
      xmlFactura: '<Invoice/>',
      applicationResponse: null,
      emisor: {}, adquiriente: {}, ambiente: '2',
    }),
    /ApplicationResponse/,
  );
});
