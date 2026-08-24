/**
 * Bloques reutilizables del árbol UBL 2.1 (DIAN).
 *
 * Convención xml2js:  { _: 'texto', $: { atributo: 'valor' } }
 * El ORDEN de las claves del objeto es el orden de los elementos en el XML y
 * UBL 2.1 define secuencias estrictas: no reordene las propiedades.
 */
import { NS } from '../../config/constants.js';
import { fmt } from '../../utils/money.js';
import type {
  Parte, EmisorCompleto, LineaCalculada, ImpuestosAgrupados, Totales,
} from '../../types/dian.js';

/** Nodo xml2js: texto simple o texto con atributos. */
export type NodoXml = string | { _: string; $: Record<string, string> };
export type ArbolXml = Record<string, unknown>;

/** Agencia DIAN en los esquemas de identificación. */
export const AGENCIA_DIAN = Object.freeze({
  schemeAgencyID: '195',
  schemeAgencyName: 'CO, DIAN (Dirección de Impuestos y Aduanas Nacionales)',
});

/** Nodo con texto y atributos. */
export const nodo = (texto: string | number, atributos: Record<string, string> | null = null): NodoXml =>
  (atributos ? { _: String(texto), $: atributos } : String(texto));

/** Importe monetario UBL: siempre currencyID y 2 decimales. */
export const monto = (valor: number | string, moneda = 'COP', decimales = 2): NodoXml =>
  nodo(fmt(valor, decimales), { currencyID: moneda });

/** Elimina claves con valor null/undefined para no emitir elementos vacíos. */
export const limpiar = (objeto: unknown): any => {
  if (Array.isArray(objeto)) return objeto.map(limpiar).filter((v: unknown) => v !== undefined);
  if (objeto === null || typeof objeto !== 'object') return objeto;
  const salida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(objeto as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    const limpio = limpiar(v);
    if (limpio === undefined) continue;
    if (typeof limpio === 'object' && !Array.isArray(limpio) && Object.keys(limpio).length === 0) continue;
    salida[k] = limpio;
  }
  return salida;
};

/** Namespaces raíz comunes a Invoice / CreditNote / DebitNote. */
export const namespacesRaiz = (nsDocumento: string): Record<string, string> => ({
  xmlns: nsDocumento,
  'xmlns:cac': NS.cac,
  'xmlns:cbc': NS.cbc,
  'xmlns:ext': NS.ext,
  'xmlns:sts': NS.sts,
  'xmlns:xades': NS.xades,
  'xmlns:xades141': NS.xades141,
  'xmlns:ds': NS.ds,
  'xmlns:xsi': NS.xsi,
});

/**
 * cac:Address — dirección física.
 * @param {{direccion:string, municipio:string, municipioNombre?:string,
 *          departamento:string, departamentoNombre?:string, pais?:string}} d
 */
export const construirDireccion = (d: Parte): ArbolXml => limpiar({
  'cbc:ID': d.municipio,
  'cbc:CityName': d.municipioNombre ?? d.municipio,
  'cbc:CountrySubentity': d.departamentoNombre ?? d.departamento,
  'cbc:CountrySubentityCode': d.departamento,
  'cac:AddressLine': { 'cbc:Line': d.direccion },
  'cac:Country': {
    'cbc:IdentificationCode': d.pais ?? 'CO',
    'cbc:Name': nodo(d.paisNombre ?? 'Colombia', { languageID: 'es' }),
  },
});

/**
 * cac:Party completo (emisor o adquiriente).
 *
 * @param {object} p
 * @param {string} p.tipoIdentificacion  Catálogo 3: 31=NIT, 13=CC, 22=CE...
 * @param {string} p.numeroDocumento     Sin DV
 * @param {string} p.digitoVerificacion  Sólo para NIT (schemeID)
 * @param {string} p.razonSocial
 * @param {string} p.tipoPersona         1=Jurídica, 2=Natural
 * @param {string} p.regimenFiscal       Catálogo 5: 48=Resp. IVA, 49=No resp.
 * @param {string} p.responsabilidades   Catálogo 4, p.ej. "O-13;O-15" o "R-99-PN"
 */
