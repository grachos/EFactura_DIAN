/**
 * Constantes, catálogos y endpoints del ecosistema DIAN.
 *
 * IMPORTANTE: los catálogos aquí son un subconjunto operativo. Los valores
 * completos y su versión vigente están en el Anexo Técnico de Factura
 * Electrónica de Venta publicado por la DIAN (Resolución 000165 de 2023 y sus
 * anexos). Verifique la versión antes de salir a producción.
 */

// ─── Endpoints del Web Service de Validación Previa ─────────────────────────
export const DIAN_ENDPOINTS = Object.freeze({
  // Ambiente 2 — Habilitación / pruebas
  '2': 'https://vpfe-hab.dian.gov.co/WcfDianCustomerServices.svc',
  // Ambiente 1 — Producción
  '1': 'https://vpfe.dian.gov.co/WcfDianCustomerServices.svc',
});

export const DIAN_WSDL = Object.freeze({
  '2': 'https://vpfe-hab.dian.gov.co/WcfDianCustomerServices.svc?wsdl',
  '1': 'https://vpfe.dian.gov.co/WcfDianCustomerServices.svc?wsdl',
});

/** Base del catálogo público para el código QR (Anexo Técnico 1.8+). */
export const DIAN_QR_BASE = Object.freeze({
  '2': 'https://catalogo-vpfe-hab.dian.gov.co/document/searchqr?documentkey=',
  '1': 'https://catalogo-vpfe.dian.gov.co/document/searchqr?documentkey=',
});

// ─── SOAPAction por operación del contrato IWcfDianCustomerServices ─────────
export const SOAP_ACTIONS = Object.freeze({
  SendBillSync: 'http://wcf.dian.colombia/IWcfDianCustomerServices/SendBillSync',
  SendBillAsync: 'http://wcf.dian.colombia/IWcfDianCustomerServices/SendBillAsync',
  SendTestSetAsync: 'http://wcf.dian.colombia/IWcfDianCustomerServices/SendTestSetAsync',
  GetStatus: 'http://wcf.dian.colombia/IWcfDianCustomerServices/GetStatus',
  GetStatusZip: 'http://wcf.dian.colombia/IWcfDianCustomerServices/GetStatusZip',
  SendNominaSync: 'http://wcf.dian.colombia/IWcfDianCustomerServices/SendNominaSync',
});

// ─── Namespaces XML ─────────────────────────────────────────────────────────
export const NS = Object.freeze({
  invoice: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  creditNote: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
  debitNote: 'urn:oasis:names:specification:ubl:schema:xsd:DebitNote-2',
  appResponse: 'urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  ext: 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
  sts: 'dian:gov:co:facturaelectronica:Structures-2-1',
  xades: 'http://uri.etsi.org/01903/v1.3.2#',
  xades141: 'http://uri.etsi.org/01903/v1.4.1#',
  ds: 'http://www.w3.org/2000/09/xmldsig#',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
  soap: 'http://www.w3.org/2003/05/soap-envelope',
  wsse: 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd',
  wsu: 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd',
  wcf: 'http://wcf.dian.colombia',
});

// ─── Algoritmos de firma XAdES-EPES exigidos por la DIAN ────────────────────
export const ALGO = Object.freeze({
  c14n: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
  c14nExc: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  envelopedSignature: 'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
  sha256: 'http://www.w3.org/2001/04/xmlenc#sha256',
  rsaSha256: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  /**
   * Política de firma DIAN v2 (XAdES-EPES SignaturePolicyIdentifier).
   * Anexo Técnico 1.9, §10.10 "Identificador de la Política".
   */
  policyId: 'https://facturaelectronica.dian.gov.co/politicadefirma/v2/politicadefirmav2.pdf',
  policyDescription:
    'Política de firma para facturas electrónicas de la República de Colombia.',
  /**
   * Digest SHA-256 (Base64) del PDF de la política de firma v2.
   *
   * El Anexo Técnico NO publica este valor: hay que calcularlo sobre el PDF
   * real. El valor de abajo se obtuvo descargando el documento oficial
   * (1.272.898 bytes, %PDF-1.5, íntegro) y aplicando:
   *
   *   node scripts/verificar-politica-firma.js
   *
   * ⚠️ Circula ampliamente en foros e implementaciones el valor
   *    "dMoMvtcG5aIzgYo0tIsSQeVJBDnUnfSOfBpxXvqW2JI=", que NO corresponde al
   *    PDF vigente (coincide en el prefijo pero difiere en la cola). Si la
   *    DIAN publica una nueva versión de la política, vuelva a ejecutar el
   *    script en lugar de copiar un valor de terceros.
   */
  policyHash: 'dMoMvtcG5aIzgYo0tIsSQeVJBDnUnfSOfBpxXrmor0Y=',
});

