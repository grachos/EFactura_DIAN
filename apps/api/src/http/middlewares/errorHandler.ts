/**
 * Manejo centralizado de errores HTTP. Traduce la jerarquía de `core/errors`
 * a códigos de estado y no filtra detalles internos en producción.
 */
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import { config } from '../../config/env.js';

/** Envuelve un handler async para que sus rechazos lleguen a `errorHandler`. */
export const asyncHandler = (
  fn: (...args: Parameters<RequestHandler>) => Promise<unknown>,
): RequestHandler => (req, res, next) => {
  fn(req, res, next).catch(next);
};

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `Ruta no encontrada: ${req.method} ${req.path}`,
  });
};

/** Convierte los issues de Zod al formato de la API. */
export const formatearZod = (error: ZodError): Array<{ campo: string; mensaje: string }> =>
  error.issues.map((i) => ({ campo: i.path.join('.') || '(raíz)', mensaje: i.message }));

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(422).json({
      error: 'VALIDATION_ERROR',
      message: 'La solicitud no pasó la validación de entrada.',
      details: formatearZod(error),
    });
    return;
  }

  const esConocido = error instanceof AppError;
  const status = esConocido ? error.status : 500;

  if (status >= 500) {
    logger.error('Error no controlado en la API', error);
  } else {
    logger.warn('Solicitud rechazada', {
      ruta: req.path,
      code: esConocido ? error.code : undefined,
      message: (error as Error).message,
    });
  }

  res.status(status).json({
    error: esConocido ? error.code : 'INTERNAL_ERROR',
    message: esConocido || config.env !== 'production'
      ? (error as Error).message
      : 'Error interno del servidor.',
    ...(esConocido && error.details ? { details: error.details } : {}),
  });
};
