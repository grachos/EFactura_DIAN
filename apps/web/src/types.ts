/**
 * Tipos compartidos con la API.
 *
 * Se mantienen a mano y no generados: la superficie es pequeña y así el panel
 * no depende del ciclo de build del backend. Los nombres de campo replican los
 * de la respuesta JSON (snake_case donde viene de MySQL).
 */

export type Rol = 'admin' | 'operador';

export type EstadoDian =
  | 'PENDIENTE' | 'ENVIADO' | 'APROBADO' | 'RECHAZADO' | 'CONTINGENCIA' | 'ERROR';

export type TipoDocumento = '01' | '02' | '03' | '91' | '92';

export interface Usuario {
  id: number;
  email: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  ultimoAcceso: string | null;
}

export interface RespuestaLogin {
  token: string;
  usuario: Usuario;
  expiraEn: string;
}

export interface FacturaResumen {
  id: number;
  tipo_documento: TipoDocumento;
  prefijo: string;
  consecutivo: number;
  numero_documento: string;
  cufe: string;
  tipo_codigo_unico: 'CUFE' | 'CUDE';
  adquiriente_id: number | null;
  adquiriente_doc: string;
  adquiriente_nombre: string;
  adquiriente_email: string | null;
  fecha_emision: string;
  hora_emision: string;
  fecha_vencimiento: string | null;
  moneda: string;
  subtotal: string | number;
  total_iva: string | number;
  total_impuestos: string | number;
  total_a_pagar: string | number;
  estado_dian: EstadoDian;
  codigo_respuesta: string | null;
  mensaje_respuesta: string | null;
  es_valida: number;
  en_contingencia: number;
  email_enviado: number;
  intentos_envio: number;
  qr_data: string | null;
  nombre_archivo_xml: string | null;
  creado_por_email: string | null;
  creado_en: string;
  actualizado_en: string;
}

export interface ItemFactura {
  id: number;
  linea: number;
  codigo: string | null;
  descripcion: string;
  cantidad: string | number;
  unidad_medida: string;
  valor_unitario: string | number;
  descuento: string | number;
  subtotal: string | number;
  porcentaje_iva: string | number;
  valor_iva: string | number;
  porcentaje_inc: string | number;
  valor_inc: string | number;
  total_linea: string | number;
}

export interface TransaccionDian {
  id: number;
  operacion: string;
  http_status: number | null;
  exitosa: number;
  duracion_ms: number | null;
  error_detalle: string | null;
  creado_en: string;
}

export interface FacturaDetalle extends FacturaResumen {
  total_descuentos: string | number;
  total_cargos: string | number;
  total_base_imponible: string | number;
  total_impoconsumo: string | number;
  total_ica: string | number;
  total_con_impuestos: string | number;
  total_anticipos: string | number;
  track_id: string | null;
  motivo_contingencia: string | null;
  cufe_referencia: string | null;
  codigo_correccion: string | null;
  razon_nota: string | null;
  cadenaCufe: string | null;
  tieneXml: boolean;
  tieneApplicationResponse: boolean;
  items: ItemFactura[];
  transacciones: TransaccionDian[];
}

export interface Pagina<T> {
  datos: T[];
  total: number;
  pagina: number;
  porPagina: number;
  paginas: number;
}

export interface Cliente {
  id: number;
  tipo_identificacion: string;
  numero_documento: string;
  digito_verificacion: string | null;
  razon_social: string;
  tipo_persona: string;
  regimen_fiscal: string;
  responsabilidades: string;
  direccion: string | null;
  municipio_dane: string | null;
  departamento_dane: string | null;
  pais: string;
  email: string | null;
  telefono: string | null;
  latitud: string | number | null;
  longitud: string | number | null;
  notas: string | null;
  activo: number;
  creado_en: string;
}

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

export interface Municipio {
  codigo_dane: string;
  nombre: string;
  departamento: string;
  departamento_nombre: string;
  latitud: string | number | null;
  longitud: string | number | null;
}

export interface ResumenDashboard {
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

export interface PuntoSerie {
  fecha: string;
  documentos: number;
  aprobados: number;
  rechazados: number;
  total: number;
}

export interface ConteoEstado { estado: EstadoDian; documentos: number; total: number }
export interface TopCliente {
  id: number | null; razonSocial: string; documento: string; documentos: number; total: number;
}
export interface MotivoRechazo { mensaje: string; veces: number }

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

export interface Dashboard {
  rango: { desde: string; hasta: string };
  resumen: ResumenDashboard;
  serie: PuntoSerie[];
  porEstado: ConteoEstado[];
  topClientes: TopCliente[];
  motivos: MotivoRechazo[];
  resoluciones: UsoResolucion[];
}

export interface Sistema {
  ambiente: '1' | '2';
  ambienteNombre: string;
  emisor: {
    nit: string; dv: string; razonSocial: string; nombreComercial: string;
    direccion: string; email: string; telefono: string;
  };
  capacidades: { pdf: boolean; setPruebas: boolean };
  resoluciones: Array<{
    id: number; numero_resolucion: string; prefijo: string;
    rango_desde: number; rango_hasta: number; consecutivo_actual: number;
    clave_tecnica: string | null; fecha_desde: string; fecha_hasta: string;
    tipo_documento: string; activa: number;
  }>;
}

export interface Salud {
  estado: string;
  ambiente: string;
  mysql: string;
  certificado: string;
  chrome: string;
  certificadoVence?: string;
  certificadoSujeto?: string;
}

// ─── Formularios de emisión ─────────────────────────────────────────────────

export interface ItemFormulario {
  codigo: string;
  descripcion: string;
  cantidad: number;
  unidadMedida: string;
  valorUnitario: number;
  descuento: number;
  porcentajeIva: number;
  porcentajeInc: number;
}

export interface AdquirienteFormulario {
  tipoIdentificacion: string;
  numeroDocumento: string;
  digitoVerificacion: string;
  razonSocial: string;
  tipoPersona: string;
  regimenFiscal: string;
  responsabilidades: string;
  direccion: string;
  municipio: string;
  departamento: string;
  pais: string;
  email: string;
  telefono: string;
}

export interface ResultadoEmision {
  id: number;
  numeroDocumento: string;
  tipoDocumento: TipoDocumento;
  cufe: string;
  tipoCodigoUnico: 'CUFE' | 'CUDE';
  estado: EstadoDian;
  codigoRespuesta: string | null;
  mensaje: string | null;
  errores: string[];
  qr: string;
  duracionMs: number;
  notificacion: unknown;
}

export interface EventoAuditoria {
  id: number;
  usuario_email: string | null;
  accion: string;
  entidad: string | null;
  entidad_id: string | null;
  detalle: string | null;
  ip: string | null;
  creado_en: string;
}
