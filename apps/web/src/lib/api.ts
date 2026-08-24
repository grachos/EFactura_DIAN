/**
 * Cliente HTTP del panel.
 *
 * Adjunta el JWT, normaliza los errores de la API a `ApiError` y cierra la
 * sesión automáticamente si el token expiró (401), para no dejar al usuario
 * frente a una pantalla vacía sin explicación.
 */
import { useAuth } from '@/store/auth';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RespuestaError {
  error?: string;
  message?: string;
  details?: unknown;
}

const BASE = '';

async function peticion<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const { token, cerrarSesion } = useAuth.getState();

  const cabeceras = new Headers(init.headers);
  if (token) cabeceras.set('Authorization', `Bearer ${token}`);
  if (init.body && !cabeceras.has('Content-Type')) {
    cabeceras.set('Content-Type', 'application/json');
  }

  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE}${ruta}`, { ...init, headers: cabeceras });
  } catch {
    throw new ApiError(
      'No se pudo contactar la API. ¿Está corriendo en el puerto 3000?', 0, 'NETWORK_ERROR',
    );
  }

  if (respuesta.status === 401 && token) {
    cerrarSesion();
    throw new ApiError('La sesión expiró. Inicie sesión de nuevo.', 401, 'AUTH_ERROR');
  }

  if (!respuesta.ok) {
    let cuerpo: RespuestaError = {};
    try { cuerpo = await respuesta.json() as RespuestaError; } catch { /* respuesta no-JSON */ }
    throw new ApiError(
      cuerpo.message ?? `Error ${respuesta.status}`,
      respuesta.status,
      cuerpo.error ?? 'HTTP_ERROR',
      cuerpo.details,
    );
  }

  if (respuesta.status === 204) return undefined as T;
  const tipo = respuesta.headers.get('content-type') ?? '';
  if (!tipo.includes('application/json')) return (await respuesta.text()) as T;
  return respuesta.json() as Promise<T>;
}

const query = (params: Record<string, unknown>): string => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
};

export const api = {
  get: <T>(ruta: string, params?: Record<string, unknown>) =>
    peticion<T>(`${ruta}${params ? query(params) : ''}`),
  post: <T>(ruta: string, body?: unknown) =>
    peticion<T>(ruta, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(ruta: string, body: unknown) =>
    peticion<T>(ruta, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(ruta: string) => peticion<T>(ruta, { method: 'DELETE' }),
};

/**
 * Abre un recurso protegido (PDF/XML) en una pestaña nueva.
 *
 * No se puede usar un `<a href>` normal: la ruta exige la cabecera
 * Authorization. Se descarga como blob y se abre desde memoria.
 */
export async function abrirRecursoProtegido(
  ruta: string, nombreArchivo?: string,
): Promise<void> {
  const { token } = useAuth.getState();
  const respuesta = await fetch(ruta, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });

  if (!respuesta.ok) {
    let mensaje = `No se pudo abrir el recurso (${respuesta.status}).`;
    try {
      const cuerpo = await respuesta.json() as RespuestaError;
      if (cuerpo.message) mensaje = cuerpo.message;
    } catch { /* respuesta no-JSON */ }
    throw new ApiError(mensaje, respuesta.status, 'RECURSO_ERROR');
  }

  const blob = await respuesta.blob();
  const url = URL.createObjectURL(blob);

  if (nombreArchivo) {
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombreArchivo;
    enlace.click();
  } else {
    window.open(url, '_blank', 'noopener');
  }

  // El objeto vive lo suficiente para que el navegador lo consuma.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
