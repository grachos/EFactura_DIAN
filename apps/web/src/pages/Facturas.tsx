/**
 * Listado de documentos electrónicos con filtros y paginación.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FilePlus2, Mail, RefreshCw, Search } from 'lucide-react';
import { abrirRecursoProtegido, api } from '@/lib/api';
import { ETIQUETA_TIPO, fmtFecha, fmtMoneda } from '@/lib/format';
import { Cargando, EstadoBadge, EstadoVacio, MensajeError, Paginacion } from '@/components/ui';
import { notificarError, useUi } from '@/store/ui';
import type { EstadoDian, FacturaResumen, Pagina, TipoDocumento } from '@/types';

const ESTADOS: EstadoDian[] = [
  'APROBADO', 'RECHAZADO', 'CONTINGENCIA', 'PENDIENTE', 'ENVIADO', 'ERROR',
];
const TIPOS: TipoDocumento[] = ['01', '91', '92'];

export function Facturas() {
  const [params, setParams] = useSearchParams();
  const notificar = useUi((s) => s.notificar);

  const [pagina, setPagina] = useState<Pagina<FacturaResumen> | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState(params.get('busqueda') ?? '');

  const filtros = {
    estado: params.get('estado') ?? '',
    tipoDocumento: params.get('tipoDocumento') ?? '',
    desde: params.get('desde') ?? '',
    hasta: params.get('hasta') ?? '',
    busqueda: params.get('busqueda') ?? '',
    pagina: Number(params.get('pagina') ?? 1),
  };

  const cargar = useCallback(() => {
    setCargando(true);
    setError(null);
    api.get<Pagina<FacturaResumen>>('/api/facturas', { ...filtros, porPagina: 25 })
      .then(setPagina)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setCargando(false));
    // Los filtros viven en la URL: la dependencia real es la query string.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.toString()]);

  useEffect(cargar, [cargar]);

  const actualizarFiltro = (clave: string, valor: string) => {
    const siguiente = new URLSearchParams(params);
    if (valor) siguiente.set(clave, valor); else siguiente.delete(clave);
    if (clave !== 'pagina') siguiente.delete('pagina');
    setParams(siguiente, { replace: true });
  };

  const limpiar = () => { setBusqueda(''); setParams(new URLSearchParams(), { replace: true }); };

  const reenviarEmail = async (f: FacturaResumen) => {
    try {
      await api.post(`/api/facturas/${f.id}/reenviar-email`);
      notificar('exito', 'Notificación enviada', `${f.numero_documento} → ${f.adquiriente_email}`);
      cargar();
    } catch (e) {
      notificarError(e, 'No se pudo reenviar la notificación');
    }
  };

  const descargarXml = async (f: FacturaResumen) => {
    try {
      await abrirRecursoProtegido(`/api/facturas/${f.id}/xml`, f.nombre_archivo_xml ?? `${f.numero_documento}.xml`);
    } catch (e) {
      notificarError(e, 'No se pudo descargar el XML');
    }
  };

  const hayFiltros = Boolean(
    filtros.estado || filtros.tipoDocumento || filtros.desde || filtros.hasta || filtros.busqueda,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Documentos electrónicos</h1>
          <p className="text-sm text-slate-500">Facturas de venta y notas de ajuste</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={cargar} className="btn-secundario" disabled={cargando}>
            <RefreshCw className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} aria-hidden />
            Actualizar
          </button>
          <Link to="/emitir" className="btn-primario">
            <FilePlus2 className="h-4 w-4" aria-hidden />
            Emitir
          </Link>
        </div>
      </div>

      {/* ─── Filtros ─── */}
      <div className="tarjeta p-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <form
            className="relative lg:col-span-2"
            onSubmit={(e) => { e.preventDefault(); actualizarFiltro('busqueda', busqueda); }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              className="campo pl-9"
              placeholder="Número, cliente, NIT o CUFE…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              aria-label="Buscar documentos"
            />
          </form>

          <select
            className="campo" value={filtros.estado} aria-label="Estado"
            onChange={(e) => actualizarFiltro('estado', e.target.value)}
          >
            <option value="">Todos los estados</option>
            {ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>

          <select
            className="campo" value={filtros.tipoDocumento} aria-label="Tipo de documento"
            onChange={(e) => actualizarFiltro('tipoDocumento', e.target.value)}
          >
            <option value="">Todos los tipos</option>
            {TIPOS.map((t) => <option key={t} value={t}>{ETIQUETA_TIPO[t]}</option>)}
          </select>

          <div className="flex gap-2">
            <input
              type="date" className="campo" value={filtros.desde} aria-label="Desde"
              onChange={(e) => actualizarFiltro('desde', e.target.value)}
            />
            <input
              type="date" className="campo" value={filtros.hasta} aria-label="Hasta"
              onChange={(e) => actualizarFiltro('hasta', e.target.value)}
            />
          </div>
        </div>

        {hayFiltros && (
          <button type="button" onClick={limpiar} className="mt-2 text-xs text-marca-600 hover:underline">
            Limpiar filtros
          </button>
        )}
      </div>

      {/* ─── Tabla ─── */}
      <div className="tarjeta overflow-hidden">
        {error && <div className="p-4"><MensajeError mensaje={error} onReintentar={cargar} /></div>}

        {!error && cargando && !pagina && <Cargando texto="Cargando documentos…" />}

        {!error && pagina && pagina.datos.length === 0 && (
          <EstadoVacio
            titulo={hayFiltros ? 'Ningún documento coincide con los filtros' : 'Aún no hay documentos emitidos'}
            detalle={hayFiltros ? 'Pruebe a ampliar el rango de fechas o limpiar los filtros.' : undefined}
            accion={!hayFiltros && <Link to="/emitir" className="btn-primario">Emitir el primero</Link>}
          />
        )}

        {!error && pagina && pagina.datos.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Documento</th>
                    <th>Fecha</th>
                    <th>Adquiriente</th>
                    <th className="text-right">Total</th>
                    <th>Estado</th>
                    <th className="text-center">Correo</th>
                    <th className="w-px" />
                  </tr>
                </thead>
                <tbody>
                  {pagina.datos.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <Link to={`/facturas/${f.id}`} className="font-medium text-marca-700 hover:underline">
                          {f.numero_documento}
                        </Link>
                        <p className="text-[11px] text-slate-500">{ETIQUETA_TIPO[f.tipo_documento]}</p>
                      </td>
                      <td className="whitespace-nowrap text-slate-600">{fmtFecha(f.fecha_emision)}</td>
                      <td>
                        <p className="max-w-[220px] truncate text-slate-800">{f.adquiriente_nombre}</p>
                        <p className="text-[11px] text-slate-500">{f.adquiriente_doc}</p>
                      </td>
                      <td className="whitespace-nowrap text-right font-medium tabular-nums text-slate-900">
                        {fmtMoneda(f.total_a_pagar)}
                      </td>
                      <td><EstadoBadge estado={f.estado_dian} /></td>
                      <td className="text-center">
                        {f.email_enviado
                          ? <span className="text-xs text-emerald-600">Enviado</span>
                          : f.estado_dian === 'APROBADO'
                            ? <span className="text-xs text-amber-600">Pendiente</span>
                            : <span className="text-xs text-slate-400">—</span>}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <button
                            type="button" onClick={() => descargarXml(f)}
                            className="btn-sutil p-1.5" title="Descargar XML firmado"
                            disabled={!f.nombre_archivo_xml}
                          >
                            <Download className="h-4 w-4" aria-hidden />
                          </button>
                          {f.estado_dian === 'APROBADO' && f.adquiriente_email && (
                            <button
                              type="button" onClick={() => reenviarEmail(f)}
                              className="btn-sutil p-1.5" title="Reenviar al adquiriente"
                            >
                              <Mail className="h-4 w-4" aria-hidden />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Paginacion
              pagina={pagina.pagina} paginas={pagina.paginas} total={pagina.total}
              onCambiar={(p) => actualizarFiltro('pagina', String(p))}
            />
          </>
        )}
      </div>
    </div>
  );
}
