/**
 * AttachedDocument (UBL 2.1) — contenedor legal que se entrega al adquiriente.
 *
 * La normativa exige entregar al adquiriente el XML de la factura junto con la
 * constancia de validación de la DIAN. El AttachedDocument empaqueta ambos:
 *   - `cac:Attachment`                     -> la factura firmada (CDATA)
 *   - `cac:ParentDocumentLineReference`    -> el ApplicationResponse (CDATA)
 *
 * Se genera como plantilla de texto y no con xml2js porque el contenido va en
 * secciones CDATA, que los serializadores de objetos no producen de forma
 * fiable.
 */
import { NS } from '../../config/constants.js';
import { ValidationError } from '../../core/errors.js';
import type { FacturaRow, Parte } from '../../types/dian.js';

export interface DatosAttachedDocument {
  documento: Pick<FacturaRow,
    'tipo_documento' | 'numero_documento' | 'cufe' | 'tipo_codigo_unico' |
    'fecha_emision' | 'hora_emision'> & { codigo_respuesta?: string | null };
  xmlFactura: string | null;
  applicationResponse: string | null;
  emisor: Parte;
  adquiriente: Parte;
  ambiente: string;
}

const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Envuelve contenido en CDATA neutralizando la secuencia de cierre `]]>`,
 * que rompería el documento contenedor.
 */
const cdata = (contenido: string): string =>
  `<![CDATA[${String(contenido).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

/** Bloque de parte (remitente / destinatario) del contenedor. */
const parte = (p: Parte): string => `
    <cac:PartyTaxScheme>
      <cbc:RegistrationName>${esc(p.razonSocial)}</cbc:RegistrationName>
      <cbc:CompanyID schemeAgencyID="195" schemeAgencyName="CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)"${
        p.digitoVerificacion ? ` schemeID="${esc(p.digitoVerificacion)}"` : ''
      } schemeName="${esc(p.tipoIdentificacion)}">${esc(p.numeroDocumento)}</cbc:CompanyID>
      <cbc:TaxLevelCode listName="${esc(p.regimenFiscal)}">${esc(p.responsabilidades)}</cbc:TaxLevelCode>
      <cac:TaxScheme>
        <cbc:ID>${p.regimenFiscal === '48' ? '01' : 'ZZ'}</cbc:ID>
        <cbc:Name>${p.regimenFiscal === '48' ? 'IVA' : 'No aplica'}</cbc:Name>
      </cac:TaxScheme>
    </cac:PartyTaxScheme>`;

/**
 * Construye el AttachedDocument.
 *
 * @param {object} d
 * @param {object} d.documento            Fila de `facturas_electronicas`
 * @param {string} d.xmlFactura           XML UBL firmado (XAdES-EPES)
 * @param {string} d.applicationResponse  XML devuelto por la DIAN
 * @param {object} d.emisor
 * @param {object} d.adquiriente
 * @param {string} d.ambiente
 * @returns {string}
 */
export const construirAttachedDocument = (d: DatosAttachedDocument): string => {
  const { documento: doc } = d;

  if (!d.xmlFactura) throw new ValidationError('Falta el XML firmado de la factura.');
  if (!d.applicationResponse) {
    throw new ValidationError(
      'Falta el ApplicationResponse de la DIAN: el AttachedDocument sólo se ' +
      'construye para documentos ya validados.',
    );
  }

  const etiquetaCufe = doc.tipo_codigo_unico === 'CUDE' ? 'CUDE-SHA384' : 'CUFE-SHA384';

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2"
  xmlns:cac="${NS.cac}" xmlns:cbc="${NS.cbc}" xmlns:ext="${NS.ext}" xmlns:xsi="${NS.xsi}">
  <cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>${esc(doc.tipo_documento)}</cbc:CustomizationID>
  <cbc:ProfileID>DIAN 2.1</cbc:ProfileID>
  <cbc:ProfileExecutionID>${esc(d.ambiente)}</cbc:ProfileExecutionID>
  <cbc:ID>${esc(doc.numero_documento)}</cbc:ID>
  <cbc:IssueDate>${esc(doc.fecha_emision)}</cbc:IssueDate>
  <cbc:IssueTime>${esc(doc.hora_emision)}</cbc:IssueTime>
  <cbc:DocumentType>Contenedor de Factura Electrónica</cbc:DocumentType>
  <cbc:ParentDocumentID>${esc(doc.numero_documento)}</cbc:ParentDocumentID>

  <cac:SenderParty>${parte(d.emisor)}
  </cac:SenderParty>
  <cac:ReceiverParty>${parte(d.adquiriente)}
  </cac:ReceiverParty>

  <cac:Attachment>
    <cac:ExternalReference>
      <cbc:MimeCode>text/xml</cbc:MimeCode>
      <cbc:EncodingCode>UTF-8</cbc:EncodingCode>
      <cbc:Description>${cdata(d.xmlFactura)}</cbc:Description>
    </cac:ExternalReference>
  </cac:Attachment>

  <cac:ParentDocumentLineReference>
    <cbc:LineID>1</cbc:LineID>
    <cac:DocumentReference>
      <cbc:ID>${esc(doc.numero_documento)}</cbc:ID>
      <cbc:UUID schemeName="${etiquetaCufe}">${esc(doc.cufe)}</cbc:UUID>
      <cbc:IssueDate>${esc(doc.fecha_emision)}</cbc:IssueDate>
      <cbc:DocumentType>ApplicationResponse</cbc:DocumentType>
      <cac:Attachment>
        <cac:ExternalReference>
          <cbc:MimeCode>text/xml</cbc:MimeCode>
          <cbc:EncodingCode>UTF-8</cbc:EncodingCode>
          <cbc:Description>${cdata(d.applicationResponse)}</cbc:Description>
        </cac:ExternalReference>
      </cac:Attachment>
      <cac:ResultOfVerification>
        <cbc:ValidatorID>Unidad Especial Dirección de Impuestos y Aduanas Nacionales</cbc:ValidatorID>
        <cbc:ValidationResultCode>${esc(doc.codigo_respuesta ?? '02')}</cbc:ValidationResultCode>
        <cbc:ValidationDate>${esc(doc.fecha_emision)}</cbc:ValidationDate>
        <cbc:ValidationTime>${esc(doc.hora_emision)}</cbc:ValidationTime>
      </cac:ResultOfVerification>
    </cac:DocumentReference>
  </cac:ParentDocumentLineReference>
</AttachedDocument>`;
};
