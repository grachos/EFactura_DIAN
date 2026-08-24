/**
 * Tipos del dominio de facturación electrónica.
 *
 * Las filas de MySQL usan snake_case (tal cual vienen de la base) y los
 * objetos de dominio camelCase. La frontera entre ambos son los módulos de
 * consulta en `db/queries/`.
 */

export type TipoDocumento = '01' | '02' | '03' | '91' | '92';
export type TipoCodigoUnico = 'CUFE' | 'CUDE';
export type EstadoDian =
  | 'PENDIENTE' | 'ENVIADO' | 'APROBADO' | 'RECHAZADO' | 'CONTINGENCIA' | 'ERROR';
export type Ambiente = '1' | '2';
export type Rol = 'admin' | 'operador';

/** Parte tributaria: emisor o adquiriente, en el shape que consume el XML. */
export interface Parte {
  tipoIdentificacion: string;
  numeroDocumento: string;
  digitoVerificacion?: string | null;
  razonSocial: string;
  nombreComercial?: string | null;
  tipoPersona: string;
  regimenFiscal: string;
  responsabilidades: string;
  matricula?: string | null;
  prefijo?: string | null;
  contacto?: string | null;
  direccion?: string | null;
  municipio?: string | null;
  municipioNombre?: string | null;
  departamento?: string | null;
  departamentoNombre?: string | null;
  pais?: string | null;
  paisNombre?: string | null;
  email?: string | null;
  telefono?: string | null;
  /** Sólo el emisor: se usan en sts:SoftwareProvider. */
  nit?: string;
  dv?: string;
}

/** Emisor con NIT y DV garantizados (los exige sts:SoftwareProvider). */
export type EmisorCompleto = Parte & { nit: string; dv: string };

/** Ítem tal como entra por la API, antes de calcular. */
export interface ItemEntrada {
  codigo?: string | null;
  descripcion: string;
  cantidad: number;
  unidadMedida?: string;
  valorUnitario: number;
  descuento?: number;
  porcentajeIva?: number;
  porcentajeInc?: number;
  exento?: boolean;
  codigoProducto?: string | null;
  tipoCodigoProducto?: string;
  razonDescuento?: string;
}

/** Línea ya calculada y normalizada. */
export interface LineaCalculada {
  codigo: string | null;
  descripcion: string;
  cantidad: number;
  unidadMedida: string;
  valorUnitario: number;
  descuento: number;
  subtotal: number;
  porcentajeIva: number;
  valorIva: number;
  porcentajeInc: number;
  valorInc: number;
  totalLinea: number;
  codigoProducto: string | null;
  tipoCodigoProducto: string;
  exento: boolean;
  razonDescuento?: string;
}

export interface GrupoImpuesto {
  porcentaje: number;
  base: number;
  valor: number;
}

export interface ImpuestosAgrupados {
  iva: GrupoImpuesto[];
  inc: GrupoImpuesto[];
}

export interface Totales {
  lineas: LineaCalculada[];
  impuestos: ImpuestosAgrupados;
  subtotal: number;
  totalDescuentosLinea: number;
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
}

export interface DatosPago {
  formaPago?: '1' | '2';
  medioPago?: string;
  diasPlazo?: number;
  referencia?: string | null;
}

export interface ReferenciaDocumento {
  id?: number | null;
  numeroDocumento: string;
  cufe: string;
  fechaEmision: string;
}

/** Payload de emisión ya validado por Zod. */
export interface EntradaDocumento {
  tipoDocumento?: TipoDocumento;
  prefijo?: string | null;
  fechaEmision?: string;
  horaEmision?: string;
  fechaVencimiento?: string | null;
  moneda?: string;
  adquiriente: Parte;
  items: ItemEntrada[];
  descuentosGlobales?: number;
  cargosGlobales?: number;
  anticipos?: number;
  totalIca?: number;
  notas?: string[];
  notificar?: boolean;
  tipoOperacion?: string;
  pago?: DatosPago;
  referencia?: ReferenciaDocumento | null;
  referenciaId?: number;
  codigoCorreccion?: string;
  razonNota?: string;
  razonDescuentoGlobal?: string;
  razonCargoGlobal?: string;
  periodo?: { desde: string; hasta: string };
}

