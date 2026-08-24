/**
 * Módulo de consultas: métricas agregadas del panel.
 *
 * Todo el agregado se hace en SQL, no en JavaScript: traer 50.000 facturas a
 * memoria para sumarlas sería el error obvio aquí.
 */
import { query } from '../pool.js';
import type { EstadoDian } from '../../types/dian.js';

export interface Resumen {
  documentos: number;
  aprobados: number;
  rechazados: number;
  contingencia: number;
  pendientes: number;
  totalFacturado: number;
  totalIva: number;
  ticketPromedio: number;
  emailsPendientes: number;
}

const numero = (v: unknown): number => Number(v ?? 0);

export const resumen = async (desde: string, hasta: string): Promise<Resumen> => {
  const [fila] = await query<Record<string, unknown>>(
    `SELECT
        COUNT(*) AS documentos,
        SUM(estado_dian = 'APROBADO')                          AS aprobados,
        SUM(estado_dian = 'RECHAZADO')                         AS rechazados,
        SUM(estado_dian = 'CONTINGENCIA')                      AS contingencia,
        SUM(estado_dian IN ('PENDIENTE','ENVIADO'))            AS pendientes,
        COALESCE(SUM(CASE WHEN estado_dian = 'APROBADO' THEN total_a_pagar END), 0) AS total_facturado,
        COALESCE(SUM(CASE WHEN estado_dian = 'APROBADO' THEN total_iva END), 0)     AS total_iva,
        COALESCE(AVG(CASE WHEN estado_dian = 'APROBADO' THEN total_a_pagar END), 0) AS ticket_promedio,
        SUM(estado_dian = 'APROBADO' AND email_enviado = 0)    AS emails_pendientes
       FROM facturas_electronicas
      WHERE fecha_emision BETWEEN ? AND ?`,
    [desde, hasta],
  );

  return {
    documentos: numero(fila?.documentos),
    aprobados: numero(fila?.aprobados),
    rechazados: numero(fila?.rechazados),
    contingencia: numero(fila?.contingencia),
    pendientes: numero(fila?.pendientes),
    totalFacturado: numero(fila?.total_facturado),
    totalIva: numero(fila?.total_iva),
    ticketPromedio: numero(fila?.ticket_promedio),
    emailsPendientes: numero(fila?.emails_pendientes),
  };
};

export interface PuntoSerie {
  fecha: string;
  documentos: number;
  aprobados: number;
  rechazados: number;
  total: number;
}

/** Serie diaria para el gráfico de área/barras del dashboard. */
export const serieDiaria = async (desde: string, hasta: string): Promise<PuntoSerie[]> => {
  const filas = await query<Record<string, unknown>>(
    `SELECT fecha_emision AS fecha,
            COUNT(*) AS documentos,
            SUM(estado_dian = 'APROBADO')  AS aprobados,
            SUM(estado_dian = 'RECHAZADO') AS rechazados,
            COALESCE(SUM(CASE WHEN estado_dian = 'APROBADO' THEN total_a_pagar END), 0) AS total
       FROM facturas_electronicas
      WHERE fecha_emision BETWEEN ? AND ?
      GROUP BY fecha_emision
      ORDER BY fecha_emision`,
    [desde, hasta],
  );

  return filas.map((f) => ({
    fecha: String(f.fecha),
    documentos: numero(f.documentos),
    aprobados: numero(f.aprobados),
    rechazados: numero(f.rechazados),
    total: numero(f.total),
  }));
};

export interface ConteoEstado { estado: EstadoDian; documentos: number; total: number }

export const porEstado = async (desde: string, hasta: string): Promise<ConteoEstado[]> => {
  const filas = await query<Record<string, unknown>>(
    `SELECT estado_dian AS estado, COUNT(*) AS documentos,
            COALESCE(SUM(total_a_pagar), 0) AS total
       FROM facturas_electronicas
      WHERE fecha_emision BETWEEN ? AND ?
      GROUP BY estado_dian`,
    [desde, hasta],
  );
  return filas.map((f) => ({
    estado: f.estado as EstadoDian,
    documentos: numero(f.documentos),
    total: numero(f.total),
  }));
};

