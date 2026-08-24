/**
 * Pool de conexiones MySQL/MariaDB (mysql2/promise) + helpers transaccionales.
 *
 * No hay ORM: los módulos de `db/queries/` escriben SQL y declaran el tipo de
 * fila que devuelven. Estos helpers son la única capa genérica, y su único
 * trabajo es aplicar ese tipo al resultado.
 */
import mysql from 'mysql2/promise';
import type {
  Pool, PoolConnection, ResultSetHeader, RowDataPacket,
} from 'mysql2/promise';
import { config } from '../config/env.js';
import { logger } from '../core/logger.js';

export type Fila = RowDataPacket;
export type Parametros = ReadonlyArray<unknown>;

export const pool: Pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  queueLimit: 0,
  charset: 'utf8mb4_general_ci',
  timezone: '-05:00',
  dateStrings: ['DATE'],
  enableKeepAlive: true,
  // MariaDB de XAMPP no soporta prepared statements para toda sentencia;
  // `execute` los usa, así que las consultas dinámicas usan `query`.
  supportBigNumbers: true,
  bigNumberStrings: false,
});

/** SELECT que devuelve filas tipadas. */
export const query = async <T>(sql: string, params: Parametros = []): Promise<T[]> => {
  const [rows] = await pool.query(sql, params as unknown[]);
  return rows as T[];
};

/** SELECT de una sola fila (o null). */
export const queryOne = async <T>(sql: string, params: Parametros = []): Promise<T | null> => {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
};

/** INSERT/UPDATE/DELETE; devuelve el ResultSetHeader. */
export const execute = async (
  sql: string, params: Parametros = [],
): Promise<ResultSetHeader> => {
  const [result] = await pool.query(sql, params as unknown[]);
  return result as ResultSetHeader;
};

/** Variante de `query` sobre una conexión concreta (dentro de transacción). */
export const queryEn = async <T>(
  conn: PoolConnection, sql: string, params: Parametros = [],
): Promise<T[]> => {
  const [rows] = await conn.query(sql, params as unknown[]);
  return rows as T[];
};

/** Variante de `execute` sobre una conexión concreta. */
export const executeEn = async (
  conn: PoolConnection, sql: string, params: Parametros = [],
): Promise<ResultSetHeader> => {
  const [result] = await conn.query(sql, params as unknown[]);
  return result as ResultSetHeader;
};

/**
 * Ejecuta `fn` dentro de una transacción. Hace rollback ante cualquier
 * excepción y siempre libera la conexión.
 */
export const transaccion = async <T>(
  fn: (conn: PoolConnection) => Promise<T>,
): Promise<T> => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    return resultado;
  } catch (error) {
    try {
      await conn.rollback();
    } catch (rollbackError) {
      logger.error('Falló el rollback de la transacción', rollbackError);
    }
    throw error;
  } finally {
    conn.release();
  }
};

export const verificarConexion = async (): Promise<void> => {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    logger.info('Conexión MySQL verificada', { db: config.db.database });
  } finally {
    conn.release();
  }
};

export const cerrarPool = async (): Promise<void> => {
  await pool.end();
  logger.info('Pool MySQL cerrado');
};

export type { PoolConnection, ResultSetHeader };
