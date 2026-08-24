/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Firma XAdES-EPES (enveloped) sobre XML UBL 2.1 — Política de firma DIAN v2
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La firma se construye a mano porque XAdES exige que el digest de
 * `xades:SignedProperties` esté referenciado dentro de `ds:SignedInfo`, y las
 * librerías genéricas de XMLDSig no permiten inyectar ese `ds:Object` antes de
 * calcular los digests. El proceso es:
 *
 *   1. Digest del documento           -> Reference URI=""  (enveloped-signature)
 *   2. Digest de ds:KeyInfo           -> Reference URI="#...-keyinfo"
 *   3. Digest de xades:SignedProperties -> Reference URI="#...-signedprops"
 *   4. Canonicalizar ds:SignedInfo y firmarlo con RSA-SHA256
 *   5. Inyectar ds:Signature en el SEGUNDO ext:ExtensionContent
 *
 * Canonicalización: XML-C14N 1.0 inclusiva (REC-xml-c14n-20010315), que es la
 * declarada en ds:CanonicalizationMethod y la que aplica por defecto a las
 * referencias sin transformada explícita.
 */
import { randomUUID, createVerify, X509Certificate } from 'node:crypto';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import type { Document, Element, Node } from '@xmldom/xmldom';
import { C14nCanonicalization, findAncestorNs } from 'xml-crypto';
import { ALGO, NS } from '../../config/constants.js';
import { SignatureError } from '../../core/errors.js';
import * as xp from '../../core/xpath.js';
import { timestampDian } from '../../utils/datetime.js';
import { cargarCertificado, firmarRsaSha256, sha256Base64 } from './certificate.js';
import type { CertificadoCargado } from '../../types/dian.js';

export interface OpcionesFirma {
  certificado?: CertificadoCargado;
  rol?: string;
  momento?: Date;
}

export interface ResultadoFirma {
  xmlFirmado: string;
  idFirma: string;
  momentoFirma: string;
}

interface IdsFirma {
  firma: string;
  ref0: string;
  sigValue: string;
  keyInfo: string;
  signedProps: string;
}

const c14n = new C14nCanonicalization();
const serializer = new XMLSerializer();

/** Escapa texto para insertarlo como contenido de un elemento. */
const esc = (valor: string): string =>
  String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Canonicaliza un nodo propagando los namespaces heredados de sus ancestros. */
const canonicalizar = (doc: Document, elemento: Node, rutaXpath: string): string => {
  const ancestros = findAncestorNs(doc as never, rutaXpath);
  return c14n.process(elemento as never, { ancestorNamespaces: ancestros }) as string;
};

/** Parsea un fragmento XML y lo importa al documento destino. */
const importarFragmento = (doc: Document, fragmento: string): Element => {
  const parseado = new DOMParser().parseFromString(fragmento, 'text/xml');
  const error = xp.nodo("//*[local-name()='parsererror']", parseado);
  if (error) throw new SignatureError(`Fragmento XML de firma inválido: ${error.textContent}`);
  const raiz = parseado.documentElement;
  if (!raiz) throw new SignatureError('El fragmento XML de firma no tiene elemento raíz.');
  return doc.importNode(raiz, true) as Element;
};

/** Localiza el contenedor donde va la firma: último ext:ExtensionContent. */
const localizarContenedorFirma = (doc: Document): Element => {
  const contenedores = xp.nodos(
    "/*/*[local-name()='UBLExtensions']/*[local-name()='UBLExtension']/*[local-name()='ExtensionContent']",
    doc,
  );
  if (!contenedores.length) {
    throw new SignatureError(
      'El XML no contiene ext:UBLExtensions/ext:UBLExtension/ext:ExtensionContent. ' +
      'La DIAN exige dos extensiones: DianExtensions y el contenedor de la firma.',
    );
  }
  return contenedores[contenedores.length - 1]!;
};

/** ds:KeyInfo con el certificado de firma en Base64 DER. */
const construirKeyInfo = (id: string, cert: CertificadoCargado): string => `<ds:KeyInfo xmlns:ds="${NS.ds}" Id="${id}">` +
  '<ds:X509Data>' +
  `<ds:X509Certificate>${cert.certificateDerBase64}</ds:X509Certificate>` +
  '</ds:X509Data>' +
  '</ds:KeyInfo>';

