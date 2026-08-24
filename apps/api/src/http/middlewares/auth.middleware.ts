/**
 * Middlewares de autenticación y autorización.
 *
 * `requiereAuth` valida el JWT y adjunta el usuario a `req.usuario`.
 * `requiereRol('admin')` restringe por rol.
 */
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { AuthError, ForbiddenError } from '../../core/errors.js';
import { verificarToken } from '../../modules/auth/auth.service.js';
import type { JwtClaims, Rol } from '../../types/dian.js';

/** Identidad del usuario autenticado, derivada del token. */
export interface UsuarioAutenticado {
  id: number;
  email: string;
  nombre: string;
  rol: Rol;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      usuario?: UsuarioAutenticado;
    }
  }
}

const extraerToken = (req: Request): string | null => {
  const cabecera = req.headers.authorization;
  if (cabecera?.startsWith('Bearer ')) return cabecera.slice(7).trim();
  return null;
};

const aUsuario = (claims: JwtClaims): UsuarioAutenticado => ({
  id: Number(claims.sub),
  email: claims.email,
  nombre: claims.nombre,
  rol: claims.rol,
});

/** Exige un JWT válido. */
export const requiereAuth: RequestHandler = (req, _res, next) => {
  const token = extraerToken(req);
  if (!token) {
    next(new AuthError('Falta el token de sesión (cabecera Authorization: Bearer).'));
    return;
  }
  try {
    req.usuario = aUsuario(verificarToken(token));
    next();
  } catch (error) {
    next(error);
  }
};

/** Exige que el usuario tenga uno de los roles indicados. */
export const requiereRol = (...roles: Rol[]): RequestHandler =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.usuario) {
      next(new AuthError());
      return;
    }
    if (!roles.includes(req.usuario.rol)) {
      next(new ForbiddenError(
        `Esta operación requiere rol ${roles.join(' o ')}; su rol es ${req.usuario.rol}.`,
      ));
      return;
    }
    next();
  };

/** Devuelve el actor para trazabilidad, o null si la ruta es pública. */
export const actorDe = (req: Request): { id: number; email: string } | null =>
  req.usuario ? { id: req.usuario.id, email: req.usuario.email } : null;

/** IP del cliente, respetando el proxy si `trust proxy` está activo. */
export const ipDe = (req: Request): string =>
  (req.ip ?? req.socket.remoteAddress ?? '').replace('::ffff:', '');
