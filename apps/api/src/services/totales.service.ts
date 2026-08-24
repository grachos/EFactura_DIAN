/**
 * Cálculo de líneas y totales conforme a LegalMonetaryTotal (UBL 2.1 / DIAN).
 *
 * Reglas que la DIAN valida aritméticamente:
 *   LineExtensionAmount  = Σ (líneas) precio*cantidad − descuento de línea
 *   TaxExclusiveAmount   = base gravable total
 *   TaxInclusiveAmount   = LineExtensionAmount + Σ impuestos
 *   PayableAmount        = TaxInclusiveAmount + cargos − descuentos globales − anticipos
 * Cualquier descuadre de un centavo produce rechazo (regla FAU/FAS).
 */
import { redondear, sumar } from '../utils/money.js';
import { ValidationError } from '../core/errors.js';
import type {
  ItemEntrada, LineaCalculada, ImpuestosAgrupados, GrupoImpuesto, Totales,
} from '../types/dian.js';

/**
 * Normaliza y calcula una línea de detalle.
 * @param {object} item
 * @param {number} indice  Posición 0-based, sólo para mensajes de error.
 */
export const calcularLinea = (item: ItemEntrada, indice: number): LineaCalculada => {
  const etiqueta = `ítem #${indice + 1}`;

  const cantidad = Number(item.cantidad ?? 0);
  const valorUnitario = Number(item.valorUnitario ?? 0);
  if (!(cantidad > 0)) throw new ValidationError(`La cantidad del ${etiqueta} debe ser mayor a cero.`);
  if (valorUnitario < 0) throw new ValidationError(`El valor unitario del ${etiqueta} no puede ser negativo.`);
  if (!item.descripcion) throw new ValidationError(`El ${etiqueta} requiere descripción.`);

  const bruto = redondear(cantidad * valorUnitario, 2);
  const descuento = redondear(item.descuento ?? 0, 2);
  if (descuento > bruto) {
    throw new ValidationError(`El descuento del ${etiqueta} supera el valor bruto de la línea.`);
  }

  const subtotal = redondear(bruto - descuento, 2);
  const porcentajeIva = redondear(item.porcentajeIva ?? 0, 2);
  const porcentajeInc = redondear(item.porcentajeInc ?? 0, 2);
  const valorIva = redondear(subtotal * (porcentajeIva / 100), 2);
  const valorInc = redondear(subtotal * (porcentajeInc / 100), 2);

  return {
    codigo: item.codigo ?? null,
    descripcion: String(item.descripcion).trim(),
    cantidad: redondear(cantidad, 6),
    unidadMedida: item.unidadMedida ?? '94',
    valorUnitario: redondear(valorUnitario, 6),
    descuento,
    subtotal,
    porcentajeIva,
    valorIva,
    porcentajeInc,
    valorInc,
    totalLinea: redondear(subtotal + valorIva + valorInc, 2),
    /** Catálogo 6 DIAN: 01 gravado, 02 exento, 03 excluido */
    codigoProducto: item.codigoProducto ?? null,
    tipoCodigoProducto: item.tipoCodigoProducto ?? '999',
    exento: porcentajeIva === 0 && (item.exento ?? false),
  };
};

/**
 * Agrupa los impuestos por (código, tarifa) para construir los TaxSubtotal.
 * UBL exige un cac:TaxSubtotal por tarifa dentro de cada cac:TaxTotal.
 */
export const agruparImpuestos = (
  lineas: Array<Pick<LineaCalculada, 'porcentajeIva' | 'valorIva' | 'porcentajeInc' | 'valorInc' | 'subtotal' | 'exento'>>,
): ImpuestosAgrupados => {
  const acumular = (
    mapa: Map<number, GrupoImpuesto>, clave: number, base: number, valor: number, porcentaje: number,
  ): void => {
    const actual = mapa.get(clave) ?? { porcentaje, base: 0, valor: 0 };
    actual.base = redondear(actual.base + base, 2);
    actual.valor = redondear(actual.valor + valor, 2);
    mapa.set(clave, actual);
  };

  const iva = new Map<number, GrupoImpuesto>();
  const inc = new Map<number, GrupoImpuesto>();

  for (const linea of lineas) {
    // El IVA se reporta incluso con tarifa 0% (bienes exentos): la DIAN exige
    // el TaxSubtotal con Percent 0.00 para diferenciar exento de excluido.
    if (linea.porcentajeIva > 0 || linea.exento) {
      acumular(iva, linea.porcentajeIva, linea.subtotal, linea.valorIva, linea.porcentajeIva);
    }
    if (linea.porcentajeInc > 0) {
      acumular(inc, linea.porcentajeInc, linea.subtotal, linea.valorInc, linea.porcentajeInc);
    }
  }

  const aLista = (mapa: Map<number, GrupoImpuesto>): GrupoImpuesto[] =>
    [...mapa.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([porcentaje, v]) => ({ porcentaje, base: v.base, valor: v.valor }));

  return { iva: aLista(iva), inc: aLista(inc) };
};

/**
 * Calcula el bloque completo de totales del documento.
 *
 * @param {object[]} items
 * @param {{ descuentosGlobales?: number, cargosGlobales?: number, anticipos?: number }} extras
 */
export const calcularTotales = (
  items: ItemEntrada[],
  extras: { descuentosGlobales?: number; cargosGlobales?: number; anticipos?: number; totalIca?: number } = {},
): Totales => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ValidationError('El documento debe tener al menos un ítem.');
  }

  const lineas = items.map(calcularLinea);
  const impuestos = agruparImpuestos(lineas);

  const subtotal = sumar(lineas.map((l) => l.subtotal));
  const totalDescuentosLinea = sumar(lineas.map((l) => l.descuento));
  const totalIva = sumar(lineas.map((l) => l.valorIva));
  const totalInc = sumar(lineas.map((l) => l.valorInc));
  const totalIca = redondear(extras.totalIca ?? 0, 2);

  const descuentosGlobales = redondear(extras.descuentosGlobales ?? 0, 2);
  const cargosGlobales = redondear(extras.cargosGlobales ?? 0, 2);
  const anticipos = redondear(extras.anticipos ?? 0, 2);

  const totalImpuestos = redondear(totalIva + totalInc + totalIca, 2);
  const totalConImpuestos = redondear(subtotal + totalImpuestos, 2);
  const totalAPagar = redondear(
    totalConImpuestos + cargosGlobales - descuentosGlobales - anticipos, 2,
  );

  if (totalAPagar < 0) {
    throw new ValidationError('El total a pagar resultó negativo; revise descuentos y anticipos.');
  }

  return {
    lineas,
    impuestos,
    subtotal,
    totalDescuentosLinea,
    totalDescuentos: descuentosGlobales,
    totalCargos: cargosGlobales,
    totalBaseImponible: subtotal,
    totalIva,
    totalImpoconsumo: totalInc,
    totalIca,
    totalImpuestos,
    totalConImpuestos,
    totalAnticipos: anticipos,
    totalAPagar,
  };
};
