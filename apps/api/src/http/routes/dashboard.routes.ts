/**
 * Métricas del panel. Todo el agregado se hace en SQL (ver
 * `db/queries/dashboard.queries.ts`); aquí sólo se resuelve el rango.
 */
import { Router } from 'express';
import { asyncHandler } from '../middlewares/errorHandler.js';
import { requiereAuth } from '../middlewares/auth.middleware.js';
import { rangoFechasSchema } from '../schemas.js';
import { fechaDian, sumarDias } from '../../utils/datetime.js';
import * as metricas from '../../db/queries/dashboard.queries.js';

export const router = Router();

router.use(requiereAuth);

/** Rango por defecto: últimos 30 días en hora legal colombiana. */
const resolverRango = (query: unknown): { desde: string; hasta: string } => {
  const { desde, hasta } = rangoFechasSchema.parse(query);
  const fin = hasta ?? fechaDian();
  return { desde: desde ?? sumarDias(fin, -29), hasta: fin };
};

/** GET /api/dashboard — todo lo que pinta el panel en una sola llamada. */
router.get('/', asyncHandler(async (req, res) => {
  const { desde, hasta } = resolverRango(req.query);

  // En paralelo: son consultas independientes contra el mismo pool.
  const [resumen, serie, porEstado, topClientes, motivos, resoluciones] = await Promise.all([
    metricas.resumen(desde, hasta),
    metricas.serieDiaria(desde, hasta),
    metricas.porEstado(desde, hasta),
    metricas.topClientes(desde, hasta, 8),
    metricas.motivosRechazo(desde, hasta, 6),
    metricas.usoResoluciones(),
  ]);

  res.json({ rango: { desde, hasta }, resumen, serie, porEstado, topClientes, motivos, resoluciones });
}));

/** GET /api/dashboard/serie — sólo la serie diaria (para refrescos ligeros). */
router.get('/serie', asyncHandler(async (req, res) => {
  const { desde, hasta } = resolverRango(req.query);
  res.json(await metricas.serieDiaria(desde, hasta));
}));

/** GET /api/dashboard/resoluciones — consumo de los rangos de numeración. */
router.get('/resoluciones', asyncHandler(async (_req, res) => {
  res.json(await metricas.usoResoluciones());
}));
