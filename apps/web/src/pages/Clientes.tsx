/**
 * Adquirientes: listado, alta y edición.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FilePlus2, MapPin, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtFecha } from '@/lib/format';
import { Cargando, EstadoVacio, MensajeError, Modal, Paginacion } from '@/components/ui';
import { notificarError, useUi } from '@/store/ui';
import { useAuth } from '@/store/auth';
import type { Cliente, Municipio, Pagina } from '@/types';

const VACIO = {
  tipoIdentificacion: '31', numeroDocumento: '', digitoVerificacion: '',
  razonSocial: '', tipoPersona: '1', regimenFiscal: '48', responsabilidades: 'O-13',
  direccion: '', municipio: '', departamento: '', pais: 'CO', email: '', telefono: '',
};

export function Clientes() {
  const notificar = useUi((s) => s.notificar);
  const esAdmin = useAuth((s) => s.usuario?.rol === 'admin');

  const [pagina, setPagina] = useState<Pagina<Cliente> | null>(null);
  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [consulta, setConsulta] = useState('');
  const [nPagina, setNPagina] = useState(1);

  const [modalAbierto, setModalAbierto] = useState(false);
  const [formulario, setFormulario] = useState({ ...VACIO });
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    setCargando(true);
    setError(null);
    api.get<Pagina<Cliente>>('/api/clientes', { busqueda: consulta, pagina: nPagina, porPagina: 25 })
      .then(setPagina)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setCargando(false));
  }, [consulta, nPagina]);

  useEffect(cargar, [cargar]);

  useEffect(() => {
    api.get<Municipio[]>('/api/clientes/municipios').then(setMunicipios).catch(() => setMunicipios([]));
  }, []);

  const abrirNuevo = () => { setFormulario({ ...VACIO }); setModalAbierto(true); };

  const abrirEdicion = (c: Cliente) => {
    setFormulario({
      tipoIdentificacion: c.tipo_identificacion,
      numeroDocumento: c.numero_documento,
      digitoVerificacion: c.digito_verificacion ?? '',
      razonSocial: c.razon_social,
      tipoPersona: c.tipo_persona,
      regimenFiscal: c.regimen_fiscal,
      responsabilidades: c.responsabilidades,
      direccion: c.direccion ?? '',
      municipio: c.municipio_dane ?? '',
      departamento: c.departamento_dane ?? '',
      pais: c.pais,
      email: c.email ?? '',
      telefono: c.telefono ?? '',
    });
    setModalAbierto(true);
  };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      await api.post('/api/clientes', {
        ...formulario,
        digitoVerificacion: formulario.digitoVerificacion || undefined,
        direccion: formulario.direccion || undefined,
        municipio: formulario.municipio || undefined,
        departamento: formulario.departamento || undefined,
        email: formulario.email || undefined,
        telefono: formulario.telefono || undefined,
      });
      notificar('exito', 'Cliente guardado', formulario.razonSocial);
      setModalAbierto(false);
      cargar();
    } catch (err) {
      notificarError(err, 'No se pudo guardar el cliente');
    } finally {
      setGuardando(false);
    }
  };

  const desactivar = async (c: Cliente) => {
    try {
      await api.del(`/api/clientes/${c.id}`);
      notificar('info', 'Cliente desactivado', c.razon_social);
      cargar();
    } catch (err) {
      notificarError(err, 'No se pudo desactivar');
    }
  };

  const alCambiarMunicipio = (codigo: string) => {
    const m = municipios.find((x) => x.codigo_dane === codigo);
    setFormulario((f) => ({ ...f, municipio: codigo, departamento: m?.departamento ?? '' }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Clientes</h1>
          <p className="text-sm text-slate-500">Adquirientes registrados</p>
        </div>
        <button type="button" onClick={abrirNuevo} className="btn-primario">
          <Plus className="h-4 w-4" aria-hidden /> Nuevo cliente
        </button>
      </div>

      <form
        className="relative max-w-md"
        onSubmit={(e) => { e.preventDefault(); setNPagina(1); setConsulta(busqueda); }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          className="campo pl-9" placeholder="Razón social, NIT o correo…"
          value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
          aria-label="Buscar clientes"
        />
      </form>

      <div className="tarjeta overflow-hidden">
        {error && <div className="p-4"><MensajeError mensaje={error} onReintentar={cargar} /></div>}
        {!error && cargando && !pagina && <Cargando />}

        {!error && pagina && pagina.datos.length === 0 && (
          <EstadoVacio
            titulo={consulta ? 'Sin coincidencias' : 'Aún no hay clientes'}
            accion={!consulta && (
              <button type="button" onClick={abrirNuevo} className="btn-primario">
                Registrar el primero
              </button>
            )}
          />
        )}

        {!error && pagina && pagina.datos.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Razón social</th>
                    <th>Identificación</th>
                    <th>Ubicación</th>
                    <th>Correo</th>
                    <th>Alta</th>
                    <th className="w-px" />
                  </tr>
                </thead>
                <tbody>
                  {pagina.datos.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <button
                          type="button" onClick={() => abrirEdicion(c)}
                          className="text-left font-medium text-marca-700 hover:underline"
                        >
                          {c.razon_social}
                        </button>
                        <p className="text-[11px] text-slate-500">
                          {c.regimen_fiscal === '48' ? 'Responsable de IVA' : 'No responsable de IVA'}
                        </p>
                      </td>
                      <td className="whitespace-nowrap text-slate-600">
                        {c.numero_documento}{c.digito_verificacion && `-${c.digito_verificacion}`}
                      </td>
                      <td className="text-slate-600">
                        {c.municipio_dane ? (
                          <span className="inline-flex items-center gap-1 text-xs">
                            <MapPin className="h-3 w-3 text-slate-400" aria-hidden />
                            {municipios.find((m) => m.codigo_dane === c.municipio_dane)?.nombre ?? c.municipio_dane}
                          </span>
                        ) : <span className="text-xs text-amber-600">Sin municipio</span>}
                      </td>
                      <td className="max-w-[200px] truncate text-slate-600">{c.email ?? '—'}</td>
                      <td className="whitespace-nowrap text-slate-500">{fmtFecha(c.creado_en)}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <Link
                            to={`/emitir?cliente=${c.id}`} className="btn-sutil p-1.5"
                            title="Emitir documento a este cliente"
                          >
                            <FilePlus2 className="h-4 w-4" aria-hidden />
                          </Link>
                          {esAdmin && (
                            <button
                              type="button" onClick={() => desactivar(c)}
                              className="btn-sutil p-1.5 text-rose-500" title="Desactivar"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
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
              onCambiar={setNPagina}
            />
          </>
        )}
      </div>

      {/* ─── Formulario ─── */}
      <Modal
        abierto={modalAbierto} titulo="Datos del adquiriente"
        onCerrar={() => setModalAbierto(false)} ancho="max-w-2xl"
      >
        <form onSubmit={guardar} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="etiqueta" htmlFor="c-tipo">Tipo de identificación</label>
              <select
                id="c-tipo" className="campo" value={formulario.tipoIdentificacion}
                onChange={(e) => setFormulario({ ...formulario, tipoIdentificacion: e.target.value })}
              >
                <option value="31">31 — NIT</option>
                <option value="13">13 — Cédula de ciudadanía</option>
                <option value="22">22 — Cédula de extranjería</option>
                <option value="41">41 — Pasaporte</option>
              </select>
            </div>
            <div>
              <label className="etiqueta" htmlFor="c-num">Número *</label>
              <input
                id="c-num" className="campo" required pattern="[0-9]+"
                value={formulario.numeroDocumento}
                onChange={(e) => setFormulario({ ...formulario, numeroDocumento: e.target.value })}
              />
            </div>
            <div>
              <label className="etiqueta" htmlFor="c-dv">
                DV {formulario.tipoIdentificacion === '31' && '*'}
              </label>
              <input
                id="c-dv" className="campo" maxLength={1} pattern="[0-9]"
                required={formulario.tipoIdentificacion === '31'}
                value={formulario.digitoVerificacion}
                onChange={(e) => setFormulario({ ...formulario, digitoVerificacion: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="etiqueta" htmlFor="c-razon">Razón social / nombre *</label>
            <input
              id="c-razon" className="campo" required maxLength={255}
              value={formulario.razonSocial}
              onChange={(e) => setFormulario({ ...formulario, razonSocial: e.target.value })}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="etiqueta" htmlFor="c-persona">Tipo de persona</label>
              <select
                id="c-persona" className="campo" value={formulario.tipoPersona}
                onChange={(e) => setFormulario({ ...formulario, tipoPersona: e.target.value })}
              >
                <option value="1">1 — Jurídica</option>
                <option value="2">2 — Natural</option>
              </select>
            </div>
            <div>
              <label className="etiqueta" htmlFor="c-regimen">Régimen</label>
              <select
                id="c-regimen" className="campo" value={formulario.regimenFiscal}
                onChange={(e) => setFormulario({ ...formulario, regimenFiscal: e.target.value })}
              >
                <option value="48">48 — Responsable de IVA</option>
                <option value="49">49 — No responsable</option>
              </select>
            </div>
            <div>
              <label className="etiqueta" htmlFor="c-resp">Responsabilidades</label>
              <input
                id="c-resp" className="campo" value={formulario.responsabilidades}
                onChange={(e) => setFormulario({ ...formulario, responsabilidades: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="etiqueta" htmlFor="c-dir">Dirección</label>
              <input
                id="c-dir" className="campo" value={formulario.direccion}
                onChange={(e) => setFormulario({ ...formulario, direccion: e.target.value })}
              />
            </div>
            <div>
              <label className="etiqueta" htmlFor="c-mun">Municipio (DANE)</label>
              <select
                id="c-mun" className="campo" value={formulario.municipio}
                onChange={(e) => alCambiarMunicipio(e.target.value)}
              >
                <option value="">Seleccione…</option>
                {municipios.map((m) => (
                  <option key={m.codigo_dane} value={m.codigo_dane}>
                    {m.nombre} — {m.departamento_nombre}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Define la ubicación en el mapa de cobertura.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="etiqueta" htmlFor="c-mail">Correo</label>
              <input
                id="c-mail" type="email" className="campo" value={formulario.email}
                onChange={(e) => setFormulario({ ...formulario, email: e.target.value })}
              />
            </div>
            <div>
              <label className="etiqueta" htmlFor="c-tel">Teléfono</label>
              <input
                id="c-tel" className="campo" value={formulario.telefono}
                onChange={(e) => setFormulario({ ...formulario, telefono: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" className="btn-secundario" onClick={() => setModalAbierto(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primario" disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
