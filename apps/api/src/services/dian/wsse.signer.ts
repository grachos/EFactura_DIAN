/**
 * ════════════════════════════════════════════════════════════════════════════
 *  WS-Security 1.0 — firma del sobre SOAP hacia la DIAN
 * ════════════════════════════════════════════════════════════════════════════
 *
 * El servicio `WcfDianCustomerServices.svc` autentica al emisor mediante una
 * firma XMLDSig sobre el sobre SOAP:
 *
 *   - `wsse:BinarySecurityToken` transporta el certificado X.509 (Base64 DER).
 *   - Se firman DOS elementos: `wsu:Timestamp` y `soap:Body`.
 *   - Canonicalización EXCLUSIVA (xml-exc-c14n#), a diferencia de la firma
 *     XAdES del documento UBL que usa c14n inclusiva.
 *   - `ds:KeyInfo` referencia el token mediante `wsse:SecurityTokenReference`.
 *
 * Esta firma es independiente de la firma XAdES-EPES del XML: una autentica el
 * canal, la otra da validez jurídica al documento.
 */
import { randomUUID } from 'node:crypto';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import type { Document, Element, Node } from '@xmldom/xmldom';
import * as xp from '../../core/xpath.js';
import { ExclusiveCanonicalization, findAncestorNs } from 'xml-crypto';
import { ALGO, NS } from '../../config/constants.js';
import { DianTransportError } from '../../core/errors.js';
import { firmarRsaSha256, sha256Base64 } from '../signature/certificate.js';
import type { CertificadoCargado } from '../../types/dian.js';

const excC14n = new ExclusiveCanonicalization();
const serializer = new XMLSerializer();

const VALUE_TYPE_X509 =
  'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3';
const ENCODING_BASE64 =
  'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary';

/**
 * Canonicaliza un nodo con c14n exclusiva, propagando namespaces de ancestros
 * y respetando la lista de prefijos inclusivos.
 */
const canonicalizarExc = (
  doc: Document, elemento: Node, rutaXpath: string, prefijosInclusivos: string[] = [],
): string =>
  excC14n.process(elemento as never, {
    ancestorNamespaces: findAncestorNs(doc as never, rutaXpath),
    inclusiveNamespacesPrefixList: prefijosInclusivos,
  }) as string;

const seleccionar = (doc: Document, ruta: string): Element => {
  const encontrado = xp.nodo(ruta, doc);
  if (!encontrado) throw new DianTransportError(`No se encontró el nodo ${ruta} en el sobre SOAP.`);
  return encontrado;
};

/**
 * Firma el sobre SOAP e inyecta la cabecera `wsse:Security`.
 *
 * El sobre de entrada debe traer ya:
 *   - `<wsse:Security>` vacío en el Header
 *   - `<wsu:Timestamp wsu:Id="TS-...">` dentro de Security
 *   - `<soap:Body wsu:Id="Body-...">`
 *
 * @param {string} sobreXml
 * @param {object} certificado  Resultado de `cargarCertificado`
 * @param {{ idTimestamp: string, idBody: string }} ids
 * @returns {string} Sobre SOAP firmado
 */
