/**
 * Jerarquía de errores del dominio. Permite distinguir en el orquestador
 * entre fallos recuperables (red/DIAN caída -> contingencia) y fallos de
 * datos (rechazo definitivo).
 */

export interface AppErrorOptions {
  code?: string;
  status?: number;
  details?: unknown;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, options: AppErrorOptions = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options.code ?? 'APP_ERROR';
    this.status = options.status ?? 500;
    this.details = options.details ?? null;
    Error.captureStackTrace?.(this, new.target);
  }

  toJSON(): Record<string, unknown> {
    return { error: this.code, message: this.message, details: this.details };
  }
}

/** Datos de entrada inválidos antes de generar el XML. */
export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, { code: 'VALIDATION_ERROR', status: 422, details });
  }
}

/** Credenciales inválidas o token ausente/expirado. */
export class AuthError extends AppError {
  constructor(message = 'No autenticado.', details?: unknown) {
    super(message, { code: 'AUTH_ERROR', status: 401, details });
  }
}

/** Autenticado pero sin permisos para la operación. */
export class ForbiddenError extends AppError {
  constructor(message = 'No autorizado para esta operación.', details?: unknown) {
    super(message, { code: 'FORBIDDEN', status: 403, details });
  }
}

/** Recurso inexistente. */
export class NotFoundError extends AppError {
  constructor(message = 'Recurso no encontrado.') {
    super(message, { code: 'NOT_FOUND', status: 404 });
  }
}

/** Problema al construir, serializar o validar el XML UBL. */
export class XmlBuildError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, { code: 'XML_BUILD_ERROR', status: 500, cause });
  }
}

/** Problema con el certificado o el proceso de firma XAdES. */
export class SignatureError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, { code: 'SIGNATURE_ERROR', status: 500, cause });
  }
}

/**
 * Fallo de transporte hacia la DIAN (timeout, DNS, 5xx, SOAP Fault).
 * `recuperable = true` habilita el flujo de contingencia y reintento.
 */
export class DianTransportError extends AppError {
  readonly recuperable: boolean;
  readonly httpStatus: number | null;

  constructor(
    message: string,
    options: { cause?: unknown; recuperable?: boolean; httpStatus?: number | null } = {},
  ) {
    super(message, { code: 'DIAN_TRANSPORT_ERROR', status: 502, cause: options.cause });
    this.recuperable = options.recuperable ?? true;
    this.httpStatus = options.httpStatus ?? null;
  }
}

/** La DIAN respondió pero rechazó el documento (IsValid = false). */
export class DianRejectionError extends AppError {
  readonly statusCode: string | null;
  readonly errores: string[];

  constructor(message: string, options: { statusCode?: string | null; errores?: string[] } = {}) {
    super(message, {
      code: 'DIAN_REJECTION',
      status: 422,
      details: { statusCode: options.statusCode ?? null, errores: options.errores ?? [] },
    });
    this.statusCode = options.statusCode ?? null;
    this.errores = options.errores ?? [];
  }
}

/** Fallo generando la representación gráfica o enviando el correo. */
export class DeliveryError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, { code: 'DELIVERY_ERROR', status: 500, cause });
  }
}

/** Normaliza un `unknown` de catch a Error. */
export const comoError = (valor: unknown): Error =>
  valor instanceof Error ? valor : new Error(String(valor));

/** Mensaje seguro de un `unknown` de catch. */
export const mensajeDeError = (valor: unknown): string =>
  valor instanceof Error ? valor.message : String(valor);
