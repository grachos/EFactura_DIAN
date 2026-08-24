/**
 * Crea el esquema, aplica la extensión web y siembra datos de ejemplo.
 *
 * Funciona con la MariaDB de XAMPP y con MySQL 8. Es idempotente: puede
 * ejecutarse varias veces.
 *
 *   npm run db:setup            (esquema + extensión web)
 *   npm run db:setup -- --seed  (además, resolución y cliente de ejemplo)
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import 'dotenv/config';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SQL_DIR = path.join(RAIZ, 'sql');

const conSemilla = process.argv.includes('--seed');

const archivos = [
  'schema.sql',
  '02-web.sql',
  ...(conSemilla ? ['seed.sql'] : []),
];

const conexion = await mysql.createConnection({
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? '',
  // `multipleStatements` es necesario para ejecutar los scripts completos y
  // `DELIMITER` no existe fuera del cliente CLI: los procedimientos de
  // 02-web.sql se separan a mano más abajo.
  multipleStatements: true,
});

/**
 * Divide un script respetando los bloques `DELIMITER //` … `//` que usa
 * 02-web.sql para el procedimiento de migración idempotente.
 */
const partir = (sql: string): string[] => {
  const partes: string[] = [];
  let delimitador = ';';
  let buffer = '';

  for (const linea of sql.split(/\r?\n/)) {
    const cambio = linea.trim().match(/^DELIMITER\s+(\S+)$/i);
    if (cambio) {
      if (buffer.trim()) { partes.push(buffer); buffer = ''; }
      delimitador = cambio[1]!;
      continue;
    }
    buffer += `${linea}\n`;
    if (buffer.trimEnd().endsWith(delimitador)) {
      const sentencia = buffer.trimEnd().slice(0, -delimitador.length).trim();
      if (sentencia) partes.push(sentencia);
      buffer = '';
    }
  }
  if (buffer.trim()) partes.push(buffer.trim());
  return partes.filter((p) => p.replace(/--.*$/gm, '').trim().length > 0);
};

let ejecutadas = 0;

for (const archivo of archivos) {
  const ruta = path.join(SQL_DIR, archivo);
  console.log(`\n▸ ${archivo}`);
  const sql = await readFile(ruta, 'utf8');

  for (const sentencia of partir(sql)) {
    try {
      await conexion.query(sentencia);
      ejecutadas += 1;
    } catch (error) {
      const e = error as { code?: string; message: string };
      // Idempotencia: reejecutar el script no debe romper nada.
      if (e.code === 'ER_DUP_KEYNAME' || e.code === 'ER_DUP_FIELDNAME'
        || e.code === 'ER_TABLE_EXISTS_ERROR' || e.code === 'ER_DUP_ENTRY') {
        console.log(`  · omitida (ya existe): ${e.code}`);
        continue;
      }
      console.error(`  ✗ ${e.message}`);
      console.error(`    ${sentencia.slice(0, 200)}…`);
      await conexion.end();
      process.exit(1);
    }
  }
  console.log('  ✓ aplicado');
}

const [tablas] = await conexion.query(
  `SELECT TABLE_NAME AS tabla, TABLE_ROWS AS filas
     FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME`,
  [process.env.DB_NAME ?? 'factelec_col'],
);

console.log(`\n${ejecutadas} sentencias ejecutadas. Tablas en ${process.env.DB_NAME}:`);
console.table(tablas);

await conexion.end();
console.log('Listo. Arranque la API con: npm run dev');
