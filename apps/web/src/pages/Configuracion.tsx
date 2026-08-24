/**
 * Configuración (sólo admin): estado del sistema, resoluciones, usuarios y
 * bitácora de auditoría.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity, KeyRound, RefreshCw, ShieldCheck, UserPlus, Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { fmtFecha, fmtFechaHora, fmtNumero } from '@/lib/format';
import { Cargando, MensajeError, Modal } from '@/components/ui';
import { notificarError, useUi } from '@/store/ui';
import { useAuth } from '@/store/auth';
import type { EventoAuditoria, Salud, Sistema, Usuario } from '@/types';

type Pestana = 'sistema' | 'usuarios' | 'auditoria';

export function Configuracion() {
  const notificar = useUi((s) => s.notificar);
  const yo = useAuth((s) => s.usuario);

  const [pestana, setPestana] = useState<Pestana>('sistema');
  const [sistema, setSistema] = useState<Sistema | null>(null);
  const [salud, setSalud] = useState<Salud | null>(null);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [auditoria, setAuditoria] = useState<EventoAuditoria[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const [modalUsuario, setModalUsuario] = useState(false);
  const [nuevo, setNuevo] = useState({ email: '', nombre: '', password: '', rol: 'operador' });
  const [guardando, setGuardando] = useState(false);

  const [modalPassword, setModalPassword] = useState<Usuario | null>(null);
  const [passwordNueva, setPasswordNueva] = useState('');

  const cargar = useCallback(() => {
    setCargando(true);
    setError(null);
    Promise.all([
      api.get<Sistema>('/api/sistema'),
      fetch('/health').then((r) => r.json() as Promise<Salud>).catch(() => null),
      api.get<Usuario[]>('/api/auth/usuarios'),
      api.get<EventoAuditoria[]>('/api/auth/auditoria', { limite: 150 }),
    ])
      .then(([s, h, u, a]) => { setSistema(s); setSalud(h); setUsuarios(u); setAuditoria(a); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setCargando(false));
  }, []);

  useEffect(cargar, [cargar]);

  const crearUsuario = async (e: FormEvent) => {
    e.preventDefault();
    setGuardando(true);
    try {
      await api.post('/api/auth/usuarios', nuevo);
      notificar('exito', 'Usuario creado', nuevo.email);
      setModalUsuario(false);
      setNuevo({ email: '', nombre: '', password: '', rol: 'operador' });
      cargar();
    } catch (err) {
      notificarError(err, 'No se pudo crear el usuario');
    } finally {
      setGuardando(false);
    }
  };

  const alternarActivo = async (u: Usuario) => {
    try {
      await api.patch(`/api/auth/usuarios/${u.id}`, { activo: !u.activo });
      notificar('info', u.activo ? 'Usuario desactivado' : 'Usuario activado', u.email);
      cargar();
    } catch (err) { notificarError(err, 'No se pudo actualizar el usuario'); }
  };

  const cambiarRol = async (u: Usuario, rol: string) => {
    try {
      await api.patch(`/api/auth/usuarios/${u.id}`, { rol });
      notificar('info', 'Rol actualizado', `${u.email} → ${rol}`);
      cargar();
    } catch (err) { notificarError(err, 'No se pudo cambiar el rol'); }
  };

  const restablecer = async (e: FormEvent) => {
    e.preventDefault();
    if (!modalPassword) return;
    setGuardando(true);
    try {
      await api.post(`/api/auth/usuarios/${modalPassword.id}/restablecer-password`, { passwordNueva });
      notificar('exito', 'Contraseña restablecida', modalPassword.email);
      setModalPassword(null);
      setPasswordNueva('');
    } catch (err) {
      notificarError(err, 'No se pudo restablecer la contraseña');
    } finally {
      setGuardando(false);
    }
  };

  if (cargando && !sistema) return <Cargando texto="Cargando configuración…" />;
  if (error) return <MensajeError mensaje={error} onReintentar={cargar} />;

  const PESTANAS: Array<[Pestana, string, typeof Activity]> = [
    ['sistema', 'Sistema', Activity],
    ['usuarios', 'Usuarios', Users],
    ['auditoria', 'Auditoría', ShieldCheck],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Configuración</h1>
          <p className="text-sm text-slate-500">Estado del sistema, personal y trazabilidad</p>
        </div>
        <button type="button" onClick={cargar} className="btn-secundario">
          <RefreshCw className="h-4 w-4" aria-hidden /> Actualizar
        </button>
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {PESTANAS.map(([clave, texto, Icono]) => (
          <button
            key={clave} type="button" onClick={() => setPestana(clave)}
            className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              pestana === clave
                ? 'border-marca-600 text-marca-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icono className="h-4 w-4" aria-hidden /> {texto}
          </button>
        ))}
      </div>

      {/* ─── Sistema ─── */}
      {pestana === 'sistema' && sistema && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="tarjeta p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Estado de los servicios</h2>
            <dl className="space-y-2 text-sm">
              {[
                ['Ambiente DIAN', sistema.ambienteNombre, sistema.ambiente === '1' ? 'peligro' : 'ok'],
                ['Base de datos', salud?.mysql ?? '—', salud?.mysql === 'ok' ? 'ok' : 'peligro'],
                ['Certificado', salud?.certificado === 'ok'
                  ? `Vigente hasta ${fmtFecha(salud.certificadoVence)}`
                  : (salud?.certificado ?? '—'),
                  salud?.certificado === 'ok' ? 'ok' : 'peligro'],
                ['Representación gráfica', sistema.capacidades.pdf
                  ? 'PDF con Chrome del sistema'
                  : 'HTML imprimible (sin Chrome)',
                  sistema.capacidades.pdf ? 'ok' : 'alerta'],
                ['Set de pruebas DIAN', sistema.capacidades.setPruebas
                  ? 'DIAN_TEST_SET_ID configurado'
                  : 'Falta DIAN_TEST_SET_ID',
                  sistema.capacidades.setPruebas ? 'ok' : (sistema.ambiente === '2' ? 'alerta' : 'ok')],
              ].map(([etiqueta, valor, tono]) => (
                <div key={String(etiqueta)} className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500">{etiqueta}</dt>
                  <dd className={`text-right font-medium ${
                    tono === 'ok' ? 'text-emerald-700'
                      : tono === 'alerta' ? 'text-amber-700' : 'text-rose-700'
                  }`}>
                    {valor}
                  </dd>
                </div>
              ))}
            </dl>
            {salud?.certificadoSujeto && (
              <p className="mt-3 break-words border-t border-slate-100 pt-2 font-mono text-[11px] text-slate-500">
                {salud.certificadoSujeto}
              </p>
            )}
          </div>

          <div className="tarjeta p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Emisor</h2>
            <dl className="space-y-2 text-sm">
              {[
                ['Razón social', sistema.emisor.razonSocial],
                ['NIT', `${sistema.emisor.nit}-${sistema.emisor.dv}`],
                ['Dirección', sistema.emisor.direccion],
                ['Correo', sistema.emisor.email],
                ['Teléfono', sistema.emisor.telefono],
              ].map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-3">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
              Estos valores vienen del archivo <code>.env</code> de la API.
            </p>
          </div>

          <div className="tarjeta overflow-hidden lg:col-span-2">
            <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
              Resoluciones de numeración
            </h2>
            <div className="overflow-x-auto">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Resolución</th><th>Prefijo</th><th>Tipo</th>
                    <th className="text-right">Rango</th><th className="text-right">Actual</th>
                    <th>Vigencia</th><th className="text-center">Clave técnica</th><th className="text-center">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {sistema.resoluciones.map((r) => (
                    <tr key={r.id}>
                      <td className="text-slate-800">{r.numero_resolucion}</td>
                      <td className="font-medium text-slate-900">{r.prefijo || '—'}</td>
                      <td className="text-slate-600">{r.tipo_documento}</td>
                      <td className="whitespace-nowrap text-right tabular-nums text-slate-600">
                        {fmtNumero(r.rango_desde)} – {fmtNumero(r.rango_hasta)}
                      </td>
                      <td className="text-right tabular-nums text-slate-900">
                        {fmtNumero(r.consecutivo_actual)}
                      </td>
                      <td className="whitespace-nowrap text-slate-600">
                        {fmtFecha(r.fecha_desde)} – {fmtFecha(r.fecha_hasta)}
                      </td>
                      <td className="text-center">
                        {r.clave_tecnica
                          ? <span className="insignia bg-emerald-50 text-emerald-700 ring-emerald-200">Sí</span>
                          : <span className="insignia bg-slate-100 text-slate-600 ring-slate-200">No aplica</span>}
                      </td>
                      <td className="text-center">
                        {r.activa
                          ? <span className="insignia bg-emerald-50 text-emerald-700 ring-emerald-200">Activa</span>
                          : <span className="insignia bg-slate-100 text-slate-600 ring-slate-200">Inactiva</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
              La clave técnica se administra directamente en la base de datos: es un secreto
              que no debe editarse desde la interfaz.
            </p>
          </div>
        </div>
      )}

      {/* ─── Usuarios ─── */}
      {pestana === 'usuarios' && (
        <div className="tarjeta overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Personal con acceso</h2>
            <button type="button" onClick={() => setModalUsuario(true)} className="btn-primario text-xs">
              <UserPlus className="h-3.5 w-3.5" aria-hidden /> Nuevo usuario
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Nombre</th><th>Correo</th><th>Rol</th>
                  <th>Último acceso</th><th className="text-center">Estado</th><th className="w-px" />
                </tr>
              </thead>
              <tbody>
                {usuarios.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium text-slate-900">{u.nombre}</td>
                    <td className="text-slate-600">{u.email}</td>
                    <td>
                      <select
                        className="campo px-2 py-1 text-xs" value={u.rol}
                        disabled={u.id === yo?.id}
                        onChange={(e) => cambiarRol(u, e.target.value)}
                      >
                        <option value="operador">operador</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="whitespace-nowrap text-slate-500">{fmtFechaHora(u.ultimoAcceso)}</td>
                    <td className="text-center">
                      {u.activo
                        ? <span className="insignia bg-emerald-50 text-emerald-700 ring-emerald-200">Activo</span>
                        : <span className="insignia bg-slate-100 text-slate-600 ring-slate-200">Inactivo</span>}
                    </td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <button
                          type="button" onClick={() => setModalPassword(u)}
                          className="btn-sutil p-1.5" title="Restablecer contraseña"
                        >
                          <KeyRound className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                          type="button" onClick={() => alternarActivo(u)}
                          className="btn-secundario px-2 py-1 text-xs" disabled={u.id === yo?.id}
                        >
                          {u.activo ? 'Desactivar' : 'Activar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── Auditoría ─── */}
      {pestana === 'auditoria' && (
        <div className="tarjeta overflow-hidden">
          <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
            Bitácora de acciones ({auditoria.length})
          </h2>
          <div className="max-h-[600px] overflow-auto">
            <table className="tabla">
              <thead className="sticky top-0">
                <tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Entidad</th><th>Detalle</th><th>IP</th></tr>
              </thead>
              <tbody>
                {auditoria.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap text-slate-600">{fmtFechaHora(e.creado_en)}</td>
                    <td className="text-slate-800">{e.usuario_email ?? '—'}</td>
                    <td>
                      <span className={`insignia ${
                        e.accion.includes('FALLIDO')
                          ? 'bg-rose-50 text-rose-700 ring-rose-200'
                          : 'bg-slate-100 text-slate-700 ring-slate-200'
                      }`}>
                        {e.accion}
                      </span>
                    </td>
                    <td className="text-slate-600">
                      {e.entidad ? `${e.entidad}#${e.entidad_id}` : '—'}
                    </td>
                    <td className="max-w-[260px] truncate text-slate-600">{e.detalle ?? '—'}</td>
                    <td className="whitespace-nowrap text-slate-500">{e.ip ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── Modales ─── */}
      <Modal abierto={modalUsuario} titulo="Nuevo usuario" onCerrar={() => setModalUsuario(false)}>
        <form onSubmit={crearUsuario} className="space-y-3">
          <div>
            <label className="etiqueta" htmlFor="u-nombre">Nombre *</label>
            <input
              id="u-nombre" className="campo" required minLength={2}
              value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
            />
          </div>
          <div>
            <label className="etiqueta" htmlFor="u-email">Correo *</label>
            <input
              id="u-email" type="email" className="campo" required
              value={nuevo.email} onChange={(e) => setNuevo({ ...nuevo, email: e.target.value })}
            />
          </div>
          <div>
            <label className="etiqueta" htmlFor="u-pass">Contraseña *</label>
            <input
              id="u-pass" type="password" className="campo" required minLength={10}
              value={nuevo.password} onChange={(e) => setNuevo({ ...nuevo, password: e.target.value })}
            />
            <p className="mt-1 text-[11px] text-slate-500">Mínimo 10 caracteres, con letras y números.</p>
          </div>
          <div>
            <label className="etiqueta" htmlFor="u-rol">Rol</label>
            <select
              id="u-rol" className="campo" value={nuevo.rol}
              onChange={(e) => setNuevo({ ...nuevo, rol: e.target.value })}
            >
              <option value="operador">operador — emite y consulta</option>
              <option value="admin">admin — además configura y gestiona usuarios</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" className="btn-secundario" onClick={() => setModalUsuario(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primario" disabled={guardando}>
              {guardando ? 'Creando…' : 'Crear usuario'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        abierto={modalPassword !== null}
        titulo={`Restablecer contraseña — ${modalPassword?.email ?? ''}`}
        onCerrar={() => { setModalPassword(null); setPasswordNueva(''); }}
      >
        <form onSubmit={restablecer} className="space-y-3">
          <div>
            <label className="etiqueta" htmlFor="p-nueva">Nueva contraseña *</label>
            <input
              id="p-nueva" type="password" className="campo" required minLength={10}
              value={passwordNueva} onChange={(e) => setPasswordNueva(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button" className="btn-secundario"
              onClick={() => { setModalPassword(null); setPasswordNueva(''); }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn-peligro" disabled={guardando}>
              {guardando ? 'Aplicando…' : 'Restablecer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