/** ds:Object con las xades:QualifyingProperties (perfil EPES). */
const construirQualifyingProperties = (
  { idFirma, idSignedProps, cert, momentoFirma, rol }: {
    idFirma: string; idSignedProps: string; cert: CertificadoCargado;
    momentoFirma: string; rol: string;
  },
): string =>
  `<ds:Object xmlns:ds="${NS.ds}">` +
    `<xades:QualifyingProperties xmlns:xades="${NS.xades}" Target="#${idFirma}">` +
      `<xades:SignedProperties Id="${idSignedProps}">` +
        '<xades:SignedSignatureProperties>' +
          `<xades:SigningTime>${momentoFirma}</xades:SigningTime>` +
          '<xades:SigningCertificate>' +
            '<xades:Cert>' +
              '<xades:CertDigest>' +
                `<ds:DigestMethod Algorithm="${ALGO.sha256}"/>` +
                `<ds:DigestValue>${cert.digestSha256Base64}</ds:DigestValue>` +
              '</xades:CertDigest>' +
              '<xades:IssuerSerial>' +
                `<ds:X509IssuerName>${esc(cert.issuerName)}</ds:X509IssuerName>` +
                `<ds:X509SerialNumber>${cert.serialNumber}</ds:X509SerialNumber>` +
              '</xades:IssuerSerial>' +
            '</xades:Cert>' +
          '</xades:SigningCertificate>' +
          '<xades:SignaturePolicyIdentifier>' +
            '<xades:SignaturePolicyId>' +
              '<xades:SigPolicyId>' +
                `<xades:Identifier>${esc(ALGO.policyId)}</xades:Identifier>` +
                `<xades:Description>${esc(ALGO.policyDescription)}</xades:Description>` +
              '</xades:SigPolicyId>' +
              '<xades:SigPolicyHash>' +
                `<ds:DigestMethod Algorithm="${ALGO.sha256}"/>` +
                `<ds:DigestValue>${ALGO.policyHash}</ds:DigestValue>` +
              '</xades:SigPolicyHash>' +
            '</xades:SignaturePolicyId>' +
          '</xades:SignaturePolicyIdentifier>' +
          '<xades:SignerRole>' +
            '<xades:ClaimedRoles>' +
              `<xades:ClaimedRole>${esc(rol)}</xades:ClaimedRole>` +
            '</xades:ClaimedRoles>' +
          '</xades:SignerRole>' +
        '</xades:SignedSignatureProperties>' +
      '</xades:SignedProperties>' +
    '</xades:QualifyingProperties>' +
  '</ds:Object>';

/** ds:SignedInfo con las tres referencias y sus digests ya calculados. */
const construirSignedInfo = (
  { ids, digestDocumento, digestKeyInfo, digestSignedProps }: {
    ids: IdsFirma; digestDocumento: string; digestKeyInfo: string; digestSignedProps: string;
  },
): string =>
  `<ds:SignedInfo xmlns:ds="${NS.ds}">` +
    `<ds:CanonicalizationMethod Algorithm="${ALGO.c14n}"/>` +
    `<ds:SignatureMethod Algorithm="${ALGO.rsaSha256}"/>` +
    `<ds:Reference Id="${ids.ref0}" URI="">` +
      `<ds:Transforms><ds:Transform Algorithm="${ALGO.envelopedSignature}"/></ds:Transforms>` +
      `<ds:DigestMethod Algorithm="${ALGO.sha256}"/>` +
      `<ds:DigestValue>${digestDocumento}</ds:DigestValue>` +
    '</ds:Reference>' +
    `<ds:Reference URI="#${ids.keyInfo}">` +
      `<ds:DigestMethod Algorithm="${ALGO.sha256}"/>` +
      `<ds:DigestValue>${digestKeyInfo}</ds:DigestValue>` +
    '</ds:Reference>' +
    `<ds:Reference Type="http://uri.etsi.org/01903#SignedProperties" URI="#${ids.signedProps}">` +
      `<ds:DigestMethod Algorithm="${ALGO.sha256}"/>` +
      `<ds:DigestValue>${digestSignedProps}</ds:DigestValue>` +
    '</ds:Reference>' +
  '</ds:SignedInfo>';

