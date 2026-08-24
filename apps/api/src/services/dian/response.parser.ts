/**
 * Parseo de las respuestas SOAP de la DIAN.
 *
 * `SendBillSyncResult` (validación previa síncrona) tiene esta forma:
 *
 *   <SendBillSyncResponse>
 *     <SendBillSyncResult>
 *       <ErrorMessage><string>...</string><string>...</string></ErrorMessage>
 *       <IsValid>true|false</IsValid>
 *       <StatusCode>00</StatusCode>
 *       <StatusDescription>Procesado Correctamente.</StatusDescription>
 *       <StatusMessage>La Factura electrónica ... ha sido autorizada.</StatusMessage>
 *       <XmlBase64Bytes>...ApplicationResponse en Base64...</XmlBase64Bytes>
 *       <XmlDocumentKey>CUFE</XmlDocumentKey>
 *       <XmlFileName>...</XmlFileName>
 *     </SendBillSyncResult>
 *   </SendBillSyncResponse>
 */
import { DOMParser } from '@xmldom/xmldom';
import type { Document, Element, Node } from '@xmldom/xmldom';
import * as xp from '../../core/xpath.js';
import { DIAN_STATUS_APROBADOS, ESTADO } from '../../config/constants.js';
import { DianTransportError } from '../../core/errors.js';
import { descomprimirBase64 } from './zip.service.js';
import type { RespuestaDian } from '../../types/dian.js';

const MAYUS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MINUS = 'abcdefghijklmnopqrstuvwxyz';

/**
 * Busca un elemento por nombre local SIN distinguir mayúsculas.
 *
 * El Anexo Técnico 1.9 (§7.10.3) documenta la respuesta con `xmlDocumentKey` y
 * `xmlFileName` en minúscula inicial, mientras que el WSDL y buena parte de la
 * documentación usan `XmlDocumentKey` / `XmlFileName`. XPath 1.0 es sensible a
 * mayúsculas, así que se normaliza con translate() para aceptar ambas formas.
 */
const texto = (doc: Document, nombreLocal: string, contexto: Node | null = null): string | null => {
  const objetivo = nombreLocal.toLowerCase();
  const encontrado = xp.nodo(
    `.//*[translate(local-name(),'${MAYUS}','${MINUS}')='${objetivo}']`,
    contexto ?? doc,
  );
  const valor = encontrado?.textContent?.trim();
  return valor ? valor : null;
};

const textos = (doc: Document, rutaLocal: string, contexto: Node | null = null): string[] =>
  xp.textos(rutaLocal, contexto ?? doc);

/** Detecta y describe un soap:Fault. */
const detectarFault = (doc: Document): { codigo: string; razon: string } | null => {
  const fault = xp.nodo("//*[local-name()='Fault']", doc);
  if (!fault) return null;
  const codigo =
    texto(doc, 'Value', fault) ?? texto(doc, 'faultcode', fault) ?? 'SOAP_FAULT';
  const razon =
    texto(doc, 'Text', fault) ?? texto(doc, 'faultstring', fault) ?? 'Error SOAP sin detalle';
  return { codigo, razon };
};

/**
 * Parsea la respuesta de SendBillSync / SendBillAsync / GetStatus.
 *
 * @param {string} soapXml
 * @returns {{
 *   esValida: boolean, aprobado: boolean, estado: string,
 *   codigo: string|null, descripcion: string|null, mensaje: string|null,
 *   errores: string[], cufe: string|null, nombreArchivo: string|null,
 *   applicationResponse: string|null, applicationResponseBase64: string|null,
 *   trackId: string|null
 * }}
 */
export const parsearRespuestaDian = (soapXml: string): RespuestaDian => {
  if (!soapXml || typeof soapXml !== 'string') {
    throw new DianTransportError('La DIAN devolvió una respuesta vacía.');
  }

  const doc = new DOMParser().parseFromString(soapXml, 'text/xml');

  const fault = detectarFault(doc);
  if (fault) {
    throw new DianTransportError(
      `La DIAN devolvió un SOAP Fault [${fault.codigo}]: ${fault.razon}`,
      { recuperable: false },
    );
  }

  // El nodo *Result cubre SendBillSyncResult, GetStatusResult, etc.
  const resultado = xp.nodo(
    "//*[substring(local-name(), string-length(local-name()) - 5) = 'Result']", doc,
  );

  if (!resultado) {
    throw new DianTransportError(
      'La respuesta SOAP no contiene un nodo *Result reconocible.',
      { recuperable: false },
    );
  }

  const codigo = texto(doc, 'StatusCode', resultado);
  const isValidRaw = texto(doc, 'IsValid', resultado);
  const esValida = String(isValidRaw).toLowerCase() === 'true';

  const errores = textos(
    doc, ".//*[local-name()='ErrorMessage']/*[local-name()='string']", resultado,
  );

  // El ApplicationResponse llega en Base64: puede ser XML plano o un ZIP.
  const base64 = texto(doc, 'XmlBase64Bytes', resultado);
  let applicationResponse: string | null = null;
  if (base64) {
    try {
      const crudo = Buffer.from(base64, 'base64');
      // Firma de archivo ZIP: 0x50 0x4B ("PK")
      applicationResponse = (crudo[0] === 0x50 && crudo[1] === 0x4b)
        ? (String(descomprimirBase64(base64)[0]?.contenido ?? '') || null)
        : crudo.toString('utf8');
    } catch {
      applicationResponse = null;
    }
  }

  // La DIAN considera aprobado tanto IsValid=true como los códigos de
  // "documento ya existe": reenviar un documento válido no es un rechazo.
  const aprobado = esValida || DIAN_STATUS_APROBADOS.has(codigo ?? '');

  return {
    esValida,
    aprobado,
    estado: aprobado ? ESTADO.APROBADO : ESTADO.RECHAZADO,
    codigo,
    descripcion: texto(doc, 'StatusDescription', resultado),
    mensaje: texto(doc, 'StatusMessage', resultado),
    errores,
    cufe: texto(doc, 'XmlDocumentKey', resultado),
    nombreArchivo: texto(doc, 'XmlFileName', resultado),
    applicationResponseBase64: base64,
    applicationResponse,
    trackId: texto(doc, 'ZipKey', resultado) ?? texto(doc, 'TrackId', resultado),
  };
};

/**
 * Consolida la respuesta en el mensaje que se persiste en
 * `facturas_electronicas.mensaje_respuesta`.
 */
export const resumirRespuesta = (r: Pick<RespuestaDian, 'descripcion' | 'mensaje' | 'errores'>): string => {
  const partes = [r.descripcion, r.mensaje].filter(Boolean);
  if (r.errores.length) partes.push(`Errores: ${r.errores.join(' | ')}`);
  return partes.join(' — ') || 'Sin detalle de la DIAN.';
};

/**
 * Extrae los datos clave de un ApplicationResponse UBL (el XML legal que
 * acompaña a la factura aprobada).
 */
export const parsearApplicationResponse = (xml: string | null) => {
  if (!xml) return null;
  try {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    return {
      id: texto(doc, 'ID'),
      uuid: texto(doc, 'UUID'),
      fechaEmision: texto(doc, 'IssueDate'),
      horaEmision: texto(doc, 'IssueTime'),
      codigoRespuesta: texto(doc, 'ResponseCode'),
      descripcion: texto(doc, 'Description'),
    };
  } catch {
    return null;
  }
};