export const construirParty = (p: Parte): ArbolXml => {
  const esNit = p.tipoIdentificacion === '31';
  const companyId = nodo(p.numeroDocumento, {
    ...AGENCIA_DIAN,
    ...(esNit && p.digitoVerificacion !== null && p.digitoVerificacion !== undefined
      ? { schemeID: String(p.digitoVerificacion) }
      : {}),
    schemeName: p.tipoIdentificacion,
  });

  return limpiar({
    'cac:PartyName': { 'cbc:Name': p.nombreComercial ?? p.razonSocial },
    'cac:PhysicalLocation': { 'cac:Address': construirDireccion(p) },
    'cac:PartyTaxScheme': {
      'cbc:RegistrationName': p.razonSocial,
      'cbc:CompanyID': companyId,
      'cbc:TaxLevelCode': nodo(p.responsabilidades, { listName: p.regimenFiscal }),
      'cac:RegistrationAddress': construirDireccion(p),
      'cac:TaxScheme': {
        'cbc:ID': p.regimenFiscal === '48' ? '01' : 'ZZ',
        'cbc:Name': p.regimenFiscal === '48' ? 'IVA' : 'No aplica',
      },
    },
    'cac:PartyLegalEntity': {
      'cbc:RegistrationName': p.razonSocial,
      'cbc:CompanyID': companyId,
      ...(p.matricula
        ? {
            'cac:CorporateRegistrationScheme': {
              'cbc:ID': p.prefijo ?? undefined,
              'cbc:Name': p.matricula,
            },
          }
        : {}),
    },
    ...(p.email || p.telefono
      ? {
          'cac:Contact': limpiar({
            'cbc:Name': p.contacto ?? p.razonSocial,
            'cbc:Telephone': p.telefono || null,
            'cbc:ElectronicMail': p.email || null,
          }),
        }
      : {}),
  });
};

/**
 * cac:TaxTotal a nivel documento.
 * Emite un TaxTotal por esquema (IVA=01, INC=04) con un TaxSubtotal por tarifa.
 *
 * @param {{iva: Array, inc: Array}} impuestos  Salida de `agruparImpuestos`
 */
export const construirTaxTotals = (impuestos: ImpuestosAgrupados, moneda: string): ArbolXml[] | null => {
  const bloque = (grupos: ImpuestosAgrupados['iva'], esquemaId: string, esquemaNombre: string): ArbolXml | null => {
    if (!grupos.length) return null;
    const total = grupos.reduce((acc, g) => acc + g.valor, 0);
    return {
      'cbc:TaxAmount': monto(total, moneda),
      'cac:TaxSubtotal': grupos.map((g) => limpiar({
        'cbc:TaxableAmount': monto(g.base, moneda),
        'cbc:TaxAmount': monto(g.valor, moneda),
        'cac:TaxCategory': {
          'cbc:Percent': fmt(g.porcentaje, 2),
          'cac:TaxScheme': { 'cbc:ID': esquemaId, 'cbc:Name': esquemaNombre },
        },
      })),
    };
  };

  const totales = [
    bloque(impuestos.iva, '01', 'IVA'),
    bloque(impuestos.inc, '04', 'INC'),
  ].filter((b): b is ArbolXml => b !== null);

  return totales.length ? totales : null;
};

/** cac:LegalMonetaryTotal — secuencia UBL estricta. */
export const construirLegalMonetaryTotal = (t: Totales, moneda: string): ArbolXml => limpiar({
  'cbc:LineExtensionAmount': monto(t.subtotal, moneda),
  'cbc:TaxExclusiveAmount': monto(t.totalBaseImponible, moneda),
  'cbc:TaxInclusiveAmount': monto(t.totalConImpuestos, moneda),
  'cbc:AllowanceTotalAmount': monto(t.totalDescuentos, moneda),
  'cbc:ChargeTotalAmount': monto(t.totalCargos, moneda),
  'cbc:PrepaidAmount': monto(t.totalAnticipos, moneda),
  'cbc:PayableAmount': monto(t.totalAPagar, moneda),
});

/**
 * Líneas de detalle. `etiquetaLinea` cambia según el documento:
 *   Invoice -> cac:InvoiceLine / cbc:InvoicedQuantity
 *   CreditNote -> cac:CreditNoteLine / cbc:CreditedQuantity
 *   DebitNote -> cac:DebitNoteLine / cbc:DebitedQuantity
 */
