/**
 * Esquemas Zod de la frontera HTTP.
 *
 * Rechazar aquí es barato; que la DIAN rechace el documento consume un
 * consecutivo y obliga a emitir una nota de ajuste.
 */
import { z } from 'zod';

// ─── Autenticación ──────────────────────────────────────────────────────────

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Correo inválido'),
  password: z.string().min(1, 'La contraseña es obligatoria'),
});

const passwordSchema = z.string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres')
  .regex(/[a-zA-Z]/, 'Debe contener al menos una letra')
  .regex(/[0-9]/, 'Debe contener al menos un número');

export const crearUsuarioSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  nombre: z.string().trim().min(2).max(150),
  password: passwordSchema,
  rol: z.enum(['admin', 'operador']).default('operador'),
});

export const actualizarUsuarioSchema = z.object({
  nombre: z.string().trim().min(2).max(150).optional(),
  rol: z.enum(['admin', 'operador']).optional(),
  activo: z.boolean().optional(),
});

export const cambiarPasswordSchema = z.object({
  passwordActual: z.string().min(1),
  passwordNueva: passwordSchema,
});

export const restablecerPasswordSchema = z.object({
  passwordNueva: passwordSchema,
});

// ─── Documentos electrónicos ────────────────────────────────────────────────

const identificacion = z.string().trim().min(5).max(20).regex(/^[0-9]+$/, {
  message: 'El número de identificación debe contener sólo dígitos (sin puntos ni DV).',
});

export const adquirienteSchema = z.object({
  /** Catálogo 3 DIAN: 31=NIT, 13=Cédula, 22=Cédula extranjería… */
  tipoIdentificacion: z.enum(['11', '12', '13', '21', '22', '31', '41', '42', '47', '50', '91'])
    .default('31'),
  numeroDocumento: identificacion,
  digitoVerificacion: z.string().regex(/^[0-9]$/).optional().nullable(),
  razonSocial: z.string().trim().min(1).max(255),
  tipoPersona: z.enum(['1', '2']).default('2'),
  regimenFiscal: z.enum(['48', '49']).default('49'),
  responsabilidades: z.string().trim().default('R-99-PN'),
  direccion: z.string().trim().max(255).optional().nullable(),
  municipio: z.string().regex(/^[0-9]{5}$/, 'Código DANE de municipio de 5 dígitos').optional().nullable(),
  municipioNombre: z.string().trim().optional().nullable(),
  departamento: z.string().regex(/^[0-9]{2}$/).optional().nullable(),
  departamentoNombre: z.string().trim().optional().nullable(),
  pais: z.string().length(2).default('CO'),
  email: z.string().email('Correo del adquiriente inválido').optional().nullable(),
  telefono: z.string().trim().max(40).optional().nullable(),
}).superRefine((v, ctx) => {
  if (v.tipoIdentificacion === '31' && !v.digitoVerificacion) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['digitoVerificacion'],
      message: 'El dígito de verificación es obligatorio cuando la identificación es NIT (31).',
    });
  }
});

export const itemSchema = z.object({
  codigo: z.string().trim().max(60).optional().nullable(),
  descripcion: z.string().trim().min(1).max(500),
  cantidad: z.coerce.number().positive('La cantidad debe ser mayor a cero'),
  /** UNECE Rec. 20: 94=unidad, HUR=hora, KGM=kilogramo… */
  unidadMedida: z.string().trim().max(10).default('94'),
  valorUnitario: z.coerce.number().nonnegative(),
  descuento: z.coerce.number().nonnegative().default(0),
  porcentajeIva: z.coerce.number().min(0).max(100).default(0),
  porcentajeInc: z.coerce.number().min(0).max(100).default(0),
  exento: z.boolean().default(false),
  codigoProducto: z.string().trim().max(60).optional().nullable(),
  tipoCodigoProducto: z.string().trim().max(5).default('999'),
});

