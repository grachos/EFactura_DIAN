/**
 * Piezas de interfaz reutilizables: insignias de estado, tarjetas de métrica,
 * estados vacíos, avisos y modal.
 */
import { useEffect, type ReactNode } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock, FileWarning, Info, Loader2, Send,
  ShieldAlert, X, Inbox,
} from 'lucide-react';
import type { EstadoDian } from '@/types';
import { useUi } from '@/store/ui';

// ─── Insignia de estado DIAN ────────────────────────────────────────────────

const ESTILO_ESTADO: Record<EstadoDian, { clase: string; Icono: typeof CheckCircle2 }> = {
  APROBADO: { clase: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Icono: CheckCircle2 },
  RECHAZADO: { clase: 'bg-rose-50 text-rose-700 ring-rose-200', Icono: ShieldAlert },
  CONTINGENCIA: { clase: 'bg-amber-50 text-amber-700 ring-amber-200', Icono: FileWarning },
  PENDIENTE: { clase: 'bg-slate-100 text-slate-600 ring-slate-200', Icono: Clock },
  ENVIADO: { clase: 'bg-sky-50 text-sky-700 ring-sky-200', Icono: Send },
  ERROR: { clase: 'bg-rose-50 text-rose-700 ring-rose-200', Icono: AlertTriangle },
};

export function EstadoBadge({ estado }: { estado: EstadoDian }) {
  const { clase, Icono } = ESTILO_ESTADO[estado] ?? ESTILO_ESTADO.PENDIENTE;
  return (
    <span className={`insignia ${clase}`}>
      <Icono className="h-3 w-3" aria-hidden />
      {estado}
    </span>
  );
}

// ─── Tarjeta de métrica ─────────────────────────────────────────────────────

export function StatCard({
  titulo, valor, detalle, Icono, tono = 'neutro',
}: {
  titulo: string;
  valor: string | number;
  detalle?: string;
  Icono: typeof CheckCircle2;
  tono?: 'neutro' | 'exito' | 'alerta' | 'peligro' | 'marca';
}) {
  const tonos = {
    neutro: 'bg-slate-100 text-slate-600',
    exito: 'bg-emerald-50 text-emerald-600',
    alerta: 'bg-amber-50 text-amber-600',
    peligro: 'bg-rose-50 text-rose-600',
    marca: 'bg-marca-50 text-marca-600',
  } as const;

  return (
    <div className="tarjeta p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium uppercase tracking-wide text-slate-500">
            {titulo}
          </p>
          <p className="mt-1.5 truncate text-2xl font-semibold tabular-nums text-slate-900">
            {valor}
          </p>
          {detalle && <p className="mt-1 truncate text-xs text-slate-500">{detalle}</p>}
        </div>
        <span className={`shrink-0 rounded-lg p-2 ${tonos[tono]}`}>
          <Icono className="h-5 w-5" aria-hidden />
        </span>
      </div>
    </div>
  );
}

// ─── Estados de carga y vacío ───────────────────────────────────────────────

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {texto}
    </div>
  );
}

export function EstadoVacio({
  titulo, detalle, accion,
}: { titulo: string; detalle?: string; accion?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-14 text-center">
      <span className="rounded-full bg-slate-100 p-3">
        <Inbox className="h-6 w-6 text-slate-400" aria-hidden />
      </span>
      <p className="text-sm font-medium text-slate-700">{titulo}</p>
      {detalle && <p className="max-w-md text-sm text-slate-500">{detalle}</p>}
      {accion && <div className="mt-2">{accion}</div>}
    </div>
  );
}

export function MensajeError({ mensaje, onReintentar }: { mensaje: string; onReintentar?: () => void }) {
  return (
    <div className="tarjeta border-rose-200 bg-rose-50 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-rose-900">No se pudo cargar la información</p>
          <p className="mt-0.5 break-words text-sm text-rose-700">{mensaje}</p>
        </div>
        {onReintentar && (
          <button type="button" onClick={onReintentar} className="btn-secundario shrink-0">
            Reintentar
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Avisos flotantes ───────────────────────────────────────────────────────

const ESTILO_AVISO = {
  exito: { clase: 'border-emerald-200 bg-emerald-50 text-emerald-900', Icono: CheckCircle2 },
  error: { clase: 'border-rose-200 bg-rose-50 text-rose-900', Icono: AlertTriangle },
  alerta: { clase: 'border-amber-200 bg-amber-50 text-amber-900', Icono: FileWarning },
  info: { clase: 'border-sky-200 bg-sky-50 text-sky-900', Icono: Info },
} as const;

export function Avisos() {
  const avisos = useUi((s) => s.avisos);
  const descartar = useUi((s) => s.descartar);

  if (!avisos.length) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2">
      {avisos.map((aviso) => {
        const { clase, Icono } = ESTILO_AVISO[aviso.tipo];
        return (
          <div
            key={aviso.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border p-3 shadow-lg ${clase}`}
          >
            <Icono className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{aviso.titulo}</p>
              {aviso.detalle && (
                <p className="mt-0.5 break-words text-xs opacity-90">{aviso.detalle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => descartar(aviso.id)}
              className="shrink-0 rounded p-0.5 opacity-60 hover:opacity-100"
              aria-label="Descartar aviso"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ─── Modal ──────────────────────────────────────────────────────────────────

export function Modal({
  abierto, titulo, onCerrar, children, ancho = 'max-w-lg',
}: {
  abierto: boolean;
  titulo: string;
  onCerrar: () => void;
  children: ReactNode;
  ancho?: string;
}) {
  useEffect(() => {
    if (!abierto) return undefined;
    const alPresionar = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', alPresionar);
    return () => document.removeEventListener('keydown', alPresionar);
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onCerrar}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={`tarjeta relative z-10 max-h-[85vh] w-full ${ancho} overflow-hidden`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">{titulo}</h2>
          <button type="button" onClick={onCerrar} className="btn-sutil p-1" aria-label="Cerrar">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="max-h-[calc(85vh-3.25rem)] overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

// ─── Paginación ─────────────────────────────────────────────────────────────

export function Paginacion({
  pagina, paginas, total, onCambiar,
}: { pagina: number; paginas: number; total: number; onCambiar: (p: number) => void }) {
  if (paginas <= 1) {
    return (
      <p className="px-3 py-2 text-xs text-slate-500">
        {total} {total === 1 ? 'registro' : 'registros'}
      </p>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-2">
      <p className="text-xs text-slate-500">
        Página {pagina} de {paginas} · {total} registros
      </p>
      <div className="flex gap-1">
        <button
          type="button"
          className="btn-secundario px-2 py-1 text-xs"
          disabled={pagina <= 1}
          onClick={() => onCambiar(pagina - 1)}
        >
          Anterior
        </button>
        <button
          type="button"
          className="btn-secundario px-2 py-1 text-xs"
          disabled={pagina >= paginas}
          onClick={() => onCambiar(pagina + 1)}
        >
          Siguiente
        </button>
      </div>
    </div>
  );
}
