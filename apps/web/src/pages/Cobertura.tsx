/**
 * Mapa de cobertura: dónde están los adquirientes y cuánto se les factura.
 *
 * Se usan `CircleMarker` en lugar de los marcadores por defecto de Leaflet
 * para evitar el problema clásico de las rutas de los iconos con bundlers, y
 * porque el radio puede codificar la facturación — un dato más útil que un
 * pin idéntico repetido.
 */
import { useEffect, useMemo, useState } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, Tooltip } from 'react-leaflet';
import { MapPinned, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtFecha, fmtMoneda, fmtNumero, hoyISO, sumarDiasISO } from '@/lib/format';
import { Cargando, EstadoVacio, MensajeError, StatCard } from '@/components/ui';
import type { PuntoMapa } from '@/types';

/** Centro aproximado de Colombia continental. */
const CENTRO: [number, number] = [4.6, -74.1];

export function Cobertura() {
  const [dias, setDias] = useState(89);
  const [puntos, setPuntos] = useState<PuntoMapa[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const rango = useMemo(() => {
    const hasta = hoyISO();
    return { desde: sumarDiasISO(hasta, -dias), hasta };
  }, [dias]);

  useEffect(() => {
    setCargando(true);
    setError(null);
    api.get<PuntoMapa[]>('/api/clientes/mapa', rango)
      .then(setPuntos)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setCargando(false));
  }, [rango]);

  const maximo = useMemo(
    () => Math.max(1, ...(puntos ?? []).map((p) => p.total_facturado)),
    [puntos],
  );

  /** Radio proporcional a la raíz del importe: el área queda proporcional al valor. */
  const radio = (total: number): number => 6 + Math.sqrt(total / maximo) * 18;

  const totales = useMemo(() => {
    const lista = puntos ?? [];
    return {
      clientes: lista.length,
      documentos: lista.reduce((s, p) => s + p.documentos, 0),
      facturado: lista.reduce((s, p) => s + p.total_facturado, 0),
      ciudades: new Set(lista.map((p) => p.municipio_dane).filter(Boolean)).size,
    };
  }, [puntos]);

  if (cargando && !puntos) return <Cargando texto="Cargando cobertura…" />;
  if (error) return <MensajeError mensaje={error} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Cobertura geográfica</h1>
          <p className="text-sm text-slate-500">
            Adquirientes con municipio DANE registrado ·
            {' '}{fmtFecha(rango.desde)} — {fmtFecha(rango.hasta)}
          </p>
        </div>
        <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
          {[[29, '30 días'], [89, '90 días'], [364, '1 año']].map(([d, etiqueta]) => (
            <button
              key={String(d)} type="button" onClick={() => setDias(Number(d))}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                dias === d ? 'bg-marca-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard titulo="Clientes ubicados" valor={fmtNumero(totales.clientes)} Icono={Users} tono="marca" />
        <StatCard titulo="Ciudades" valor={fmtNumero(totales.ciudades)} Icono={MapPinned} />
        <StatCard titulo="Documentos" valor={fmtNumero(totales.documentos)} Icono={MapPinned} />
        <StatCard titulo="Facturado" valor={fmtMoneda(totales.facturado)} Icono={MapPinned} tono="exito" />
      </div>

      <div className="tarjeta overflow-hidden p-1">
        <div className="h-[520px]">
          {puntos && puntos.length === 0 ? (
            <EstadoVacio
              titulo="Ningún cliente tiene municipio registrado"
              detalle="Asigne el código DANE del municipio en la ficha del cliente; las coordenadas se completan solas desde el catálogo."
            />
          ) : (
            <MapContainer center={CENTRO} zoom={6} scrollWheelZoom className="h-full w-full">
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {(puntos ?? []).map((p) => (
                <CircleMarker
                  key={p.id}
                  center={[p.latitud, p.longitud]}
                  radius={radio(p.total_facturado)}
                  pathOptions={{
                    color: '#1d63f0',
                    weight: 1.5,
                    fillColor: '#3382fb',
                    fillOpacity: 0.45,
                  }}
                >
                  <Tooltip direction="top" offset={[0, -4]}>
                    <span className="text-xs font-medium">{p.razon_social}</span>
                  </Tooltip>
                  <Popup>
                    <div className="min-w-[190px] space-y-1">
                      <p className="text-sm font-semibold text-slate-900">{p.razon_social}</p>
                      <p className="text-xs text-slate-500">NIT {p.numero_documento}</p>
                      <p className="text-xs text-slate-500">
                        {p.municipio ?? '—'}{p.departamento && `, ${p.departamento}`}
                      </p>
                      <dl className="mt-1.5 border-t border-slate-100 pt-1.5 text-xs">
                        <div className="flex justify-between gap-3">
                          <dt className="text-slate-500">Documentos</dt>
                          <dd className="font-medium tabular-nums">{fmtNumero(p.documentos)}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-slate-500">Facturado</dt>
                          <dd className="font-medium tabular-nums">{fmtMoneda(p.total_facturado)}</dd>
                        </div>
                      </dl>
                    </div>
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        El tamaño de cada círculo es proporcional a la facturación aprobada del cliente
        en el periodo seleccionado.
      </p>
    </div>
  );
}
