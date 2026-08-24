/**
 * Módulo de consultas: `adquirientes` y catálogo `municipios`.
 */
import type { PoolConnection, ResultSetHeader } from '../pool.js';
import { query, queryOne, execute, executeEn } from '../pool.js';
import type { AdquirienteRow, Parte } from '../../types/dian.js';

export interface MunicipioRow {
  codigo_dane: string;
  nombre: string;
  departamento: string;
  departamento_nombre: string;
  latitud: string | number | null;
  longitud: string | number | null;
}

export interface FiltroClientes {
  busqueda?: string;
  soloActivos?: boolean;
  pagina?: number;
  porPagina?: number;
}

export interface PaginaClientes {
  datos: AdquirienteRow[];
  total: number;
  pagina: number;
  porPagina: number;
  paginas: number;
}

export const listar = async (filtro: FiltroClientes = {}): Promise<PaginaClientes> => {
  const condiciones: string[] = [];
  const params: unknown[] = [];

  if (filtro.soloActivos !== false) condiciones.push('activo = 1');
  if (filtro.busqueda) {
    condiciones.push('(razon_social LIKE ? OR numero_documento LIKE ? OR email LIKE ?)');
    const like = `%${filtro.busqueda}%`;
    params.push(like, like, like);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const pagina = Math.max(1, Math.floor(filtro.pagina ?? 1));
  const porPagina = Math.min(200, Math.max(1, Math.floor(filtro.porPagina ?? 25)));
  const offset = (pagina - 1) * porPagina;

  const [conteo] = await query<{ total: number }>(
    `SELECT COUNT(*) AS total FROM adquirientes ${where}`, params,
  );
  const total = Number(conteo?.total ?? 0);

  const datos = await query<AdquirienteRow>(
    `SELECT * FROM adquirientes ${where}
      ORDER BY razon_social
      LIMIT ${porPagina} OFFSET ${offset}`,
    params,
  );

  return { datos, total, pagina, porPagina, paginas: Math.max(1, Math.ceil(total / porPagina)) };
};

export const obtenerPorId = (id: number): Promise<AdquirienteRow | null> =>
  queryOne<AdquirienteRow>('SELECT * FROM adquirientes WHERE id = ?', [id]);

export const obtenerPorDocumento = (
  tipoIdentificacion: string, numeroDocumento: string,
): Promise<AdquirienteRow | null> =>
  queryOne<AdquirienteRow>(
    'SELECT * FROM adquirientes WHERE tipo_identificacion = ? AND numero_documento = ?',
    [tipoIdentificacion, numeroDocumento],
  );

/**
 * Puntos con coordenadas para el mapa de cobertura: un marcador por
 * adquiriente geolocalizado, con su facturación acumulada.
 */
export interface PuntoMapa {
  id: number;
  razon_social: string;
  numero_documento: string;
  municipio_dane: string | null;
  municipio: string | null;
  departamento: string | null;
  latitud: number;
  longitud: number;
  documentos: number;
  total_facturado: number;
}

export const puntosMapa = async (desde?: string, hasta?: string): Promise<PuntoMapa[]> => {
  const condiciones = ['a.latitud IS NOT NULL', 'a.longitud IS NOT NULL'];
  const params: unknown[] = [];
  if (desde) { condiciones.push('(f.fecha_emision IS NULL OR f.fecha_emision >= ?)'); params.push(desde); }
  if (hasta) { condiciones.push('(f.fecha_emision IS NULL OR f.fecha_emision <= ?)'); params.push(hasta); }

  const filas = await query<PuntoMapa>(
    `SELECT a.id, a.razon_social, a.numero_documento, a.municipio_dane,
            m.nombre AS municipio, m.departamento_nombre AS departamento,
            a.latitud, a.longitud,
            COUNT(f.id) AS documentos,
            COALESCE(SUM(CASE WHEN f.estado_dian = 'APROBADO' THEN f.total_a_pagar ELSE 0 END), 0) AS total_facturado
       FROM adquirientes a
       LEFT JOIN municipios m ON m.codigo_dane = a.municipio_dane
       LEFT JOIN facturas_electronicas f ON f.adquiriente_id = a.id
      WHERE ${condiciones.join(' AND ')}
      GROUP BY a.id, a.razon_social, a.numero_documento, a.municipio_dane,
               m.nombre, m.departamento_nombre, a.latitud, a.longitud
      ORDER BY total_facturado DESC`,
    params,
  );

  return filas.map((f) => ({
    ...f,
    latitud: Number(f.latitud),
    longitud: Number(f.longitud),
    documentos: Number(f.documentos),
    total_facturado: Number(f.total_facturado),
  }));
};

export const listarMunicipios = (): Promise<MunicipioRow[]> =>
  query<MunicipioRow>('SELECT * FROM municipios ORDER BY nombre');

export const obtenerMunicipio = (codigoDane: string): Promise<MunicipioRow | null> =>
  queryOne<MunicipioRow>('SELECT * FROM municipios WHERE codigo_dane = ?', [codigoDane]);

export interface DatosAdquiriente extends Parte {
  latitud?: number | null;
  longitud?: number | null;
  notas?: string | null;
}

const PARAMS_UPSERT = (a: DatosAdquiriente): unknown[] => [
  a.tipoIdentificacion, a.numeroDocumento, a.digitoVerificacion ?? null, a.razonSocial,
  a.tipoPersona, a.regimenFiscal, a.responsabilidades, a.direccion ?? null,
  a.municipio ?? null, a.departamento ?? null, a.pais ?? 'CO',
  a.email ?? null, a.telefono ?? null, a.latitud ?? null, a.longitud ?? null, a.notas ?? null,
];

const SQL_UPSERT = `
  INSERT INTO adquirientes (
      tipo_identificacion, numero_documento, digito_verificacion, razon_social,
      tipo_persona, regimen_fiscal, responsabilidades, direccion,
      municipio_dane, departamento_dane, pais, email, telefono, latitud, longitud, notas
   ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
   ON DUPLICATE KEY UPDATE
      razon_social = VALUES(razon_social),
      digito_verificacion = VALUES(digito_verificacion),
      tipo_persona = VALUES(tipo_persona),
      regimen_fiscal = VALUES(regimen_fiscal),
      responsabilidades = VALUES(responsabilidades),
      direccion = VALUES(direccion),
      municipio_dane = VALUES(municipio_dane),
      departamento_dane = VALUES(departamento_dane),
      email = VALUES(email),
      telefono = VALUES(telefono),
      latitud = COALESCE(VALUES(latitud), latitud),
      longitud = COALESCE(VALUES(longitud), longitud),
      notas = COALESCE(VALUES(notas), notas),
      id = LAST_INSERT_ID(id)`;

/** Busca o crea el adquiriente dentro de una transacción y devuelve su id. */
export const upsertAdquirienteEn = async (
  conn: PoolConnection, a: DatosAdquiriente,
): Promise<number> => {
  const result = await executeEn(conn, SQL_UPSERT, PARAMS_UPSERT(a));
  return result.insertId;
};

/** Igual que el anterior, fuera de transacción. */
export const upsertAdquiriente = async (a: DatosAdquiriente): Promise<number> => {
  const result = await execute(SQL_UPSERT, PARAMS_UPSERT(a));
  return result.insertId;
};

/**
 * Completa las coordenadas de un adquiriente desde el catálogo DANE si no las
 * trae explícitas. Evita pedirle al usuario lat/lng en el formulario.
 */
export const coordenadasDeMunicipio = async (
  codigoDane: string | null | undefined,
): Promise<{ latitud: number | null; longitud: number | null }> => {
  if (!codigoDane) return { latitud: null, longitud: null };
  const m = await obtenerMunicipio(codigoDane);
  return {
    latitud: m?.latitud != null ? Number(m.latitud) : null,
    longitud: m?.longitud != null ? Number(m.longitud) : null,
  };
};

export const desactivar = (id: number): Promise<ResultSetHeader> =>
  execute('UPDATE adquirientes SET activo = 0 WHERE id = ?', [id]);

export const activar = (id: number): Promise<ResultSetHeader> =>
  execute('UPDATE adquirientes SET activo = 1 WHERE id = ?', [id]);
