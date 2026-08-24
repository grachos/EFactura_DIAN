/**
 * Constructor del XML UBL 2.1 para la Factura Electrónica de Venta (tipo 01).
 * Mapea un objeto JavaScript de dominio al árbol UBL usando `xml2js`.
 */
import { Builder } from 'xml2js';
import { NS } from '../../config/constants.js';
import { XmlBuildError } from '../../core/errors.js';
import { fmt } from '../../utils/money.js';
import type { Parte, EmisorCompleto, Totales, DatosPago } from '../../types/dian.js';
import {
  namespacesRaiz, construirParty, construirTaxTotals, construirLegalMonetaryTotal,
  construirLineas, construirDianExtensions, monto, nodo, limpiar,
} from './parts.js';
import type { ArbolXml, DatosDianExtensions } from './parts.js';

export interface DatosFacturaXml extends DatosDianExtensions {
  numeroDocumento: string;
  cufe: string;
  fechaEmision: string;
  horaEmision: string;
  fechaVencimiento?: string | null;
  moneda?: string;
  ambiente: string;
  tipoOperacion?: string;
  emisor: EmisorCompleto;
  adquiriente: Parte;
  totales: Totales;
  pago?: DatosPago;
  notas?: string[];
  periodo?: { desde: string; hasta: string };
  razonDescuentoGlobal?: string;
  razonCargoGlobal?: string;
}

/**
 * Builder compartido. `renderOpts.pretty = false` es deliberado: el XML se va
 * a firmar y canonicalizar, y el whitespace indentado sólo añade riesgo de
 * discrepancias en el digest.
 */
const builder = new Builder({
  xmldec: { version: '1.0', encoding: 'UTF-8', standalone: false },
  renderOpts: { pretty: false },
  headless: false,
});

/** Serializa un objeto xml2js a string, envolviendo errores del serializador. */
export const serializar = (arbol: ArbolXml, nombreRaiz: string): string => {
  try {
    return builder.buildObject({ [nombreRaiz]: arbol });
  } catch (error) {
    throw new XmlBuildError(`No se pudo serializar el XML de ${nombreRaiz}`, error);
  }
};

/**
 * Estructura de las dos extensiones UBL exigidas por la DIAN:
 *   [0] sts:DianExtensions
 *   [1] contenedor vacío donde el firmador inyecta ds:Signature
 */
const construirUblExtensions = (datos: DatosDianExtensions): ArbolXml => ({
  'ext:UBLExtension': [
    { 'ext:ExtensionContent': construirDianExtensions(datos) },
    { 'ext:ExtensionContent': {} },
  ],
});

/**
 * Construye el XML de la factura (sin firmar).
 *
 * @param {object} d
 * @param {string} d.numeroDocumento
 * @param {string} d.cufe
 * @param {string} d.fechaEmision  "YYYY-MM-DD"
 * @param {string} d.horaEmision   "HH:MM:SS-05:00"
 * @param {string} [d.fechaVencimiento]
 * @param {string} d.moneda
 * @param {string} d.ambiente      "1" | "2"
 * @param {object} d.emisor
 * @param {object} d.adquiriente
 * @param {object} d.totales       Salida de `calcularTotales`
 * @param {object} d.resolucion
 * @param {object} d.software      { id, securityCode }
 * @param {string} d.qrData
 * @param {object} [d.pago]        { formaPago: '1'|'2', medioPago: '10'|'31'|..., fechaVencimiento }
 * @param {string[]} [d.notas]
 * @returns {string} XML UBL 2.1 listo para firmar
 */
export const construirFacturaXml = (d: DatosFacturaXml): string => {
  const moneda = d.moneda ?? 'COP';
  const t = d.totales;

  const arbol = limpiar({
    $: namespacesRaiz(NS.invoice),

    'ext:UBLExtensions': construirUblExtensions(d),

    'cbc:UBLVersionID': 'UBL 2.1',
    // Catálogo 11 (tipo de operación): 10 = Estándar
    'cbc:CustomizationID': d.tipoOperacion ?? '10',
    'cbc:ProfileID': 'DIAN 2.1: Factura Electrónica de Venta',
    'cbc:ProfileExecutionID': d.ambiente,
    'cbc:ID': d.numeroDocumento,
    'cbc:UUID': nodo(d.cufe, { schemeID: d.ambiente, schemeName: 'CUFE-SHA384' }),
    'cbc:IssueDate': d.fechaEmision,
    'cbc:IssueTime': d.horaEmision,
    'cbc:DueDate': d.fechaVencimiento ?? null,
    'cbc:InvoiceTypeCode': '01',
    'cbc:Note': d.notas?.length ? d.notas : null,
    'cbc:DocumentCurrencyCode': nodo(moneda, {
      listAgencyID: '6',
      listAgencyName: 'United Nations Economic Commission for Europe',
      listID: 'ISO 4217 Alpha',
    }),
    'cbc:LineCountNumeric': String(t.lineas.length),

    ...(d.periodo
      ? {
          'cac:InvoicePeriod': {
            'cbc:StartDate': d.periodo.desde,
            'cbc:EndDate': d.periodo.hasta,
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

    'cac:PaymentMeans': {
      // Catálogo 9: 1 = Contado, 2 = Crédito
      'cbc:ID': d.pago?.formaPago ?? '1',
      // Catálogo 10 (UNCL4461): 10 = Efectivo, 31 = Transferencia, 47 = Débito...
      'cbc:PaymentMeansCode': d.pago?.medioPago ?? '10',
      'cbc:PaymentDueDate': d.pago?.formaPago === '2'
        ? (d.fechaVencimiento ?? null)
        : null,
      'cbc:PaymentID': d.pago?.referencia ?? null,
    },

    ...(t.totalDescuentos > 0 || t.totalCargos > 0
      ? {
          'cac:AllowanceCharge': [
            ...(t.totalDescuentos > 0
              ? [{
                  'cbc:ID': '1',
                  'cbc:ChargeIndicator': 'false',
                  'cbc:AllowanceChargeReason': d.razonDescuentoGlobal ?? 'Descuento general',
                  'cbc:Amount': monto(t.totalDescuentos, moneda),
                  'cbc:BaseAmount': monto(t.subtotal, moneda),
                }]
              : []),
            ...(t.totalCargos > 0
              ? [{
                  'cbc:ID': '2',
                  'cbc:ChargeIndicator': 'true',
                  'cbc:AllowanceChargeReason': d.razonCargoGlobal ?? 'Cargo general',
                  'cbc:Amount': monto(t.totalCargos, moneda),
                  'cbc:BaseAmount': monto(t.subtotal, moneda),
                }]
              : []),
          ],
        }
      : {}),

    'cac:TaxTotal': construirTaxTotals(t.impuestos, moneda),
    'cac:LegalMonetaryTotal': construirLegalMonetaryTotal(t, moneda),
    'cac:InvoiceLine': construirLineas(t.lineas, moneda, {
      etiquetaCantidad: 'cbc:InvoicedQuantity',
    }),
  });

  // `limpiar` elimina objetos vacíos; el contenedor de la firma debe sobrevivir.
  arbol['ext:UBLExtensions'] = construirUblExtensions(d);

  return serializar(arbol, 'Invoice');
};

export { fmt };
