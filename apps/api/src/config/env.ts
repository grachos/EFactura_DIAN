/**
 * Carga y validación de configuración. Falla rápido: si falta una variable
 * crítica, el proceso no debe arrancar (evita emitir documentos inválidos).
 */
import 'dotenv/config';
import path from 'node:path';

const req = (key: string, fallback?: string): string => {
  const value = process.env[key] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`[config] Variable de entorno obligatoria ausente: ${key}`);
  }
  return value;
};

function opt(key: string): string | null;
function opt<T extends string | number>(key: string, fallback: T): string | T;
function opt(key: string, fallback: unknown = null): unknown {
  return process.env[key] ?? fallback;
}

export const config = Object.freeze({
  env: opt('NODE_ENV', 'development'),
  port: Number(opt('PORT', 3000)),

  db: {
    host: req('DB_HOST', '127.0.0.1'),
    port: Number(opt('DB_PORT', 3306)),
    user: req('DB_USER'),
    password: opt('DB_PASSWORD', ''),
    database: req('DB_NAME'),
    connectionLimit: Number(opt('DB_POOL_LIMIT', 10)),
  },

  dian: {
    /** 1 = Producción, 2 = Habilitación (ProfileExecutionID del Anexo Técnico) */
    ambiente: String(req('DIAN_AMBIENTE', '2')),
    testSetId: opt('DIAN_TEST_SET_ID', ''),
    softwareId: req('DIAN_SOFTWARE_ID'),
    softwarePin: req('DIAN_SOFTWARE_PIN'),
    timeoutMs: Number(opt('DIAN_TIMEOUT_MS', 120000)),
  },

  emisor: {
    nit: req('EMISOR_NIT'),
    dv: req('EMISOR_DV'),
    razonSocial: req('EMISOR_RAZON_SOCIAL'),
    nombreComercial: opt('EMISOR_NOMBRE_COMERCIAL', process.env.EMISOR_RAZON_SOCIAL ?? ''),
    tipoPersona: opt('EMISOR_TIPO_PERSONA', '1'),
    regimenFiscal: opt('EMISOR_REGIMEN', '48'),
    responsabilidades: opt('EMISOR_RESPONSABILIDADES', 'O-13'),
    matricula: opt('EMISOR_MATRICULA', '0000000'),
    direccion: req('EMISOR_DIRECCION'),
    municipio: req('EMISOR_MUNICIPIO'),
    departamento: req('EMISOR_DEPARTAMENTO'),
    pais: opt('EMISOR_PAIS', 'CO'),
    email: req('EMISOR_EMAIL'),
    telefono: opt('EMISOR_TELEFONO', ''),
  },

  /** Ruta explícita al Chrome del sistema para puppeteer-core. */
  chromePath: opt('CHROME_PATH'),

  cert: {
    path: path.resolve(req('CERT_PATH')),
    password: req('CERT_PASSWORD'),
  },

  smtp: {
    host: opt('SMTP_HOST'),
    port: Number(opt('SMTP_PORT', 587)),
    secure: opt('SMTP_SECURE', 'false') === 'true',
    user: opt('SMTP_USER'),
    password: opt('SMTP_PASSWORD'),
    from: opt('SMTP_FROM', process.env.EMISOR_EMAIL ?? ''),
  },

  storage: path.resolve(opt('STORAGE_PATH', './storage')),

  auth: {
    jwtSecret: req('JWT_SECRET'),
    /** Vigencia del token de staff. */
    jwtExpiresIn: opt('JWT_EXPIRES_IN', '8h'),
    /** Orígenes permitidos por CORS, separados por coma. */
    corsOrigins: opt('CORS_ORIGINS', 'http://localhost:5173')
      .split(',').map((o) => o.trim()).filter(Boolean),
    maxIntentosLogin: Number(opt('AUTH_MAX_INTENTOS', 5)),
    bloqueoMinutos: Number(opt('AUTH_BLOQUEO_MINUTOS', 15)),
  },
});

export const esProduccion = () => config.dian.ambiente === '1';
