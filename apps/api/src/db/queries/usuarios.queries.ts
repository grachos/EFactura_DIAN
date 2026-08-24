/**
 * Módulo de consultas: `usuarios` y `auditoria`.
 *
 * `password_hash` sólo sale de aquí hacia el módulo de autenticación; el resto
 * de la aplicación consume `UsuarioPublico`.
 */
import { query, queryOne, execute } from '../pool.js';
import type { ResultSetHeader } from '../pool.js';
import type { UsuarioRow, UsuarioPublico, Rol } from '../../types/dian.js';

const COLUMNAS_PUBLICAS = 'id, email, nombre, rol, activo, ultimo_acceso, creado_en';

/** Proyecta la fila al shape que puede cruzar la frontera HTTP. */
export const aPublico = (u: UsuarioRow | UsuarioPublicoRow): UsuarioPublico => ({
  id: Number(u.id),
  email: u.email,
  nombre: u.nombre,
  rol: u.rol,
  activo: Boolean(u.activo),
  ultimoAcceso: u.ultimo_acceso,
});

export interface UsuarioPublicoRow {
  id: number;
  email: string;
  nombre: string;
  rol: Rol;
  activo: number;
  ultimo_acceso: string | null;
  creado_en: string;
}

/** Incluye `password_hash`: úsese sólo desde `modules/auth`. */
export const obtenerPorEmailConHash = (email: string): Promise<UsuarioRow | null> =>
  queryOne<UsuarioRow>('SELECT * FROM usuarios WHERE email = ?', [email.toLowerCase().trim()]);

export const obtenerPorId = (id: number): Promise<UsuarioPublicoRow | null> =>
  queryOne<UsuarioPublicoRow>(
    `SELECT ${COLUMNAS_PUBLICAS} FROM usuarios WHERE id = ?`, [id],
  );

export const listar = (): Promise<UsuarioPublicoRow[]> =>
  query<UsuarioPublicoRow>(
    `SELECT ${COLUMNAS_PUBLICAS} FROM usuarios ORDER BY activo DESC, nombre`,
  );

export const contar = async (): Promise<number> => {
  const [fila] = await query<{ total: number }>('SELECT COUNT(*) AS total FROM usuarios');
  return Number(fila?.total ?? 0);
};

export interface NuevoUsuario {
  email: string;
  nombre: string;
  passwordHash: string;
  rol: Rol;
}

export const crear = async (u: NuevoUsuario): Promise<number> => {
  const result = await execute(
    'INSERT INTO usuarios (email, nombre, password_hash, rol) VALUES (?,?,?,?)',
    [u.email.toLowerCase().trim(), u.nombre, u.passwordHash, u.rol],
  );
  return result.insertId;
};

export const actualizar = (
  id: number, cambios: { nombre?: string; rol?: Rol; activo?: boolean },
): Promise<ResultSetHeader> => {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (cambios.nombre !== undefined) { sets.push('nombre = ?'); params.push(cambios.nombre); }
  if (cambios.rol !== undefined) { sets.push('rol = ?'); params.push(cambios.rol); }
  if (cambios.activo !== undefined) { sets.push('activo = ?'); params.push(cambios.activo ? 1 : 0); }
  if (!sets.length) return Promise.resolve({ affectedRows: 0 } as ResultSetHeader);
  params.push(id);
  return execute(`UPDATE usuarios SET ${sets.join(', ')} WHERE id = ?`, params);
};

export const cambiarPassword = (id: number, passwordHash: string): Promise<ResultSetHeader> =>
  execute(
    'UPDATE usuarios SET password_hash = ?, intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?',
    [passwordHash, id],
  );

/** Login correcto: sella el acceso y limpia el contador de intentos. */
export const registrarAccesoExitoso = (id: number): Promise<ResultSetHeader> =>
  execute(
    'UPDATE usuarios SET ultimo_acceso = NOW(), intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?',
    [id],
  );

/**
 * Login fallido: incrementa el contador y bloquea la cuenta al superar el
 * umbral. Frena la fuerza bruta sin depender de infraestructura externa.
 */
export const registrarAccesoFallido = (
  id: number, maxIntentos: number, bloqueoMinutos: number,
): Promise<ResultSetHeader> =>
  execute(
    `UPDATE usuarios
        SET intentos_fallidos = intentos_fallidos + 1,
            bloqueado_hasta = CASE
              WHEN intentos_fallidos + 1 >= ? THEN DATE_ADD(NOW(), INTERVAL ? MINUTE)
              ELSE bloqueado_hasta END
      WHERE id = ?`,
    [maxIntentos, bloqueoMinutos, id],
  );

export interface EventoAuditoria {
  usuarioId?: number | null;
  usuarioEmail?: string | null;
  accion: string;
  entidad?: string | null;
  entidadId?: string | number | null;
  detalle?: string | null;
  ip?: string | null;
}

export const registrarAuditoria = (e: EventoAuditoria): Promise<ResultSetHeader> =>
  execute(
    `INSERT INTO auditoria (usuario_id, usuario_email, accion, entidad, entidad_id, detalle, ip)
     VALUES (?,?,?,?,?,?,?)`,
    [
      e.usuarioId ?? null, e.usuarioEmail ?? null, e.accion,
      e.entidad ?? null, e.entidadId != null ? String(e.entidadId) : null,
      e.detalle ? e.detalle.slice(0, 2000) : null, e.ip ?? null,
    ],
  );

export interface AuditoriaRow {
  id: number;
  usuario_email: string | null;
  accion: string;
  entidad: string | null;
  entidad_id: string | null;
  detalle: string | null;
  ip: string | null;
  creado_en: string;
}

export const listarAuditoria = (limite = 100): Promise<AuditoriaRow[]> =>
  query<AuditoriaRow>(
    `SELECT id, usuario_email, accion, entidad, entidad_id, detalle, ip, creado_en
       FROM auditoria ORDER BY creado_en DESC LIMIT ${Math.max(1, Math.floor(limite))}`,
  );
