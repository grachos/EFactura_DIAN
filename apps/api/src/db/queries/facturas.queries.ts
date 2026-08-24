/**
 * Módulo de consultas: `facturas_electronicas` + `facturas_items`.
 *
 * Sin ORM. Cada función declara el SQL que ejecuta y el tipo de fila que
 * devuelve; el resto de la aplicación no escribe SQL. Los parámetros van
 * siempre como placeholders — nunca por interpolación.
 */
import type { PoolConnection, ResultSetHeader } from '../pool.js';
import { query, queryOne, execute, executeEn, queryEn, transaccion, pool } from '../pool.js';
import { ESTADO } from '../../config/constants.js';
import { ValidationError } from '../../core/errors.js';
import type {
  FacturaRow, ItemRow, ResolucionRow, LineaCalculada, EstadoDian, TipoDocumento,
} from '../../types/dian.js';

const COLUMNAS_LISTA = `
  id, tipo_documento, prefijo, consecutivo, numero_documento, cufe,
  tipo_codigo_unico, adquiriente_id, adquiriente_doc, adquiriente_nombre,
  adquiriente_email, fecha_emision, hora_emision, fecha_vencimiento, moneda,
  subtotal, total_iva, total_impuestos, total_a_pagar, estado_dian,
  codigo_respuesta, mensaje_respuesta, es_valida, en_contingencia,
  email_enviado, intentos_envio, qr_data, nombre_archivo_xml,
  creado_por_email, creado_en, actualizado_en`;

/** Proyección ligera para listados: sin los LONGTEXT del XML. */
export type FacturaResumen = Pick<FacturaRow,
  | 'id' | 'tipo_documento' | 'prefijo' | 'consecutivo' | 'numero_documento' | 'cufe'
  | 'tipo_codigo_unico' | 'adquiriente_id' | 'adquiriente_doc' | 'adquiriente_nombre'
  | 'adquiriente_email' | 'fecha_emision' | 'hora_emision' | 'fecha_vencimiento'
  | 'moneda' | 'subtotal' | 'total_iva' | 'total_impuestos' | 'total_a_pagar'
  | 'estado_dian' | 'codigo_respuesta' | 'mensaje_respuesta' | 'es_valida'
  | 'en_contingencia' | 'email_enviado' | 'intentos_envio' | 'qr_data'
  | 'nombre_archivo_xml' | 'creado_por_email' | 'creado_en' | 'actualizado_en'>;

export interface FiltroFacturas {
  estado?: EstadoDian;
  tipoDocumento?: TipoDocumento;
  desde?: string;
  hasta?: string;
  busqueda?: string;
  adquirienteId?: number;
  pagina?: number;
  porPagina?: number;
}

export interface PaginaFacturas {
  datos: FacturaResumen[];
  total: number;
  pagina: number;
  porPagina: number;
  paginas: number;
}

/**
 * Reserva atómicamente el siguiente consecutivo de una resolución vigente.
 * `SELECT … FOR UPDATE` evita duplicados bajo concurrencia: dos documentos con
 * el mismo número son un rechazo garantizado de la DIAN.
 */
export const reservarConsecutivo = async (
  conn: PoolConnection,
  { tipoDocumento, prefijo = null }: { tipoDocumento: string; prefijo?: string | null },
): Promise<{ resolucion: ResolucionRow; consecutivo: number }> => {
  const filas = await queryEn<ResolucionRow>(
    conn,
    `SELECT id, numero_resolucion, prefijo, rango_desde, rango_hasta,
            consecutivo_actual, clave_tecnica, fecha_desde, fecha_hasta, tipo_documento, activa
       FROM resoluciones
      WHERE activa = 1
        AND tipo_documento = ?
        AND (? IS NULL OR prefijo = ?)
        AND CURDATE() BETWEEN fecha_desde AND fecha_hasta
      ORDER BY id
      LIMIT 1
      FOR UPDATE`,
    [tipoDocumento, prefijo, prefijo],
  );

  const resolucion = filas[0];
  if (!resolucion) {
    throw new ValidationError(
      `No hay resolución vigente y activa para el tipo de documento ${tipoDocumento}` +
      (prefijo ? ` con prefijo ${prefijo}` : '') + '.',
    );
  }

  const siguiente = Number(resolucion.consecutivo_actual) + 1;
  if (siguiente > Number(resolucion.rango_hasta)) {
    throw new ValidationError(
      `Rango de numeración agotado para la resolución ${resolucion.numero_resolucion} ` +
      `(hasta ${resolucion.rango_hasta}). Solicite una nueva autorización a la DIAN.`,
    );
  }

  await executeEn(conn, 'UPDATE resoluciones SET consecutivo_actual = ? WHERE id = ?',
    [siguiente, resolucion.id]);

  return { resolucion, consecutivo: siguiente };
};