/**
 * Firma un XML UBL 2.1 con XAdES-EPES e inyecta la firma en ext:UBLExtensions.
 *
 * @param {string} xml               XML sin firmar (con el contenedor vacío)
 * @param {object} [opciones]
 * @param {object} [opciones.certificado]  Resultado de `cargarCertificado`
 * @param {string} [opciones.rol]          xades:ClaimedRole (por defecto "supplier")
 * @param {Date}   [opciones.momento]      Instante de firma (para pruebas deterministas)
 * @returns {Promise<{ xmlFirmado: string, idFirma: string, momentoFirma: string }>}
 */
export const firmarXmlXades = async (
  xml: string,
  opciones: OpcionesFirma = {},
): Promise<ResultadoFirma> => {
  try {
    const cert = opciones.certificado ?? await cargarCertificado();
    const momentoFirma = timestampDian(opciones.momento ?? new Date());
    const rol = opciones.rol ?? 'supplier';

    const base = `xmldsig-${randomUUID()}`;
    const ids: IdsFirma = {
      firma: base,
      ref0: `${base}-ref0`,
      sigValue: `${base}-sigvalue`,
      keyInfo: `${base}-keyinfo`,
      signedProps: `${base}-signedprops`,
    };

    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    if (!doc?.documentElement) throw new SignatureError('El XML de entrada no se pudo parsear.');

    // ─── (1) Digest del documento ANTES de insertar la firma ───────────────
    // Equivale a aplicar la transformada enveloped-signature: el resultado de
    // eliminar ds:Signature del documento firmado es exactamente este árbol.
    const documentoC14n = c14n.process(doc.documentElement as never, {}) as string;
    const digestDocumento = sha256Base64(Buffer.from(documentoC14n, 'utf8'));

    // ─── Esqueleto de la firma (SignedInfo se sustituye en el paso 4) ──────
    const contenedor = localizarContenedorFirma(doc);
    const esqueleto = `<ds:Signature xmlns:ds="${NS.ds}" Id="${ids.firma}">` +
      '<ds:SignedInfo/>' +
      `<ds:SignatureValue Id="${ids.sigValue}"/>` +
      construirKeyInfo(ids.keyInfo, cert) +
      construirQualifyingProperties({
        idFirma: ids.firma, idSignedProps: ids.signedProps, cert, momentoFirma, rol,
      }) +
      '</ds:Signature>';

    const nodoFirma = importarFragmento(doc, esqueleto);
    contenedor.appendChild(nodoFirma);

    // ─── (2) Digest de ds:KeyInfo ──────────────────────────────────────────
    const rutaKeyInfo = `//*[local-name()='KeyInfo'][@Id='${ids.keyInfo}']`;
    const nodoKeyInfo = xp.nodo(rutaKeyInfo, doc);
    if (!nodoKeyInfo) throw new SignatureError('No se localizó ds:KeyInfo tras insertarlo.');
    const digestKeyInfo = sha256Base64(
      Buffer.from(canonicalizar(doc, nodoKeyInfo, rutaKeyInfo), 'utf8'),
    );

    // ─── (3) Digest de xades:SignedProperties ──────────────────────────────
    const rutaSignedProps = `//*[local-name()='SignedProperties'][@Id='${ids.signedProps}']`;
    const nodoSignedProps = xp.nodo(rutaSignedProps, doc);
    if (!nodoSignedProps) throw new SignatureError('No se localizó xades:SignedProperties.');
    const digestSignedProps = sha256Base64(
      Buffer.from(canonicalizar(doc, nodoSignedProps, rutaSignedProps), 'utf8'),
    );

    // ─── (4) SignedInfo real + firma RSA-SHA256 ────────────────────────────
    const signedInfoXml = construirSignedInfo({
      ids, digestDocumento, digestKeyInfo, digestSignedProps,
    });
    const nuevoSignedInfo = importarFragmento(doc, signedInfoXml);
    nodoFirma.replaceChild(nuevoSignedInfo, nodoFirma.firstChild!);

    const rutaSignedInfo = `//*[local-name()='Signature'][@Id='${ids.firma}']/*[local-name()='SignedInfo']`;
    const signedInfoC14n = canonicalizar(doc, nuevoSignedInfo, rutaSignedInfo);
    const firma = firmarRsaSha256(Buffer.from(signedInfoC14n, 'utf8'), cert.privateKey);

    const nodoSignatureValue = xp.nodo(
      `//*[local-name()='SignatureValue'][@Id='${ids.sigValue}']`, doc,
    );
    if (!nodoSignatureValue) throw new SignatureError('No se localizó ds:SignatureValue.');
    nodoSignatureValue.appendChild(doc.createTextNode(firma));

    const xmlFirmado = serializer.serializeToString(doc as never);
    return { xmlFirmado, idFirma: ids.firma, momentoFirma };
  } catch (error) {
    if (error instanceof SignatureError) throw error;
    throw new SignatureError('Fallo la firma XAdES-EPES del documento.', error);
  }
};

