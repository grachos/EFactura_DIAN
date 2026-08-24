/**
 * Aplicación Express. Sólo cablea middlewares y rutas: la lógica vive en el
 * orquestador, los módulos y las consultas.
 */
import express from 'express';
import type { Express } from 'express';
import cors from 'cors';
import { config } from '../config/env.js';
import { logger } from '../core/logger.js';
import { mensajeDeError } from '../core/errors.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { requiereAuth } from './middlewares/auth.middleware.js';
import { router as authRouter } from './routes/auth.routes.js';
import { router as facturasRouter } from './routes/facturas.routes.js';
import { router as clientesRouter } from './routes/clientes.routes.js';
import { router as dashboardRouter } from './routes/dashboard.routes.js';
import { verificarConexion } from '../db/pool.js';
import { cargarCertificado } from '../services/signature/certificate.js';
import { hayChrome, localizarChrome } from '../services/output/pdf.service.js';
import * as facturas from '../db/queries/facturas.queries.js';

export const crearApp = (): Express => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(cors({
    origin: config.auth.corsOrigins,
    credentials: false,
    exposedHeaders: ['X-Motor-Representacion'],
  }));

  // Los documentos con muchos ítems superan con holgura el límite por defecto.
  app.use(express.json({ limit: '10mb' }));

  // Traza de cada petición con su duración.
  app.use((req, res, next) => {
    const inicio = Date.now();
    res.on('finish', () => {
      logger.info('HTTP', {
        metodo: req.method,
        ruta: req.originalUrl,
        status: res.statusCode,
        duracionMs: Date.now() - inicio,
        usuario: req.usuario?.email,
      });
    });
    next();
  });

  /** Sonda de salud: no exige token para que sirva a un balanceador. */
  app.get('/health', async (_req, res) => {
    const salud: Record<string, unknown> = {
      estado: 'ok',
      ambiente: config.dian.ambiente === '1' ? 'PRODUCCION' : 'HABILITACION',
      mysql: 'ok',
      certificado: 'ok',
      chrome: hayChrome() ? localizarChrome() : 'no disponible (fallback HTML)',
    };

    try {
      await verificarConexion();
    } catch (error) {
      salud.estado = 'degradado';
      salud.mysql = mensajeDeError(error);
    }

    try {
      const cert = await cargarCertificado();
      salud.certificadoVence = cert.notAfter.toISOString().slice(0, 10);
      salud.certificadoSujeto = cert.subjectName;
    } catch (error) {
      salud.estado = 'degradado';
      salud.certificado = mensajeDeError(error);
    }

    res.status(salud.estado === 'ok' ? 200 : 503).json(salud);
  });

  app.use('/api/auth', authRouter);
  app.use('/api/facturas', facturasRouter);
  app.use('/api/clientes', clientesRouter);
  app.use('/api/dashboard', dashboardRouter);

  /** GET /api/sistema — configuración visible para el panel. */
  app.get('/api/sistema', requiereAuth, async (_req, res, next) => {
    try {
      res.json({
        ambiente: config.dian.ambiente,
        ambienteNombre: config.dian.ambiente === '1' ? 'Producción' : 'Habilitación',
        emisor: {
          nit: config.emisor.nit,
          dv: config.emisor.dv,
          razonSocial: config.emisor.razonSocial,
          nombreComercial: config.emisor.nombreComercial,
          direccion: config.emisor.direccion,
          email: config.emisor.email,
          telefono: config.emisor.telefono,
        },
        capacidades: { pdf: hayChrome(), setPruebas: Boolean(config.dian.testSetId) },
        resoluciones: await facturas.listarResoluciones(),
      });
    } catch (error) {
      next(error);
    }
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