export interface NuevoDocumento {
  tipoDocumento: string;
  prefijo: string;
  consecutivo: number;
  numeroDocumento: string;
  resolucionId: number | null;
  cufe: string;
  tipoCodigoUnico: string;
  cadenaCufe: string;
  codigoSeguridadSw: string;
  qrData: string;
  emisorNit: string;
  adquirienteId: number | null;
  adquirienteDoc: string;
  adquirienteNombre: string;
  adquirienteEmail?: string | null;
  fechaEmision: string;
  horaEmision: string;
  fechaVencimiento?: string | null;
  moneda: string;
  subtotal: number;
  totalDescuentos: number;
  totalCargos: number;
  totalBaseImponible: number;
  totalIva: number;
  totalImpoconsumo: number;
  totalIca: number;
  totalImpuestos: number;
  totalConImpuestos: number;
  totalAnticipos: number;
  totalAPagar: number;
  nombreArchivoXml: string;
  documentoReferenciaId?: number | null;
  cufeReferencia?: string | null;
  codigoCorreccion?: string | null;
  razonNota?: string | null;
  creadoPorId?: number | null;
  creadoPorEmail?: string | null;
}

/** Inserta la cabecera del documento en estado PENDIENTE. */
export const crearDocumento = async (
  conn: PoolConnection, d: NuevoDocumento,
): Promise<number> => {
  const result = await executeEn(
    conn,
    `INSERT INTO facturas_electronicas (
        tipo_documento, prefijo, consecutivo, numero_documento, resolucion_id,
        cufe, tipo_codigo_unico, cadena_cufe, codigo_seguridad_sw, qr_data,
        emisor_nit, adquiriente_id, adquiriente_doc, adquiriente_nombre, adquiriente_email,
        fecha_emision, hora_emision, fecha_vencimiento, moneda,
        subtotal, total_descuentos, total_cargos, total_base_imponible,
        total_iva, total_impoconsumo, total_ica, total_impuestos,
        total_con_impuestos, total_anticipos, total_a_pagar,
        estado_dian, nombre_archivo_xml,
        documento_referencia_id, cufe_referencia, codigo_correccion, razon_nota,
        creado_por_id, creado_por_email
     ) VALUES (?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?,?, ?,?,?,?, ?,?,?,?, ?,?,?, ?,?, ?,?,?,?, ?,?)`,
    [
      d.tipoDocumento, d.prefijo, d.consecutivo, d.numeroDocumento, d.resolucionId,
      d.cufe, d.tipoCodigoUnico, d.cadenaCufe, d.codigoSeguridadSw, d.qrData,
      d.emisorNit, d.adquirienteId ?? null, d.adquirienteDoc, d.adquirienteNombre, d.adquirienteEmail ?? null,
      d.fechaEmision, d.horaEmision, d.fechaVencimiento ?? null, d.moneda,
      d.subtotal, d.totalDescuentos, d.totalCargos, d.totalBaseImponible,
      d.totalIva, d.totalImpoconsumo, d.totalIca, d.totalImpuestos,
      d.totalConImpuestos, d.totalAnticipos, d.totalAPagar,
      ESTADO.PENDIENTE, d.nombreArchivoXml,
      d.documentoReferenciaId ?? null, d.cufeReferencia ?? null,
      d.codigoCorreccion ?? null, d.razonNota ?? null,
      d.creadoPorId ?? null, d.creadoPorEmail ?? null,
    ],
  );
  return result.insertId;
};

/** Inserta los ítems asociados en una sola sentencia. */
export const crearItems = async (
  conn: PoolConnection, facturaId: number, items: LineaCalculada[],
): Promise<void> => {
  if (!items.length) return;
  const valores = items.map((it, idx) => [
    facturaId, idx + 1, it.codigo ?? null, it.descripcion,
    it.cantidad, it.unidadMedida, it.valorUnitario, it.descuento,
    it.subtotal, it.porcentajeIva, it.valorIva,
    it.porcentajeInc, it.valorInc, it.totalLinea,
  ]);
  await conn.query(
    `INSERT INTO facturas_items (
        factura_id, linea, codigo, descripcion, cantidad, unidad_medida,
        valor_unitario, descuento, subtotal, porcentaje_iva, valor_iva,
        porcentaje_inc, valor_inc, total_linea
     ) VALUES ?`,
    [valores],
  );
};