/**
 * Verificación local de la firma: recalcula los tres digests y valida
 * SignatureValue contra la clave pública del certificado incrustado.
 * Sirve como puerta de calidad antes de enviar a la DIAN.
 *
 * @param {string} xmlFirmado
 * @returns {{ valida: boolean, detalles: object }}
 */
export const verificarFirmaXades = (
  xmlFirmado: string,
): { valida: boolean; detalles: Record<string, unknown> } => {
  const doc = new DOMParser().parseFromString(xmlFirmado, 'text/xml');

  const nodoFirma = xp.nodo("//*[local-name()='Signature']", doc);
  if (!nodoFirma) return { valida: false, detalles: { error: 'No hay ds:Signature' } };

  const idFirma = nodoFirma.getAttribute('Id') ?? '';
  const rutaSignedInfo = `//*[local-name()='Signature'][@Id='${idFirma}']/*[local-name()='SignedInfo']`;
  const nodoSignedInfo = xp.nodo(rutaSignedInfo, doc);
  if (!nodoSignedInfo) return { valida: false, detalles: { error: 'No hay ds:SignedInfo' } };

  const b64Cert = xp.texto("//*[local-name()='X509Certificate']", doc).replace(/\s/g, '');
  const lineasPem = b64Cert.match(/.{1,64}/g);
  if (!lineasPem) return { valida: false, detalles: { error: 'No hay certificado en ds:KeyInfo' } };
  const x509 = new X509Certificate(
    `-----BEGIN CERTIFICATE-----\n${lineasPem.join('\n')}\n-----END CERTIFICATE-----`,
  );

  const signedInfoC14n = canonicalizar(doc, nodoSignedInfo, rutaSignedInfo);
  const signatureValue = xp.texto("//*[local-name()='SignatureValue']", doc).replace(/\s/g, '');

  const verify = createVerify('RSA-SHA256');
  verify.update(Buffer.from(signedInfoC14n, 'utf8'));
  verify.end();
  // x509.publicKey ya es un KeyObject público: no requiere createPublicKey.
  const firmaValida = verify.verify(x509.publicKey, signatureValue, 'base64');

  // Digest del documento con la transformada enveloped-signature aplicada.
  const clon = new DOMParser().parseFromString(xmlFirmado, 'text/xml');
  const firmaClon = xp.nodo("//*[local-name()='Signature']", clon);
  firmaClon?.parentNode?.removeChild(firmaClon);
  const digestCalculado = sha256Base64(
    Buffer.from(c14n.process(clon.documentElement as never, {}) as string, 'utf8'),
  );
  const digestDeclarado = xp.texto(
    "//*[local-name()='Reference'][@URI='']/*[local-name()='DigestValue']", doc,
  );

  return {
    valida: firmaValida && digestCalculado === digestDeclarado,
    detalles: {
      firmaValida,
      digestDocumentoOk: digestCalculado === digestDeclarado,
      certificadoSubject: x509.subject,
      certificadoVence: x509.validTo,
    },
  };
};
