/**
 * Rutas de autenticación y gestión de usuarios.
 * Todo lo que toca usuarios distintos del propio exige rol `admin`.
 */
import { Router } from 'express';
import { asyncHandler } from '../middlewares/errorHandler.js';
import { requiereAuth, requiereRol, ipDe } from '../middlewares/auth.middleware.js';
import {
  loginSchema, crearUsuarioSchema, actualizarUsuarioSchema,
  cambiarPasswordSchema, restablecerPasswordSchema, idParamSchema,
} from '../schemas.js';
import {
  login, crearUsuario, cambiarPasswordPropia, restablecerPassword,
} from '../../modules/auth/auth.service.js';
import * as usuarios from '../../db/queries/usuarios.queries.js';
import { NotFoundError, ValidationError } from '../../core/errors.js';

export const router = Router();

/** POST /api/auth/login — devuelve el JWT de staff. */
router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  res.json(await login(email, password, ipDe(req)));
}));

/** GET /api/auth/yo — perfil del usuario del token. */
router.get('/yo', requiereAuth, asyncHandler(async (req, res) => {
  const fila = await usuarios.obtenerPorId(req.usuario!.id);
  if (!fila) throw new NotFoundError('El usuario del token ya no existe.');
  res.json(usuarios.aPublico(fila));
}));

/** POST /api/auth/cambiar-password — cambio de la contraseña propia. */
router.post('/cambiar-password', requiereAuth, asyncHandler(async (req, res) => {
  const { passwordActual, passwordNueva } = cambiarPasswordSchema.parse(req.body);
  await cambiarPasswordPropia(req.usuario!.id, passwordActual, passwordNueva);
  res.json({ ok: true, mensaje: 'Contraseña actualizada.' });
}));

// ─── Administración de usuarios (sólo admin) ────────────────────────────────

router.get('/usuarios', requiereAuth, requiereRol('admin'), asyncHandler(async (_req, res) => {
  res.json((await usuarios.listar()).map(usuarios.aPublico));
}));

router.post('/usuarios', requiereAuth, requiereRol('admin'), asyncHandler(async (req, res) => {
  const datos = crearUsuarioSchema.parse(req.body);
  const creado = await crearUsuario(datos);
  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'CREAR_USUARIO', entidad: 'usuario', entidadId: creado.id,
    detalle: `${creado.email} (${creado.rol})`, ip: ipDe(req),
  });
  res.status(201).json(creado);
}));

router.patch('/usuarios/:id', requiereAuth, requiereRol('admin'), asyncHandler(async (req, res) => {
  const { id } = idParamSchema.parse(req.params);
  const cambios = actualizarUsuarioSchema.parse(req.body);

  // Un admin no puede desactivarse ni degradarse a sí mismo: dejaría el
  // sistema sin administrador accesible.
  if (id === req.usuario!.id && (cambios.activo === false || cambios.rol === 'operador')) {
    throw new ValidationError('No puede desactivar ni cambiar su propio rol de administrador.');
  }

  await usuarios.actualizar(id, cambios);
  const actualizado = await usuarios.obtenerPorId(id);
  if (!actualizado) throw new NotFoundError(`No existe el usuario ${id}.`);

  await usuarios.registrarAuditoria({
    usuarioId: req.usuario!.id, usuarioEmail: req.usuario!.email,
    accion: 'ACTUALIZAR_USUARIO', entidad: 'usuario', entidadId: id,
    detalle: JSON.stringify(cambios), ip: ipDe(req),
  });
  res.json(usuarios.aPublico(actualizado));
}));

router.post('/usuarios/:id/restablecer-password', requiereAuth, requiereRol('admin'),
  asyncHandler(async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { passwordNueva } = restablecerPasswordSchema.parse(req.body);
    await restablecerPassword(id, passwordNueva, req.usuario!.email);
    res.json({ ok: true, mensaje: 'Contraseña restablecida.' });
  }));

/** GET /api/auth/auditoria — bitácora de acciones del personal. */
router.get('/auditoria', requiereAuth, requiereRol('admin'), asyncHandler(async (req, res) => {
  const limite = Math.min(500, Number(req.query.limite) || 100);
  res.json(await usuarios.listarAuditoria(limite));
}));
