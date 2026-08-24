/**
 * Fechas y horas en zona legal colombiana (America/Bogota, UTC-05:00 fijo,
 * sin horario de verano). El Anexo Técnico exige:
 *   cbc:IssueDate -> YYYY-MM-DD
 *   cbc:IssueTime -> HH:MM:SS-05:00
 * y esos mismos literales entran en la cadena del CUFE.
 */
import { TZ_COLOMBIA, TZ_IANA } from '../config/constants.js';

const partes = (fecha: Date): Record<string, string> => {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ_IANA,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  });
  return Object.fromEntries(
    fmt.formatToParts(fecha).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  );
};

/** "YYYY-MM-DD" en hora Colombia. */
export const fechaDian = (fecha: Date = new Date()): string => {
  const p = partes(fecha);
  return `${p.year}-${p.month}-${p.day}`;
};

/** "HH:MM:SS-05:00" en hora Colombia. */
export const horaDian = (fecha: Date = new Date()): string => {
  const p = partes(fecha);
  return `${p.hour}:${p.minute}:${p.second}${TZ_COLOMBIA}`;
};

/** Marca de tiempo ISO con offset colombiano, para xades:SigningTime. */
export const timestampDian = (fecha: Date = new Date()): string =>
  `${fechaDian(fecha)}T${horaDian(fecha)}`;

/** Timestamp UTC en formato WS-Security (wsu:Created / wsu:Expires). */
export const timestampUtc = (fecha: Date = new Date()): string =>
  `${fecha.toISOString().slice(0, 19)}Z`;

/** Suma días calendario a una fecha "YYYY-MM-DD" y devuelve el mismo formato. */
export const sumarDias = (fechaIso: string, dias: number): string => {
  const [y, m, d] = fechaIso.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  base.setUTCDate(base.getUTCDate() + Number(dias));
  return base.toISOString().slice(0, 10);
};

/** Emite ambos literales de una sola lectura de reloj (deben ser coherentes). */
export const ahoraDian = () => {
  const now = new Date();
  return { fecha: fechaDian(now), hora: horaDian(now), instante: now };
};
