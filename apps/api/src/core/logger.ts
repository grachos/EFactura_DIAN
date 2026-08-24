/**
 * Logger mínimo en JSON-lines. Sin dependencias: suficiente para trazabilidad
 * y fácil de reemplazar por pino/winston si el despliegue lo requiere.
 */
export type Nivel = 'debug' | 'info' | 'warn' | 'error';
export type Contexto = Record<string, unknown> | undefined;

const NIVELES: Record<Nivel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const nivelActual = NIVELES[(process.env.LOG_LEVEL as Nivel) ?? 'info'] ?? NIVELES.info;

/** Campos que nunca deben salir en un log. */
const SENSIBLES = new Set([
  'password', 'contrasena', 'certPassword', 'softwarePin', 'claveTecnica',
  'privateKey', 'pfx', 'authorization',
]);

const sanear = (valor: unknown, profundidad = 0): unknown => {
  if (profundidad > 4 || valor === null || typeof valor !== 'object') return valor;
  if (Array.isArray(valor)) return valor.map((v) => sanear(v, profundidad + 1));
  const salida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    if (SENSIBLES.has(k)) { salida[k] = '***'; continue; }
    if (typeof v === 'string' && v.length > 500) { salida[k] = `${v.slice(0, 500)}…[${v.length}]`; continue; }
    salida[k] = sanear(v, profundidad + 1);
  }
  return salida;
};

const emitir = (nivel: Nivel, mensaje: string, contexto?: Contexto): void => {
  if (NIVELES[nivel] < nivelActual) return;
  const linea = {
    ts: new Date().toISOString(),
    nivel,
    mensaje,
    ...((contexto ? sanear(contexto) : {}) as Record<string, unknown>),
  };
  const destino = nivel === 'error' ? process.stderr : process.stdout;
  destino.write(`${JSON.stringify(linea)}\n`);
};

export const logger = {
  debug: (m: string, c?: Contexto) => emitir('debug', m, c),
  info: (m: string, c?: Contexto) => emitir('info', m, c),
  warn: (m: string, c?: Contexto) => emitir('warn', m, c),
  error: (m: string, c?: unknown) => emitir('error', m, c instanceof Error
    ? { error: c.message, code: (c as NodeJS.ErrnoException).code, stack: c.stack }
    : (c as Contexto)),
};