/** Guarda el XML UBL firmado antes del envío. */
export const guardarXmlGenerado = (facturaId: number, xml: string): Promise<ResultSetHeader> =>
  execute('UPDATE facturas_electronicas SET xml_generado = ? WHERE id = ?', [xml, facturaId]);

/** Marca el documento como ENVIADO e incrementa el contador de intentos. */
export const marcarEnviado = (facturaId: number): Promise<ResultSetHeader> =>
  execute(
    `UPDATE facturas_electronicas
        SET estado_dian = ?, fecha_envio_dian = NOW(), intentos_envio = intentos_envio + 1
      WHERE id = ?`,
    [ESTADO.ENVIADO, facturaId],
  );

export interface VeredictoDian {
  estado: EstadoDian;
  codigo?: string | null;
  mensaje?: string | null;
  esValida: boolean;
  applicationResponse?: string | null;
  trackId?: string | null;
}

/** Registra el veredicto de la DIAN. */
export const registrarRespuestaDian = (
  facturaId: number, r: VeredictoDian,
): Promise<ResultSetHeader> =>
  execute(
    `UPDATE facturas_electronicas
        SET estado_dian = ?, codigo_respuesta = ?, mensaje_respuesta = ?,
            es_valida = ?, xml_respuesta_dian = ?, track_id = ?,
            fecha_respuesta_dian = NOW()
      WHERE id = ?`,
    [
      r.estado, r.codigo ?? null, r.mensaje ?? null,
      r.esValida ? 1 : 0, r.applicationResponse ?? null, r.trackId ?? null,
      facturaId,
    ],
  );

/** Marca el documento en contingencia por indisponibilidad del servicio DIAN. */
export const marcarContingencia = (
  facturaId: number, motivo: string,
): Promise<ResultSetHeader> =>
  execute(
    `UPDATE facturas_electronicas
        SET estado_dian = ?, en_contingencia = 1, motivo_contingencia = ?,
            intentos_envio = intentos_envio + 1
      WHERE id = ?`,
    [ESTADO.CONTINGENCIA, String(motivo).slice(0, 255), facturaId],
  );

/** Resultado del envío de la notificación al adquiriente. */
export const registrarEnvioEmail = (
  facturaId: number, { exitoso, error = null }: { exitoso: boolean; error?: string | null },
): Promise<ResultSetHeader> =>
  execute(
    `UPDATE facturas_electronicas
        SET email_enviado = ?, fecha_email = NOW(), error_email = ?
      WHERE id = ?`,
    [exitoso ? 1 : 0, error ? String(error).slice(0, 500) : null, facturaId],
  );

export const obtenerPorId = (id: number): Promise<FacturaRow | null> =>
  queryOne<FacturaRow>('SELECT * FROM facturas_electronicas WHERE id = ?', [id]);

export const obtenerPorCufe = (cufe: string): Promise<FacturaRow | null> =>
  queryOne<FacturaRow>('SELECT * FROM facturas_electronicas WHERE cufe = ?', [cufe]);

export const obtenerPorNumero = (
  tipoDocumento: string, prefijo: string, consecutivo: number,
): Promise<FacturaRow | null> =>
  queryOne<FacturaRow>(
    `SELECT * FROM facturas_electronicas
      WHERE tipo_documento = ? AND prefijo = ? AND consecutivo = ?`,
    [tipoDocumento, prefijo, consecutivo],
  );

export const obtenerItems = (facturaId: number): Promise<ItemRow[]> =>
  query<ItemRow>('SELECT * FROM facturas_items WHERE factura_id = ? ORDER BY linea', [facturaId]);

export const obtenerResolucion = (id: number): Promise<ResolucionRow | null> =>
  queryOne<ResolucionRow>('SELECT * FROM resoluciones WHERE id = ?', [id]);

export const listarResoluciones = (): Promise<ResolucionRow[]> =>
  query<ResolucionRow>('SELECT * FROM resoluciones ORDER BY activa DESC, tipo_documento, id');