export const construirLineas = (
  lineas: LineaCalculada[], moneda: string, { etiquetaCantidad }: { etiquetaCantidad: string },
): ArbolXml[] =>
  lineas.map((l, idx) => {
    const impuestosLinea: ArbolXml[] = [];
    if (l.porcentajeIva > 0 || l.exento) {
      impuestosLinea.push({
        'cbc:TaxAmount': monto(l.valorIva, moneda),
        'cac:TaxSubtotal': {
          'cbc:TaxableAmount': monto(l.subtotal, moneda),
          'cbc:TaxAmount': monto(l.valorIva, moneda),
          'cac:TaxCategory': {
            'cbc:Percent': fmt(l.porcentajeIva, 2),
            'cac:TaxScheme': { 'cbc:ID': '01', 'cbc:Name': 'IVA' },
          },
        },
      });
    }
    if (l.porcentajeInc > 0) {
      impuestosLinea.push({
        'cbc:TaxAmount': monto(l.valorInc, moneda),
        'cac:TaxSubtotal': {
          'cbc:TaxableAmount': monto(l.subtotal, moneda),
          'cbc:TaxAmount': monto(l.valorInc, moneda),
          'cac:TaxCategory': {
            'cbc:Percent': fmt(l.porcentajeInc, 2),
            'cac:TaxScheme': { 'cbc:ID': '04', 'cbc:Name': 'INC' },
          },
        },
      });
    }

    return limpiar({
      'cbc:ID': String(idx + 1),
      [etiquetaCantidad]: nodo(fmt(l.cantidad, 6), { unitCode: l.unidadMedida }),
      'cbc:LineExtensionAmount': monto(l.subtotal, moneda),
      ...(l.descuento > 0
        ? {
            'cac:AllowanceCharge': {
              'cbc:ID': '1',
              'cbc:ChargeIndicator': 'false',
              'cbc:AllowanceChargeReason': l.razonDescuento ?? 'Descuento comercial',
              'cbc:Amount': monto(l.descuento, moneda),
              'cbc:BaseAmount': monto(l.subtotal + l.descuento, moneda),
            },
          }
        : {}),
      ...(impuestosLinea.length ? { 'cac:TaxTotal': impuestosLinea } : {}),
      'cac:Item': limpiar({
        'cbc:Description': l.descripcion,
        ...(l.codigo ? { 'cac:SellersItemIdentification': { 'cbc:ID': l.codigo } } : {}),
        ...(l.codigoProducto
          ? {
              'cac:StandardItemIdentification': {
                'cbc:ID': nodo(l.codigoProducto, { schemeID: l.tipoCodigoProducto }),
              },
            }
          : {}),
      }),
      'cac:Price': {
        'cbc:PriceAmount': monto(l.valorUnitario, moneda, 2),
        'cbc:BaseQuantity': nodo(fmt(l.cantidad, 6), { unitCode: l.unidadMedida }),
      },
    });
  });

/**
 * sts:DianExtensions — primera UBLExtension.
 * `InvoiceControl` (datos de la resolución) sólo aplica a facturas de venta;
 * las notas de ajuste no lo llevan.
 */
export interface DatosDianExtensions {
  resolucion?: {
    numero: string; prefijo: string; desde: number | string; hasta: number | string;
    fechaDesde: string; fechaHasta: string;
  } | null;
  emisor: EmisorCompleto;
  software: { id: string; securityCode: string };
  qrData: string;
}

export const construirDianExtensions = (d: DatosDianExtensions): ArbolXml => limpiar({
  'sts:DianExtensions': limpiar({
    ...(d.resolucion
      ? {
          'sts:InvoiceControl': {
            'sts:InvoiceAuthorization': d.resolucion.numero,
            'sts:AuthorizationPeriod': {
              'cbc:StartDate': d.resolucion.fechaDesde,
              'cbc:EndDate': d.resolucion.fechaHasta,
            },
            'sts:AuthorizedInvoices': {
              'sts:Prefix': d.resolucion.prefijo,
              'sts:From': String(d.resolucion.desde),
              'sts:To': String(d.resolucion.hasta),
            },
          },
        }
      : {}),
    'sts:InvoiceSource': {
      'cbc:IdentificationCode': nodo('CO', {
        listAgencyID: '6',
        listAgencyName: 'United Nations Economic Commission for Europe',
        listSchemeURI: 'urn:oasis:names:specification:ubl:codelist:gc:CountryIdentificationCode-2.1',
      }),
    },
    'sts:SoftwareProvider': {
      'sts:ProviderID': nodo(d.emisor.nit, {
        ...AGENCIA_DIAN,
        schemeID: String(d.emisor.dv),
        schemeName: '31',
      }),
      'sts:SoftwareID': nodo(d.software.id, AGENCIA_DIAN),
    },
    'sts:SoftwareSecurityCode': nodo(d.software.securityCode, AGENCIA_DIAN),
    'sts:AuthorizationProvider': {
      'sts:AuthorizationProviderID': nodo('800197268', {
        ...AGENCIA_DIAN,
        schemeID: '4',
        schemeName: '31',
      }),
    },
    'sts:QRCode': d.qrData,
  }),
});
