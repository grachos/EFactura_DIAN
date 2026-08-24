/**
 * Estructura del panel: barra lateral, cabecera y área de contenido.
 *
 * El aviso de ambiente es deliberadamente llamativo: emitir en producción
 * tiene efectos fiscales reales y el operador debe saber siempre dónde está.
 */
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3, FileText, FilePlus2, Users, Map, Settings, LogOut, Menu, X,
  ShieldCheck, AlertTriangle, ChevronDown,
} from 'lucide-react';
import { useAuth } from '@/store/auth';
import { useUi } from '@/store/ui';
import { api } from '@/lib/api';
import type { Sistema } from '@/types';
import { Avisos } from './ui';

interface Enlace {
  a: string;
  texto: string;
  Icono: typeof BarChart3;
  soloAdmin?: boolean;
}

const ENLACES: Enlace[] = [
  { a: '/', texto: 'Panel', Icono: BarChart3 },
  { a: '/facturas', texto: 'Documentos', Icono: FileText },
  { a: '/emitir', texto: 'Emitir', Icono: FilePlus2 },
  { a: '/clientes', texto: 'Clientes', Icono: Users },
  { a: '/mapa', texto: 'Cobertura', Icono: Map },
  { a: '/configuracion', texto: 'Configuración', Icono: Settings, soloAdmin: true },
];

export function Layout() {
  const usuario = useAuth((s) => s.usuario);
  const cerrarSesion = useAuth((s) => s.cerrarSesion);
  const abierto = useUi((s) => s.sidebarAbierto);
  const alternar = useUi((s) => s.alternarSidebar);
  const cerrarSidebar = useUi((s) => s.cerrarSidebar);
  const navegar = useNavigate();

  const [sistema, setSistema] = useState<Sistema | null>(null);
  const [menuAbierto, setMenuAbierto] = useState(false);

  useEffect(() => {
    api.get<Sistema>('/api/sistema').then(setSistema).catch(() => setSistema(null));
  }, []);

  const salir = () => {
    cerrarSesion();
    navegar('/login', { replace: true });
  };

  const esProduccion = sistema?.ambiente === '1';
  const enlacesVisibles = ENLACES.filter((e) => !e.soloAdmin || usuario?.rol === 'admin');

  return (
    <div className="flex h-full">
      {/* Velo para móvil */}
      {abierto && (
        <div
          className="fixed inset-0 z-20 bg-slate-900/40 lg:hidden"
          onClick={cerrarSidebar}
          aria-hidden
        />
      )}

      {/* ─── Barra lateral ─── */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r border-slate-200
                    bg-white transition-transform lg:static lg:translate-x-0
                    ${abierto ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-marca-600 text-white">
              <ShieldCheck className="h-4.5 w-4.5" aria-hidden />
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">FactElecCOL</p>
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Software propio</p>
            </div>
          </div>
          <button type="button" onClick={cerrarSidebar} className="btn-sutil p-1 lg:hidden">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {enlacesVisibles.map(({ a, texto, Icono }) => (
            <NavLink
              key={a}
              to={a}
              end={a === '/'}
              onClick={cerrarSidebar}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-marca-50 text-marca-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
            >
              <Icono className="h-4 w-4 shrink-0" aria-hidden />
              {texto}
            </NavLink>
          ))}
        </nav>

        {sistema && (
          <div className="border-t border-slate-200 p-3">
            <div
              className={`rounded-lg px-3 py-2 text-xs ${
                esProduccion
                  ? 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
              }`}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                {esProduccion ? 'PRODUCCIÓN' : 'HABILITACIÓN'}
              </p>
              <p className="mt-0.5 leading-snug opacity-90">
                {esProduccion
                  ? 'Los documentos tienen efectos fiscales reales.'
                  : 'Ambiente de pruebas: los documentos no son válidos fiscalmente.'}
              </p>
            </div>
            <p className="mt-2 truncate px-1 text-[11px] text-slate-500">
              {sistema.emisor.razonSocial} · NIT {sistema.emisor.nit}-{sistema.emisor.dv}
            </p>
          </div>
        )}
      </aside>

      {/* ─── Contenido ─── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
          <button type="button" onClick={alternar} className="btn-sutil p-1.5 lg:hidden">
            <Menu className="h-5 w-5" aria-hidden />
          </button>

          <div className="hidden min-w-0 flex-1 lg:block">
            {sistema && !sistema.capacidades.pdf && (
              <p className="truncate text-xs text-amber-700">
                Chrome no está disponible: la representación gráfica se entrega como HTML imprimible.
              </p>
            )}
          </div>

          <div className="relative ml-auto">
            <button
              type="button"
              onClick={() => setMenuAbierto((v) => !v)}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100"
            >
              <span className="grid h-7 w-7 place-items-center rounded-full bg-marca-100 text-xs font-semibold text-marca-700">
                {usuario?.nombre?.slice(0, 2).toUpperCase() ?? '??'}
              </span>
              <span className="hidden text-left leading-tight sm:block">
                <span className="block text-xs font-medium text-slate-900">{usuario?.nombre}</span>
                <span className="block text-[10px] uppercase tracking-wide text-slate-500">
                  {usuario?.rol}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />
            </button>

            {menuAbierto && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuAbierto(false)} aria-hidden />
                <div className="tarjeta absolute right-0 z-20 mt-1 w-56 p-1">
                  <div className="border-b border-slate-100 px-3 py-2">
                    <p className="truncate text-xs font-medium text-slate-900">{usuario?.email}</p>
                  </div>
                  <NavLink
                    to="/cuenta"
                    onClick={() => setMenuAbierto(false)}
                    className="block rounded px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
                  >
                    Mi cuenta
                  </NavLink>
                  <button
                    type="button"
                    onClick={salir}
                    className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden />
                    Cerrar sesión
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>

      <Avisos />
    </div>
  );
}