export const firmarSobreSoap = (
  sobreXml: string,
  certificado: CertificadoCargado,
  ids: { idTimestamp: string; idBody: string },
): string => {
  const doc = new DOMParser().parseFromString(sobreXml, 'text/xml');

  const idToken = `X509-${randomUUID()}`;
  const idKeyInfo = `KI-${randomUUID()}`;
  const idStr = `STR-${randomUUID()}`;
  const idSignature = `SIG-${randomUUID()}`;

  const security = seleccionar(doc, "//*[local-name()='Security']");

  // ─── BinarySecurityToken (debe ir antes de la firma) ─────────────────────
  const tokenXml =
    `<wsse:BinarySecurityToken xmlns:wsse="${NS.wsse}" xmlns:wsu="${NS.wsu}" ` +
    `EncodingType="${ENCODING_BASE64}" ValueType="${VALUE_TYPE_X509}" wsu:Id="${idToken}">` +
    `${certificado.certificateDerBase64}</wsse:BinarySecurityToken>`;
  const nodoToken = doc.importNode(
    new DOMParser().parseFromString(tokenXml, 'text/xml').documentElement!, true,
  );
  security.insertBefore(nodoToken, security.firstChild);

  // ─── Digests de Timestamp y Body ─────────────────────────────────────────
  const rutaTimestamp = `//*[local-name()='Timestamp'][@*[local-name()='Id']='${ids.idTimestamp}']`;
  const rutaBody = `//*[local-name()='Body'][@*[local-name()='Id']='${ids.idBody}']`;

  const digestTimestamp = sha256Base64(Buffer.from(
    canonicalizarExc(doc, seleccionar(doc, rutaTimestamp), rutaTimestamp, ['wsse', 'soap']),
    'utf8',
  ));
  const digestBody = sha256Base64(Buffer.from(
    canonicalizarExc(doc, seleccionar(doc, rutaBody), rutaBody, ['soap']),
    'utf8',
  ));

  const referencia = (uri: string, digest: string, prefixList: string): string =>
    `<ds:Reference URI="#${uri}">` +
      '<ds:Transforms>' +
        `<ds:Transform Algorithm="${ALGO.c14nExc}">` +
          `<ec:InclusiveNamespaces xmlns:ec="${ALGO.c14nExc}" PrefixList="${prefixList}"/>` +
        '</ds:Transform>' +
      '</ds:Transforms>' +
      `<ds:DigestMethod Algorithm="${ALGO.sha256}"/>` +
      `<ds:DigestValue>${digest}</ds:DigestValue>` +
    '</ds:Reference>';

  const signedInfoXml =
    `<ds:SignedInfo xmlns:ds="${NS.ds}">` +
      `<ds:CanonicalizationMethod Algorithm="${ALGO.c14nExc}"/>` +
      `<ds:SignatureMethod Algorithm="${ALGO.rsaSha256}"/>` +
      referencia(ids.idTimestamp, digestTimestamp, 'wsse soap') +
      referencia(ids.idBody, digestBody, 'soap') +
    '</ds:SignedInfo>';

  const signatureXml =
    `<ds:Signature xmlns:ds="${NS.ds}" Id="${idSignature}">` +
      signedInfoXml +
      '<ds:SignatureValue/>' +
      `<ds:KeyInfo Id="${idKeyInfo}">` +
        `<wsse:SecurityTokenReference xmlns:wsse="${NS.wsse}" xmlns:wsu="${NS.wsu}" wsu:Id="${idStr}">` +
          `<wsse:Reference URI="#${idToken}" ValueType="${VALUE_TYPE_X509}"/>` +
        '</wsse:SecurityTokenReference>' +
      '</ds:KeyInfo>' +
    '</ds:Signature>';

  const nodoSignature = doc.importNode(
    new DOMParser().parseFromString(signatureXml, 'text/xml').documentElement!, true,
  );
  // La firma va después del token y antes del Timestamp.
  security.insertBefore(nodoSignature, nodoToken.nextSibling);

  // ─── Firmar el SignedInfo ────────────────────────────────────────────────
  const rutaSignedInfo =
    `//*[local-name()='Signature'][@Id='${idSignature}']/*[local-name()='SignedInfo']`;
  const signedInfoC14n = canonicalizarExc(
    doc, seleccionar(doc, rutaSignedInfo), rutaSignedInfo, [],
  );
  const firma = firmarRsaSha256(Buffer.from(signedInfoC14n, 'utf8'), certificado.privateKey);

  const nodoSignatureValue = seleccionar(
    doc, `//*[local-name()='Signature'][@Id='${idSignature}']/*[local-name()='SignatureValue']`,
  );
  nodoSignatureValue.appendChild(doc.createTextNode(firma));

  return serializer.serializeToString(doc as never);
};
