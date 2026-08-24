/**
 * Panel de control: métricas del periodo, evolución diaria, reparto por estado,
 * clientes principales, motivos de rechazo y consumo de la numeración.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  CheckCircle2, FileText, FileWarning, Mail, Receipt, ShieldAlert, TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/api';
import { fmtCompacto, fmtFecha, fmtMoneda, fmtNumero, hoyISO, sumarDiasISO } from '@/lib/format';
import { Cargando, EstadoVacio, MensajeError, StatCard } from '@/components/ui';
import type { Dashboard as DatosDashboard, EstadoDian } from '@/types';

const COLOR_ESTADO: Record<EstadoDian, string> = {
  APROBADO: '#10b981',
  RECHAZADO: '#f43f5e',
  CONTINGENCIA: '#f59e0b',
  PENDIENTE: '#94a3b8',
  ENVIADO: '#0ea5e9',
  ERROR: '#be123c',
};

const RANGOS = [
  { etiqueta: '7 días', dias: 6 },
  { etiqueta: '30 días', dias: 29 },
  { etiqueta: '90 días', dias: 89 },
] as const;

export function Dashboard() {
  const [dias, setDias] = useState<number>(29);
  const [datos, setDatos] = useState<DatosDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(() => {
    setCargando(true);
    setError(null);
    const hasta = hoyISO();
    const desde = sumarDiasISO(hasta, -dias);
    api.get<DatosDashboard>('/api/dashboard', { desde, hasta })
      .then(setDatos)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setCargando(false));
  }, [dias]);

  useEffect(cargar, [cargar]);

  if (cargando && !datos) return <Cargando texto="Calculando métricas…" />;
  if (error) return <MensajeError mensaje={error} onReintentar={cargar} />;
  if (!datos) return null;

  const { resumen, serie, porEstado, topClientes, motivos, resoluciones } = datos;
  const tasaAprobacion = resumen.documentos > 0
    ? Math.round((resumen.aprobados / resumen.documentos) * 100)
    : 0;

  const serieGrafico = serie.map((p) => ({ ...p, fechaCorta: fmtFecha(p.fecha).slice(0, 5) }));

  return (
    <div className="space-y-5">
      {/* ─── Cabecera ─── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Panel de control</h1>
          <p className="text-sm text-slate-500">
            {fmtFecha(datos.rango.desde)} — {fmtFecha(datos.rango.hasta)}
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
          {RANGOS.map((r) => (
            <button
              key={r.dias}
              type="button"
              onClick={() => setDias(r.dias)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                dias === r.dias ? 'bg-marca-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {r.etiqueta}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Métricas ─── */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          titulo="Facturado" valor={fmtMoneda(resumen.totalFacturado)}
          detalle={`IVA ${fmtMoneda(resumen.totalIva)}`} Icono={Receipt} tono="marca"
        />
        <StatCard
          titulo="Documentos" valor={fmtNumero(resumen.documentos)}
          detalle={`${tasaAprobacion}% aprobados por la DIAN`} Icono={FileText}
        />
        <StatCard
          titulo="Aprobados" valor={fmtNumero(resumen.aprobados)}
          detalle={`Ticket promedio ${fmtMoneda(resumen.ticketPromedio)}`}
          Icono={CheckCircle2} tono="exito"
        />
        <StatCard
          titulo="Requieren atención"
          valor={fmtNumero(resumen.rechazados + resumen.contingencia + resumen.pendientes)}
          detalle={`${resumen.rechazados} rechazados · ${resumen.contingencia} en contingencia`}
          Icono={ShieldAlert}
          tono={resumen.rechazados + resumen.contingencia > 0 ? 'peligro' : 'neutro'}
        />
      </div>

      {/* ─── Avisos accionables ─── */}
      {(resumen.contingencia > 0 || resumen.emailsPendientes > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {resumen.contingencia > 0 && (
            <div className="tarjeta flex items-center gap-3 border-amber-200 bg-amber-50 p-3">
              <FileWarning className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
              <p className="flex-1 text-sm text-amber-900">
                <strong>{resumen.contingencia}</strong> documento(s) en contingencia esperando reenvío.
              </p>
              <Link to="/facturas?estado=CONTINGENCIA" className="btn-secundario shrink-0 text-xs">
                Ver
              </Link>
            </div>
          )}
          {resumen.emailsPendientes > 0 && (
            <div className="tarjeta flex items-center gap-3 border-sky-200 bg-sky-50 p-3">
              <Mail className="h-5 w-5 shrink-0 text-sky-600" aria-hidden />
              <p className="flex-1 text-sm text-sky-900">
                <strong>{resumen.emailsPendientes}</strong> aprobados sin notificar al adquiriente.
              </p>
              <Link to="/facturas?estado=APROBADO" className="btn-secundario shrink-0 text-xs">
                Ver
              </Link>
            </div>
          )}
        </div>
      )}

      {/* ─── Gráficos ─── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="tarjeta p-4 lg:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <TrendingUp className="h-4 w-4 text-marca-600" aria-hidden />
            Facturación diaria
          </h2>
          {serieGrafico.length === 0 ? (
            <EstadoVacio titulo="Sin documentos en el periodo" />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={serieGrafico} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                <defs>
                  <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1d63f0" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#1d63f0" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="fechaCorta" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={fmtCompacto} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={62} />
                <Tooltip
                  formatter={(v: number) => [fmtMoneda(v), 'Facturado']}
                  labelFormatter={(l: string) => `Día ${l}`}
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}
                />
                <Area type="monotone" dataKey="total" stroke="#1d63f0" strokeWidth={2} fill="url(#gradTotal)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Estado ante la DIAN</h2>
          {porEstado.length === 0 ? (
            <EstadoVacio titulo="Sin datos" />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie
                  data={porEstado} dataKey="documentos" nameKey="estado"
                  cx="50%" cy="45%" innerRadius={52} outerRadius={82} paddingAngle={2}
                >
                  {porEstado.map((e) => (
                    <Cell key={e.estado} fill={COLOR_ESTADO[e.estado] ?? '#94a3b8'} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number, n: string) => [`${v} documentos`, n]}
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} iconType="circle" iconSize={8} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ─── Top clientes ─── */}
        <div className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Clientes principales</h2>
          {topClientes.length === 0 ? (
            <EstadoVacio titulo="Sin facturación aprobada en el periodo" />
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(180, topClientes.length * 34)}>
              <BarChart
                data={topClientes} layout="vertical"
                margin={{ top: 0, right: 12, bottom: 0, left: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" tickFormatter={fmtCompacto} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <YAxis
                  type="category" dataKey="razonSocial" width={140}
                  tick={{ fontSize: 11, fill: '#334155' }} tickLine={false} axisLine={false}
                  tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)}
                />
                <Tooltip
                  formatter={(v: number) => [fmtMoneda(v), 'Facturado']}
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}
                />
                <Bar dataKey="total" fill="#3382fb" radius={[0, 4, 4, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* ─── Consumo de numeración ─── */}
        <div className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Rangos de numeración</h2>
          <div className="space-y-3">
            {resoluciones.map((r) => {
              const critico = r.porcentajeUso >= 85 || r.diasRestantes <= 30;
              return (
                <div key={`${r.numeroResolucion}-${r.prefijo}`}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-slate-700">
                      {r.prefijo || '(sin prefijo)'} · {r.numeroResolucion}
                    </span>
                    <span className={`shrink-0 tabular-nums ${critico ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>
                      {r.porcentajeUso}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${critico ? 'bg-rose-500' : 'bg-marca-500'}`}
                      style={{ width: `${Math.min(100, Math.max(2, r.porcentajeUso))}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {fmtNumero(r.restantes)} disponibles · vence {fmtFecha(r.fechaHasta)}
                    {r.diasRestantes <= 30 && (
                      <span className="ml-1 font-medium text-rose-600">
                        ({r.diasRestantes} días)
                      </span>
                    )}
                  </p>
                </div>
              );
            })}
            {resoluciones.length === 0 && (
              <EstadoVacio titulo="No hay resoluciones activas" detalle="Registre una en la tabla `resoluciones`." />
            )}
          </div>
        </div>
      </div>

      {/* ─── Motivos de rechazo ─── */}
      {motivos.length > 0 && (
        <div className="tarjeta p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-rose-600" aria-hidden />
            Motivos de rechazo más frecuentes
          </h2>
          <ul className="space-y-2">
            {motivos.map((m) => (
              <li key={m.mensaje} className="flex items-start gap-3 rounded-lg bg-rose-50/60 p-2.5">
                <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-rose-700">
                  {m.veces}×
                </span>
                <p className="min-w-0 break-words text-xs text-slate-700">{m.mensaje}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