/**
 * Listado paginado con filtros. Las cláusulas se arman con placeholders; el
 * único valor interpolado es LIMIT/OFFSET, y va forzado a entero.
 */
export const listar = async (filtro: FiltroFacturas = {}): Promise<PaginaFacturas> => {
  const condiciones: string[] = [];
  const params: unknown[] = [];

  if (filtro.estado) { condiciones.push('estado_dian = ?'); params.push(filtro.estado); }
  if (filtro.tipoDocumento) { condiciones.push('tipo_documento = ?'); params.push(filtro.tipoDocumento); }
  if (filtro.desde) { condiciones.push('fecha_emision >= ?'); params.push(filtro.desde); }
  if (filtro.hasta) { condiciones.push('fecha_emision <= ?'); params.push(filtro.hasta); }
  if (filtro.adquirienteId) { condiciones.push('adquiriente_id = ?'); params.push(filtro.adquirienteId); }
  if (filtro.busqueda) {
    condiciones.push('(numero_documento LIKE ? OR adquiriente_nombre LIKE ? OR adquiriente_doc LIKE ? OR cufe = ?)');
    const like = `%${filtro.busqueda}%`;
    params.push(like, like, like, filtro.busqueda);
  }

  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const pagina = Math.max(1, Math.floor(filtro.pagina ?? 1));
  const porPagina = Math.min(200, Math.max(1, Math.floor(filtro.porPagina ?? 25)));
  const offset = (pagina - 1) * porPagina;

  const [{ total }] = await query<{ total: number }>(
    `SELECT COUNT(*) AS total FROM facturas_electronicas ${where}`, params,
  ) as [{ total: number }];

  const datos = await query<FacturaResumen>(
    `SELECT ${COLUMNAS_LISTA}
       FROM facturas_electronicas
       ${where}
      ORDER BY fecha_emision DESC, id DESC
      LIMIT ${porPagina} OFFSET ${offset}`,
    params,
  );

  return {
    datos,
    total: Number(total),
    pagina,
    porPagina,
    paginas: Math.max(1, Math.ceil(Number(total) / porPagina)),
  };
};

/** Documentos que quedaron en contingencia o error y deben reintentarse. */
export const obtenerPendientesDeEnvio = (limite = 50): Promise<FacturaRow[]> =>
  query<FacturaRow>(
    `SELECT * FROM facturas_electronicas
      WHERE estado_dian IN (?, ?, ?)
        AND intentos_envio < 10
      ORDER BY fecha_emision, consecutivo
      LIMIT ${Math.max(1, Math.floor(limite))}`,
    [ESTADO.PENDIENTE, ESTADO.CONTINGENCIA, ESTADO.ERROR],
  );

export interface TransaccionDian {
  facturaId?: number | null;
  operacion: string;
  httpStatus?: number | null;
  exitosa: boolean;
  duracionMs?: number | null;
  requestSoap?: string | null;
  responseSoap?: string | null;
  errorDetalle?: string | null;
}

/** Bitácora de la llamada SOAP (siempre fuera de la transacción de negocio). */
export const registrarTransaccion = (d: TransaccionDian): Promise<ResultSetHeader> =>
  execute(
    `INSERT INTO dian_transacciones
       (factura_id, operacion, http_status, exitosa, duracion_ms,
        request_soap, response_soap, error_detalle)
     VALUES (?,?,?,?,?,?,?,?)`,
    [
      d.facturaId ?? null, d.operacion, d.httpStatus ?? null,
      d.exitosa ? 1 : 0, d.duracionMs ?? null,
      d.requestSoap ?? null, d.responseSoap ?? null, d.errorDetalle ?? null,
    ],
  );

export interface TransaccionRow {
  id: number;
  operacion: string;
  http_status: number | null;
  exitosa: number;
  duracion_ms: number | null;
  error_detalle: string | null;
  creado_en: string;
}

/** Bitácora de un documento, sin los cuerpos SOAP (pueden pesar megas). */
export const obtenerTransacciones = (facturaId: number): Promise<TransaccionRow[]> =>
  query<TransaccionRow>(
    `SELECT id, operacion, http_status, exitosa, duracion_ms, error_detalle, creado_en
       FROM dian_transacciones
      WHERE factura_id = ?
      ORDER BY creado_en DESC`,
    [facturaId],
  );

export { transaccion, pool };
