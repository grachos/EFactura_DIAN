/**
 * Estado de sesión (Zustand) con persistencia en localStorage.
 *
 * El token se guarda en localStorage, no en memoria: recargar la página no
 * debe echar al operador. A cambio, `cerrarSesion` limpia todo y el interceptor
 * de `lib/api.ts` la invoca ante cualquier 401.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Usuario } from '@/types';

interface EstadoAuth {
  token: string | null;
  usuario: Usuario | null;
  iniciarSesion: (token: string, usuario: Usuario) => void;
  cerrarSesion: () => void;
  actualizarUsuario: (usuario: Usuario) => void;
  esAdmin: () => boolean;
  autenticado: () => boolean;
}

export const useAuth = create<EstadoAuth>()(
  persist(
    (set, get) => ({
      token: null,
      usuario: null,
      iniciarSesion: (token, usuario) => set({ token, usuario }),
      cerrarSesion: () => set({ token: null, usuario: null }),
      actualizarUsuario: (usuario) => set({ usuario }),
      esAdmin: () => get().usuario?.rol === 'admin',
      autenticado: () => Boolean(get().token),
    }),
    {
      name: 'factelec.sesion',
      partialize: (estado) => ({ token: estado.token, usuario: estado.usuario }),
    },
  ),
);