export interface TopCliente {
  id: number | null;
  razonSocial: string;
  documento: string;
  documentos: number;
  total: number;
}

export const topClientes = async (
  desde: string, hasta: string, limite = 10,
): Promise<TopCliente[]> => {
  const filas = await query<Record<string, unknown>>(
    `SELECT adquiriente_id AS id, adquiriente_nombre AS razon_social,
            adquiriente_doc AS documento, COUNT(*) AS documentos,
            COALESCE(SUM(total_a_pagar), 0) AS total
       FROM facturas_electronicas
      WHERE fecha_emision BETWEEN ? AND ? AND estado_dian = 'APROBADO'
      GROUP BY adquiriente_id, adquiriente_nombre, adquiriente_doc
      ORDER BY total DESC
      LIMIT ${Math.max(1, Math.floor(limite))}`,
    [desde, hasta],
  );
  return filas.map((f) => ({
    id: f.id != null ? Number(f.id) : null,
    razonSocial: String(f.razon_social),
    documento: String(f.documento),
    documentos: numero(f.documentos),
    total: numero(f.total),
  }));
};

export interface MotivoRechazo { mensaje: string; veces: number }

/**
 * Motivos de rechazo más frecuentes. La DIAN devuelve varias reglas por
 * documento en un solo texto, así que se agrupa por el mensaje completo: sirve
 * para detectar el patrón dominante sin inventar un parseo frágil.
 */
export const motivosRechazo = async (
  desde: string, hasta: string, limite = 8,
): Promise<MotivoRechazo[]> => {
  const filas = await query<Record<string, unknown>>(
    `SELECT LEFT(COALESCE(mensaje_respuesta, 'Sin detalle'), 180) AS mensaje,
            COUNT(*) AS veces
       FROM facturas_electronicas
      WHERE fecha_emision BETWEEN ? AND ? AND estado_dian = 'RECHAZADO'
      GROUP BY mensaje
      ORDER BY veces DESC
      LIMIT ${Math.max(1, Math.floor(limite))}`,
    [desde, hasta],
  );
  return filas.map((f) => ({ mensaje: String(f.mensaje), veces: numero(f.veces) }));
};

export interface UsoResolucion {
  numeroResolucion: string;
  prefijo: string;
  tipoDocumento: string;
  desde: number;
  hasta: number;
  actual: number;
  restantes: number;
  porcentajeUso: number;
  fechaHasta: string;
  diasRestantes: number;
}

/** Consumo de los rangos de numeración: alerta temprana de agotamiento. */
export const usoResoluciones = async (): Promise<UsoResolucion[]> => {
  const filas = await query<Record<string, unknown>>(
    `SELECT numero_resolucion, prefijo, tipo_documento, rango_desde, rango_hasta,
            consecutivo_actual, fecha_hasta,
            DATEDIFF(fecha_hasta, CURDATE()) AS dias_restantes
       FROM resoluciones
      WHERE activa = 1
      ORDER BY tipo_documento, prefijo`,
  );

  return filas.map((f) => {
    const desde = numero(f.rango_desde);
    const hasta = numero(f.rango_hasta);
    const actual = numero(f.consecutivo_actual);
    const capacidad = Math.max(1, hasta - desde + 1);
    const usados = Math.max(0, actual - desde + 1);
    return {
      numeroResolucion: String(f.numero_resolucion),
      prefijo: String(f.prefijo),
      tipoDocumento: String(f.tipo_documento),
      desde,
      hasta,
      actual,
      restantes: Math.max(0, hasta - actual),
      porcentajeUso: Math.min(100, Math.round((usados / capacidad) * 1000) / 10),
      fechaHasta: String(f.fecha_hasta),
      diasRestantes: numero(f.dias_restantes),
    };
  });
};