const pagoSchema = z.object({
  /** Catálogo 9: 1 = Contado, 2 = Crédito */
  formaPago: z.enum(['1', '2']).default('1'),
  /** Catálogo 10 (UNCL4461): 10 efectivo, 31 transferencia, 47 débito, 48 crédito… */
  medioPago: z.string().trim().max(3).default('10'),
  diasPlazo: z.coerce.number().int().min(0).max(3650).optional(),
  referencia: z.string().trim().max(60).optional().nullable(),
});

const baseDocumento = {
  prefijo: z.string().trim().max(10).optional().nullable(),
  fechaEmision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  horaEmision: z.string().regex(/^\d{2}:\d{2}:\d{2}-05:00$/).optional(),
  fechaVencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  moneda: z.string().length(3).default('COP'),
  adquiriente: adquirienteSchema,
  items: z.array(itemSchema).min(1, 'El documento debe tener al menos un ítem'),
  descuentosGlobales: z.coerce.number().nonnegative().default(0),
  cargosGlobales: z.coerce.number().nonnegative().default(0),
  anticipos: z.coerce.number().nonnegative().default(0),
  totalIca: z.coerce.number().nonnegative().default(0),
  notas: z.array(z.string().trim().max(500)).max(10).optional(),
  notificar: z.boolean().default(true),
  /** Envía con SendTestSetAsync (Anexo Técnico §7.9) para el set de pruebas de habilitación. */
  modoPrueba: z.boolean().default(false),
};

export const facturaSchema = z.object({
  ...baseDocumento,
  /** Catálogo 11 (tipo de operación): 10 estándar, 09 AIU, 11 mandatos… */
  tipoOperacion: z.string().trim().max(2).default('10'),
  pago: pagoSchema.default({ formaPago: '1', medioPago: '10' }),
});

const referenciaSchema = z.object({
  numeroDocumento: z.string().trim().min(1),
  cufe: z.string().trim().length(96, 'El CUFE referenciado debe tener 96 caracteres'),
  fechaEmision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** Catálogo 2 DIAN (nota crédito). */
const CORRECCION_NC = ['1', '2', '3', '4', '5', '6'] as const;
/** Catálogo 3 DIAN (nota débito). */
const CORRECCION_ND = ['1', '2', '3', '4'] as const;

export const notaCreditoSchema = z.object({
  ...baseDocumento,
  referenciaId: z.coerce.number().int().positive().optional(),
  referencia: referenciaSchema.optional(),
  codigoCorreccion: z.enum(CORRECCION_NC),
  razonNota: z.string().trim().min(1).max(255),
}).refine((v) => v.referenciaId || v.referencia, {
  message: 'Indique referenciaId o el bloque referencia con el CUFE afectado.',
  path: ['referenciaId'],
});

export const notaDebitoSchema = z.object({
  ...baseDocumento,
  referenciaId: z.coerce.number().int().positive().optional(),
  referencia: referenciaSchema.optional(),
  codigoCorreccion: z.enum(CORRECCION_ND),
  razonNota: z.string().trim().min(1).max(255),
}).refine((v) => v.referenciaId || v.referencia, {
  message: 'Indique referenciaId o el bloque referencia con el CUFE afectado.',
  path: ['referenciaId'],
});

// ─── Consultas ──────────────────────────────────────────────────────────────

export const filtroFacturasSchema = z.object({
  estado: z.enum(['PENDIENTE', 'ENVIADO', 'APROBADO', 'RECHAZADO', 'CONTINGENCIA', 'ERROR']).optional(),
  tipoDocumento: z.enum(['01', '02', '03', '91', '92']).optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  busqueda: z.string().trim().max(120).optional(),
  adquirienteId: z.coerce.number().int().positive().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});

export const rangoFechasSchema = z.object({
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const filtroClientesSchema = z.object({
  busqueda: z.string().trim().max(120).optional(),
  soloActivos: z.coerce.boolean().default(true),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(25),
});

export const clienteSchema = adquirienteSchema;

export const idParamSchema = z.object({
  id: z.coerce.number().int().positive('El identificador debe ser un entero positivo'),
});

export type EntradaFactura = z.infer<typeof facturaSchema>;
export type EntradaNotaCredito = z.infer<typeof notaCreditoSchema>;
export type EntradaNotaDebito = z.infer<typeof notaDebitoSchema>;
