/** Formateadores compartidos por el panel. */

const monedaCO = new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', maximumFractionDigits: 0,
});
const monedaCODecimales = new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', minimumFractionDigits: 2,
});
const numeroCO = new Intl.NumberFormat('es-CO');

export const fmtMoneda = (v: number | string | null | undefined): string =>
  monedaCO.format(Number(v ?? 0));

export const fmtMonedaExacta = (v: number | string | null | undefined): string =>
  monedaCODecimales.format(Number(v ?? 0));

export const fmtNumero = (v: number | string | null | undefined): string =>
  numeroCO.format(Number(v ?? 0));

/** Abrevia importes grandes para los ejes de los gráficos. */
export const fmtCompacto = (v: number): string => {
  if (Math.abs(v) >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(1)}B`;
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `$${Math.round(v / 1_000)}k`;
  return `$${v}`;
};

export const fmtFecha = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const soloFecha = iso.slice(0, 10);
  const [a, m, d] = soloFecha.split('-');
  return a && m && d ? `${d}/${m}/${a}` : soloFecha;
};

export const fmtFechaHora = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return String(iso);
  return fecha.toLocaleString('es-CO', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
};

/** "SETP990000001" -> "SETP-990000001" para lectura rápida. */
export const fmtDocumento = (prefijo: string, consecutivo: number | string): string =>
  prefijo ? `${prefijo}-${consecutivo}` : String(consecutivo);

export const fmtCufeCorto = (cufe: string | null | undefined): string =>
  cufe ? `${cufe.slice(0, 12)}…${cufe.slice(-8)}` : '—';

export const ETIQUETA_TIPO: Record<string, string> = {
  '01': 'Factura de venta',
  '02': 'Factura de exportación',
  '03': 'Factura de contingencia',
  '91': 'Nota crédito',
  '92': 'Nota débito',
};

export const hoyISO = (): string => {
  // Hora legal colombiana: el corte del día debe coincidir con el de la DIAN.
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  return fmt.format(new Date());
};

export const sumarDiasISO = (iso: string, dias: number): string => {
  const [a, m, d] = iso.split('-').map(Number);
  const base = new Date(Date.UTC(a!, m! - 1, d!));
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
};
