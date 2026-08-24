/**
 * Aritmética monetaria. La DIAN valida totales con tolerancia mínima, por lo
 * que todo cálculo se hace en enteros de centavos y se redondea half-up
 * (NO el "round half to even" de Math.round sobre flotantes).
 */

const FACTOR = 100n;

/** Convierte un número/decimal string a BigInt de centavos con redondeo half-up. */
export const aCentavos = (valor: number | string | null | undefined): bigint => {
  const n = Number(valor ?? 0);
  if (!Number.isFinite(n)) throw new TypeError(`Valor monetario inválido: ${valor}`);
  // toFixed usa redondeo half-away-from-zero sobre la representación decimal,
  // que es el comportamiento esperado por la DIAN para 2 decimales.
  return BigInt(Math.sign(n) * Math.round(Math.abs(n) * 100));
};

export const deCentavos = (centavos: bigint | number): number => Number(centavos) / 100;

/** Redondea a `decimales` posiciones con half-up y devuelve Number. */
export const redondear = (valor: number | string | null | undefined, decimales = 2): number => {
  const n = Number(valor ?? 0);
  if (!Number.isFinite(n)) throw new TypeError(`Valor numérico inválido: ${valor}`);
  const f = 10 ** decimales;
  return Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * f) / f;
};

/**
 * Formatea un valor para el XML UBL / la cadena del CUFE.
 * Siempre punto decimal, sin separador de miles, sin signo "+".
 */
export const fmt = (valor: number | string | null | undefined, decimales = 2): string => redondear(valor, decimales).toFixed(decimales);

/** Formato de dos decimales exigido en la cadena del CUFE. */
export const fmtCufe = (valor: number | string | null | undefined): string => fmt(valor, 2);

/** Suma segura de una lista de valores monetarios. */
export const sumar = (valores: Array<number | string>): number =>
  deCentavos(valores.reduce((acc, v) => acc + aCentavos(v), 0n));

/** Formato humano para la representación gráfica (PDF). */
export const fmtMoneda = (valor: number | string | null | undefined, moneda = 'COP'): string =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: moneda,
    minimumFractionDigits: 2,
  }).format(Number(valor ?? 0));