// ─── Catálogo 1: tipos de documento electrónico ─────────────────────────────
export const TIPO_DOC = Object.freeze({
  FACTURA_VENTA: '01',
  FACTURA_EXPORTACION: '02',
  FACTURA_CONTINGENCIA: '03',
  NOTA_CREDITO: '91',
  NOTA_DEBITO: '92',
});

/**
 * Documentos que llevan CUDE en lugar de CUFE: el penúltimo campo del hash es
 * el Software-PIN y no la clave técnica del rango de numeración.
 *
 * Anexo Técnico 1.9 §11.4: aplica a notas crédito (91), notas débito (92) y
 * a la factura de contingencia / transmisión (InvoiceTypeCode = 03). La
 * factura de venta (01) y la de exportación (02) usan CUFE con clave técnica.
 */
export const USA_CUDE: ReadonlySet<string> = new Set<string>([
  TIPO_DOC.NOTA_CREDITO,
  TIPO_DOC.NOTA_DEBITO,
  TIPO_DOC.FACTURA_CONTINGENCIA,
]);

// ─── Catálogo de impuestos (Anexo Técnico, tabla 13.2.6.1) ──────────────────
export const IMPUESTO = Object.freeze({
  IVA: '01',
  IC: '02',        // Impuesto al consumo
  ICA: '03',
  INC: '04',       // Impuesto nacional al consumo (bolsas/otros)
  NO_APLICA: 'ZZ',
});

/**
 * Orden estricto de impuestos dentro de la cadena del CUFE.
 * El Anexo Técnico define tres pares (CodImp, ValImp): 01=IVA, 04=INC, 03=ICA.
 * Si un impuesto no aplica se envía el código con valor "0.00".
 */
export const CUFE_IMPUESTOS = Object.freeze([
  IMPUESTO.IVA,
  IMPUESTO.INC,
  IMPUESTO.ICA,
]);

// ─── Catálogo 2: códigos de corrección de notas ─────────────────────────────
export const CORRECCION_NOTA_CREDITO = Object.freeze({
  DEVOLUCION_PARCIAL: '1',
  ANULACION: '2',
  REBAJA: '3',
  DESCUENTO: '4',
  RESCISION: '5',
  OTROS: '6',
});

export const CORRECCION_NOTA_DEBITO = Object.freeze({
  INTERESES: '1',
  GASTOS_POR_COBRAR: '2',
  CAMBIO_VALOR: '3',
  OTROS: '4',
});

// ─── Estados internos ───────────────────────────────────────────────────────
export const ESTADO = Object.freeze({
  PENDIENTE: 'PENDIENTE',
  ENVIADO: 'ENVIADO',
  APROBADO: 'APROBADO',
  RECHAZADO: 'RECHAZADO',
  CONTINGENCIA: 'CONTINGENCIA',
  ERROR: 'ERROR',
});

/**
 * Códigos de estado devueltos por la DIAN en SendBillSyncResult.
 * 00 = Procesado correctamente. 99 = Validación contiene errores.
 * 66 = documento ya existe (previamente validado) — se trata como aprobado.
 */
export const DIAN_STATUS = Object.freeze({
  PROCESADO_OK: '00',
  PROCESADO_CON_NOTIFICACION: '02',
  VALIDACION_CON_ERRORES: '99',
  DOCUMENTO_YA_EXISTE: '66',
});

export const DIAN_STATUS_APROBADOS: ReadonlySet<string> = new Set<string>([
  DIAN_STATUS.PROCESADO_OK,
  DIAN_STATUS.PROCESADO_CON_NOTIFICACION,
  DIAN_STATUS.DOCUMENTO_YA_EXISTE,
]);

/** Zona horaria legal de Colombia. */
export const TZ_COLOMBIA = '-05:00';
export const TZ_IANA = 'America/Bogota';
