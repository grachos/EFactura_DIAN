/**
 * Rutas de adquirientes (clientes) y catálogo de municipios.
 * El mapa de cobertura consume `/api/clientes/mapa`.
 */
import { Router } from 'express';
import { asyncHandler } from '../middlewares/errorHandler.js';
import { requiereAuth, requiereRol, ipDe } from '../middlewares/auth.middleware.js';
import { filtroClientesSchema, clienteSchema, idParamSchema, rangoFechasSchema } from '../schemas.js';
import { NotFoundError } from '../../core/errors.js';
import * as clientes from '../../db/queries/clientes.queries.js';
import * as usuarios from '../../db/queries/usuarios.queries.js';

export const router = Router();

router.use(requiereAuth);

/** GET /api/clientes — listado paginado. */
router.get('/', asyncHandler(async (req, res) => {
  res.json(await clientes.listar(filtroClientesSchema.parse(req.query)));
}));

/**
 * GET /api/clientes/mapa — puntos geolocalizados para React-Leaflet.
 * Las coordenadas provienen del catálogo DANE por código de municipio.
 */
router.get('/mapa', asyncHandler(async (req, res) => {
  const { desde, hasta } = rangoFechasSchema.parse(req.query);
  res.json(await clientes.puntosMapa(desde, hasta));
}));

/** GET /api/clientes/municipios — catálogo DANE con coordenadas. */
router.get('/municipios', asyncHandler(async (_req, res) => {
  res.json(await clientes.listarMunicipios());
}));

/** GET /api/clientes/:id */
router.get('/:id', asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  const cliente = await clientes.obtenerPorId(id);
  if (!cliente) throw new NotFoundError(`No existe el cliente ${id}.`);
  res.json(cliente);
}));

/** POST /api/clientes — alta o actualización por identificación. */
router.post('/', requiereRol('admin', 'operador'), asyncHandler(async (req, res) => {
  const datos = clienteSchema.parse(req.body);
  const geo = await clientes.coordenadasDeMunicipio(datos.municipio);
  const id = await clientes.upsertAdquiriente({ ...datos, ...geo });

  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'GUARDAR_CLIENTE', entidad: 'adquiriente', entidadId: id,
    detalle: datos.razonSocial, ip: ipDe(req),
  });

  res.status(201).json(await clientes.obtenerPorId(id));
}));

/** DELETE /api/clientes/:id — desactivación lógica (nunca se borra). */
router.delete('/:id', requiereRol('admin'), asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await clientes.desactivar(id);
  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'DESACTIVAR_CLIENTE', entidad: 'adquiriente', entidadId: id, ip: ipDe(req),
  });
  res.json({ ok: true });
}));

/** POST /api/clientes/:id/activar */
router.post('/:id/activar', requiereRol('admin'), asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  await clientes.activar(id);
  res.json({ ok: true });
}));
