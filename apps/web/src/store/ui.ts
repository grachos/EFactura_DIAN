/**
 * Estado de interfaz: avisos efímeros y preferencias del panel.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type TipoAviso = 'exito' | 'error' | 'info' | 'alerta';

export interface Aviso {
  id: number;
  tipo: TipoAviso;
  titulo: string;
  detalle?: string;
}

interface EstadoUi {
  avisos: Aviso[];
  sidebarAbierto: boolean;
  notificar: (tipo: TipoAviso, titulo: string, detalle?: string) => void;
  descartar: (id: number) => void;
  alternarSidebar: () => void;
  cerrarSidebar: () => void;
}

let contador = 0;

export const useUi = create<EstadoUi>()(
  persist(
    (set) => ({
      avisos: [],
      sidebarAbierto: false,

      notificar: (tipo, titulo, detalle) => {
        contador += 1;
        const id = contador;
        set((s) => ({ avisos: [...s.avisos, { id, tipo, titulo, detalle }] }));
        // Los errores permanecen hasta que el usuario los descarta; el resto
        // se van solos para no acumular ruido.
        if (tipo !== 'error') {
          setTimeout(() => {
            set((s) => ({ avisos: s.avisos.filter((a) => a.id !== id) }));
          }, 5000);
        }
      },

      descartar: (id) => set((s) => ({ avisos: s.avisos.filter((a) => a.id !== id) })),
      alternarSidebar: () => set((s) => ({ sidebarAbierto: !s.sidebarAbierto })),
      cerrarSidebar: () => set({ sidebarAbierto: false }),
    }),
    {
      name: 'factelec.ui',
      partialize: () => ({}),
    },
  ),
);

/** Atajo para reportar errores de la API de forma uniforme. */
export const notificarError = (error: unknown, contexto?: string): void => {
  const mensaje = error instanceof Error ? error.message : String(error);
  useUi.getState().notificar('error', contexto ?? 'Ocurrió un error', mensaje);
};
