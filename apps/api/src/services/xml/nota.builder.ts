/**
 * Constructor del XML UBL 2.1 para las Notas de Ajuste:
 *   - Nota Crédito (tipo 91) -> raíz <CreditNote>, cac:CreditNoteLine
 *   - Nota Débito  (tipo 92) -> raíz <DebitNote>,  cac:DebitNoteLine
 *
 * Ambas llevan CUDE (no CUFE), no llevan sts:InvoiceControl y deben referenciar
 * el documento afectado en cac:BillingReference/cac:InvoiceDocumentReference.
 */
import { NS, TIPO_DOC } from '../../config/constants.js';
import { ValidationError } from '../../core/errors.js';
import {
  namespacesRaiz, construirParty, construirTaxTotals, construirLegalMonetaryTotal,
  construirLineas, construirDianExtensions, nodo, limpiar,
} from './parts.js';
import { serializar } from './invoice.builder.js';
import type { ArbolXml, DatosDianExtensions } from './parts.js';
import type {
  Parte, EmisorCompleto, Totales, ReferenciaDocumento, TipoDocumento,
} from '../../types/dian.js';

export interface DatosNotaXml extends DatosDianExtensions {
  tipoDocumento: TipoDocumento;
  numeroDocumento: string;
  cude: string;
  fechaEmision: string;
  horaEmision: string;
  moneda?: string;
  ambiente: string;
  emisor: EmisorCompleto;
  adquiriente: Parte;
  totales: Totales;
  referencia?: ReferenciaDocumento | null;
  codigoCorreccion: string;
  razonNota: string;
}

interface PerfilNota {
  raiz: string; ns: string; profileId: string; lineaTag: string; cantidadTag: string;
  tipoCodeTag: string | null; totalTag: string;
  customizationConRef: string; customizationSinRef: string;
}

const PERFIL: Record<string, PerfilNota> = {
  [TIPO_DOC.NOTA_CREDITO]: {
    raiz: 'CreditNote',
    ns: NS.creditNote,
    profileId: 'DIAN 2.1: Nota Crédito de Factura Electrónica de Venta',
    lineaTag: 'cac:CreditNoteLine',
    cantidadTag: 'cbc:CreditedQuantity',
    // UBL 2.1 sitúa CreditNoteTypeCode entre TaxPointDate y Note.
    tipoCodeTag: 'cbc:CreditNoteTypeCode',
    totalTag: 'cac:LegalMonetaryTotal',
    // Catálogo 11: 20 = con referencia a factura, 22 = sin referencia
    customizationConRef: '20',
    customizationSinRef: '22',
  },
  [TIPO_DOC.NOTA_DEBITO]: {
    raiz: 'DebitNote',
    ns: NS.debitNote,
    profileId: 'DIAN 2.1: Nota Débito de Factura Electrónica de Venta',
    lineaTag: 'cac:DebitNoteLine',
    cantidadTag: 'cbc:DebitedQuantity',
    /**
     * UBL 2.1 NO define `cbc:DebitNoteTypeCode`: la nota débito carece de
     * elemento de tipo (a diferencia de la nota crédito). Emitirlo produce
     * "Element DebitNoteTypeCode: This element is not expected" en el XSD y,
     * en la DIAN, el rechazo ZB01 por fallo de esquema.
     */
    tipoCodeTag: null,
    /** DebitNote usa RequestedMonetaryTotal, no LegalMonetaryTotal. */
    totalTag: 'cac:RequestedMonetaryTotal',
    customizationConRef: '30',
    customizationSinRef: '33',
  },
};

const construirUblExtensions = (datos: DatosDianExtensions): ArbolXml => ({
  'ext:UBLExtension': [
    { 'ext:ExtensionContent': construirDianExtensions({ ...datos, resolucion: null }) },
    { 'ext:ExtensionContent': {} },
  ],
});