/** Fila de `resoluciones`. */
export interface ResolucionRow {
  id: number;
  numero_resolucion: string;
  prefijo: string;
  rango_desde: number;
  rango_hasta: number;
  consecutivo_actual: number;
  clave_tecnica: string | null;
  fecha_desde: string;
  fecha_hasta: string;
  tipo_documento: string;
  activa: number;
  creado_en?: string;
}

/** Fila de `facturas_electronicas`. */
export interface FacturaRow {
  id: number;
  tipo_documento: TipoDocumento;
  prefijo: string;
  consecutivo: number;
  numero_documento: string;
  resolucion_id: number | null;
  cufe: string;
  tipo_codigo_unico: TipoCodigoUnico;
  cadena_cufe: string | null;
  codigo_seguridad_sw: string | null;
  qr_data: string | null;
  emisor_nit: string;
  adquiriente_id: number | null;
  adquiriente_doc: string;
  adquiriente_nombre: string;
  adquiriente_email: string | null;
  fecha_emision: string;
  hora_emision: string;
  fecha_vencimiento: string | null;
  moneda: string;
  subtotal: string | number;
  total_descuentos: string | number;
  total_cargos: string | number;
  total_base_imponible: string | number;
  total_iva: string | number;
  total_impoconsumo: string | number;
  total_ica: string | number;
  total_impuestos: string | number;
  total_con_impuestos: string | number;
  total_anticipos: string | number;
  total_a_pagar: string | number;
  estado_dian: EstadoDian;
  codigo_respuesta: string | null;
  mensaje_respuesta: string | null;
  track_id: string | null;
  es_valida: number;
  fecha_envio_dian: string | null;
  fecha_respuesta_dian: string | null;
  intentos_envio: number;
  en_contingencia: number;
  motivo_contingencia: string | null;
  xml_generado: string | null;
  xml_respuesta_dian: string | null;
  nombre_archivo_xml: string | null;
  email_enviado: number;
  fecha_email: string | null;
  error_email: string | null;
  documento_referencia_id: number | null;
  cufe_referencia: string | null;
  codigo_correccion: string | null;
  razon_nota: string | null;
  creado_por_id?: number | null;
  creado_por_email?: string | null;
  creado_en: string;
  actualizado_en: string;
}

/** Fila de `facturas_items`. */
export interface ItemRow {
  id: number;
  factura_id: number;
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

/** Fila de `adquirientes`. */
export interface AdquirienteRow {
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

/** Fila de `usuarios` (sin exponer nunca `password_hash` fuera del módulo auth). */
export interface UsuarioRow {
  id: number;
  email: string;
  nombre: string;
  password_hash: string;
  rol: Rol;
  activo: number;
  ultimo_acceso: string | null;
  intentos_fallidos: number;
  bloqueado_hasta: string | null;
  creado_en: string;
  actualizado_en: string;
}

export interface UsuarioPublico {
  id: number;
  email: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  ultimoAcceso: string | null;
}

/** Claims del JWT de staff. */
export interface JwtClaims {
  sub: string;
  email: string;
  nombre: string;
  rol: Rol;
  iat?: number;
  exp?: number;
}

/** Respuesta parseada del Web Service de la DIAN. */
export interface RespuestaDian {
  esValida: boolean;
  aprobado: boolean;
  estado: EstadoDian;
  codigo: string | null;
  descripcion: string | null;
  mensaje: string | null;
  errores: string[];
  cufe: string | null;
  nombreArchivo: string | null;
  applicationResponseBase64: string | null;
  applicationResponse: string | null;
  trackId: string | null;
  contingencia?: boolean;
}

/** Certificado PKCS#12 ya abierto. */
export interface CertificadoCargado {
  privateKeyPem: string;
  privateKey: import('node:crypto').KeyObject;
  certificatePem: string;
  certificateDerBase64: string;
  cadenaDer: string[];
  issuerName: string;
  subjectName: string;
  serialNumber: string;
  digestSha256Base64: string;
  notBefore: Date;
  notAfter: Date;
}

/** Resultado de la emisión completa. */
export interface ResultadoEmision {
  id: number;
  numeroDocumento: string;
  tipoDocumento: TipoDocumento;
  cufe: string;
  tipoCodigoUnico: TipoCodigoUnico;
  estado: EstadoDian;
  codigoRespuesta: string | null;
  mensaje: string | null;
  errores: string[];
  qr: string;
  duracionMs: number;
  notificacion: unknown;
}
