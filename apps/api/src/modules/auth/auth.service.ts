/**
 * Autenticación de personal (staff) con JWT y roles `admin` / `operador`.
 *
 * Decisiones:
 * - Contraseñas con bcrypt (coste 12). Nunca se guarda ni se registra el texto
 *   plano; `password_hash` sólo sale de `usuarios.queries` hacia este módulo.
 * - Respuesta uniforme ante usuario inexistente o contraseña incorrecta, para
 *   no revelar qué correos existen.
 * - Bloqueo temporal por intentos fallidos: frena la fuerza bruta sin depender
 *   de infraestructura externa.
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { SignOptions } from 'jsonwebtoken';
import { config } from '../../config/env.js';
import { AuthError, ValidationError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import * as usuarios from '../../db/queries/usuarios.queries.js';
import type { JwtClaims, Rol, UsuarioPublico } from '../../types/dian.js';

const COSTE_BCRYPT = 12;

export const hashearPassword = (password: string): Promise<string> =>
  bcrypt.hash(password, COSTE_BCRYPT);

export const firmarToken = (usuario: UsuarioPublico): string => {
  const claims: Omit<JwtClaims, 'iat' | 'exp'> = {
    sub: String(usuario.id),
    email: usuario.email,
    nombre: usuario.nombre,
    rol: usuario.rol,
  };
  return jwt.sign(claims, config.auth.jwtSecret, {
    expiresIn: config.auth.jwtExpiresIn,
  } as SignOptions);
};

export const verificarToken = (token: string): JwtClaims => {
  try {
    return jwt.verify(token, config.auth.jwtSecret) as JwtClaims;
  } catch (error) {
    const expirado = (error as Error).name === 'TokenExpiredError';
    throw new AuthError(expirado ? 'La sesión expiró. Inicie sesión de nuevo.' : 'Token inválido.');
  }
};

export interface ResultadoLogin {
  token: string;
  usuario: UsuarioPublico;
  expiraEn: string;
}

/**
 * Valida credenciales y devuelve el token de sesión.
 * @throws {AuthError} credenciales inválidas o cuenta bloqueada/inactiva
 */
export const login = async (
  email: string, password: string, ip?: string,
): Promise<ResultadoLogin> => {
  const fila = await usuarios.obtenerPorEmailConHash(email);

  // Mismo mensaje para "no existe" y "contraseña incorrecta": no filtramos
  // qué correos están registrados.
  const credencialesInvalidas = new AuthError('Correo o contraseña incorrectos.');

  if (!fila) {
    // Coste comparable al del camino feliz para no dar una pista por tiempo.
    await bcrypt.compare(password, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
    throw credencialesInvalidas;
  }

  if (!fila.activo) throw new AuthError('La cuenta está desactivada.');

  if (fila.bloqueado_hasta && new Date(fila.bloqueado_hasta) > new Date()) {
    throw new AuthError(
      `Cuenta bloqueada temporalmente por intentos fallidos. Reintente después de ` +
      `${new Date(fila.bloqueado_hasta).toLocaleTimeString('es-CO')}.`,
    );
  }

  const coincide = await bcrypt.compare(password, fila.password_hash);
  if (!coincide) {
    await usuarios.registrarAccesoFallido(
      fila.id, config.auth.maxIntentosLogin, config.auth.bloqueoMinutos,
    );
    await usuarios.registrarAuditoria({
      usuarioId: fila.id, usuarioEmail: fila.email, accion: 'LOGIN_FALLIDO', ip: ip ?? null,
    });
    logger.warn('Intento de acceso fallido', { email: fila.email, ip });
    throw credencialesInvalidas;
  }

  await usuarios.registrarAccesoExitoso(fila.id);
  await usuarios.registrarAuditoria({
    usuarioId: fila.id, usuarioEmail: fila.email, accion: 'LOGIN', ip: ip ?? null,
  });

  const usuario = usuarios.aPublico(fila);
  logger.info('Sesión iniciada', { email: usuario.email, rol: usuario.rol, ip });

  return { token: firmarToken(usuario), usuario, expiraEn: config.auth.jwtExpiresIn };
};

/** Contraseña mínima aceptable. Se valida aquí y en el esquema Zod. */
export const validarFortaleza = (password: string): void => {
  if (password.length < 10) {
    throw new ValidationError('La contraseña debe tener al menos 10 caracteres.');
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new ValidationError('La contraseña debe combinar letras y números.');
  }
};

export interface DatosNuevoUsuario {
  email: string;
  nombre: string;
  password: string;
  rol: Rol;
}

export const crearUsuario = async (d: DatosNuevoUsuario): Promise<UsuarioPublico> => {
  validarFortaleza(d.password);

  const existente = await usuarios.obtenerPorEmailConHash(d.email);
  if (existente) throw new ValidationError(`Ya existe un usuario con el correo ${d.email}.`);

  const id = await usuarios.crear({
    email: d.email,
    nombre: d.nombre,
    passwordHash: await hashearPassword(d.password),
    rol: d.rol,
  });

  const creado = await usuarios.obtenerPorId(id);
  if (!creado) throw new ValidationError('No se pudo leer el usuario recién creado.');
  return usuarios.aPublico(creado);
};

/** Cambio de contraseña propia: exige la contraseña actual. */
export const cambiarPasswordPropia = async (
  usuarioId: number, passwordActual: string, passwordNueva: string,
): Promise<void> => {
  validarFortaleza(passwordNueva);

  const fila = await usuarios.obtenerPorEmailConHash(
    (await usuarios.obtenerPorId(usuarioId))?.email ?? '',
  );
  if (!fila) throw new AuthError('Usuario no encontrado.');

  if (!(await bcrypt.compare(passwordActual, fila.password_hash))) {
    throw new AuthError('La contraseña actual no es correcta.');
  }

  await usuarios.cambiarPassword(usuarioId, await hashearPassword(passwordNueva));
  await usuarios.registrarAuditoria({
    usuarioId, usuarioEmail: fila.email, accion: 'CAMBIO_PASSWORD',
  });
};

/** Restablecimiento por un admin: no exige la contraseña anterior. */
export const restablecerPassword = async (
  usuarioId: number, passwordNueva: string, actorEmail: string,
): Promise<void> => {
  validarFortaleza(passwordNueva);
  const destino = await usuarios.obtenerPorId(usuarioId);
  if (!destino) throw new ValidationError(`No existe el usuario ${usuarioId}.`);

  await usuarios.cambiarPassword(usuarioId, await hashearPassword(passwordNueva));
  await usuarios.registrarAuditoria({
    usuarioEmail: actorEmail,
    accion: 'RESTABLECER_PASSWORD',
    entidad: 'usuario',
    entidadId: usuarioId,
    detalle: `Contraseña restablecida para ${destino.email}`,
  });
};

/**
 * Crea el administrador inicial si la tabla está vacía.
 * Evita el problema del huevo y la gallina en una instalación nueva.
 */
export const asegurarAdminInicial = async (
  email: string, password: string, nombre = 'Administrador',
): Promise<UsuarioPublico | null> => {
  if (await usuarios.contar() > 0) return null;
  const admin = await crearUsuario({ email, nombre, password, rol: 'admin' });
  logger.warn('Se creó el usuario administrador inicial', { email: admin.email });
  return admin;
};