/**
 * Construye el XML de una nota de ajuste (sin firmar).
 *
 * @param {object} d
 * @param {'91'|'92'} d.tipoDocumento
 * @param {string} d.numeroDocumento
 * @param {string} d.cude
 * @param {object} d.referencia  { numeroDocumento, cufe, fechaEmision } del documento afectado
 * @param {string} d.codigoCorreccion  Catálogo 2 (nota crédito) o 3 (nota débito)
 * @param {string} d.razonNota
 * @returns {string}
 */
export const construirNotaXml = (d: DatosNotaXml): string => {
  const perfil = PERFIL[d.tipoDocumento];
  if (!perfil) {
    throw new ValidationError(`Tipo de documento no soportado como nota de ajuste: ${d.tipoDocumento}`);
  }

  const conReferencia = Boolean(d.referencia?.cufe);
  const moneda = d.moneda ?? 'COP';
  const t = d.totales;

  const arbol = limpiar({
    $: namespacesRaiz(perfil.ns),

    'ext:UBLExtensions': construirUblExtensions(d),

    'cbc:UBLVersionID': 'UBL 2.1',
    'cbc:CustomizationID': conReferencia ? perfil.customizationConRef : perfil.customizationSinRef,
    'cbc:ProfileID': perfil.profileId,
    'cbc:ProfileExecutionID': d.ambiente,
    'cbc:ID': d.numeroDocumento,
    'cbc:UUID': nodo(d.cude, { schemeID: d.ambiente, schemeName: 'CUDE-SHA384' }),
    'cbc:IssueDate': d.fechaEmision,
    'cbc:IssueTime': d.horaEmision,
    // Sólo CreditNote tiene elemento de tipo; DebitNote no lo define en UBL 2.1.
    ...(perfil.tipoCodeTag ? { [perfil.tipoCodeTag]: d.tipoDocumento } : {}),
    'cbc:Note': d.razonNota ?? null,
    'cbc:DocumentCurrencyCode': nodo(moneda, {
      listAgencyID: '6',
      listAgencyName: 'United Nations Economic Commission for Europe',
      listID: 'ISO 4217 Alpha',
    }),
    'cbc:LineCountNumeric': String(t.lineas.length),

    // Motivo del ajuste (Catálogo 2 para NC, Catálogo 3 para ND)
    'cac:DiscrepancyResponse': {
      'cbc:ReferenceID': d.referencia?.numeroDocumento ?? d.numeroDocumento,
      'cbc:ResponseCode': d.codigoCorreccion,
      'cbc:Description': d.razonNota,
    },

    ...(conReferencia
      ? {
          'cac:BillingReference': {
            'cac:InvoiceDocumentReference': {
              'cbc:ID': d.referencia!.numeroDocumento,
              'cbc:UUID': nodo(d.referencia!.cufe, { schemeName: 'CUFE-SHA384' }),
              'cbc:IssueDate': d.referencia!.fechaEmision,
            },
          },
        }
      : {}),

    'cac:AccountingSupplierParty': {
      'cbc:AdditionalAccountID': d.emisor.tipoPersona,
      'cac:Party': construirParty(d.emisor),
    },
    'cac:AccountingCustomerParty': {
      'cbc:AdditionalAccountID': d.adquiriente.tipoPersona,
      'cac:Party': construirParty(d.adquiriente),
    },

    'cac:TaxTotal': construirTaxTotals(t.impuestos, moneda),
    // CreditNote -> cac:LegalMonetaryTotal ; DebitNote -> cac:RequestedMonetaryTotal
    [perfil.totalTag]: construirLegalMonetaryTotal(t, moneda),
    [perfil.lineaTag]: construirLineas(t.lineas, moneda, {
      etiquetaCantidad: perfil.cantidadTag,
    }),
  });

  arbol['ext:UBLExtensions'] = construirUblExtensions(d);

  return serializar(arbol, perfil.raiz);
};

export const perfilDeNota = (tipoDocumento: string): PerfilNota | null => PERFIL[tipoDocumento] ?? null;
