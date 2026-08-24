/**
 * Detalle de un documento: totales, ítems, trazabilidad DIAN y artefactos
 * (XML firmado, ApplicationResponse, representación gráfica).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Download, ExternalLink, FileCode2, Mail, Printer, RefreshCw,
} from 'lucide-react';
import { abrirRecursoProtegido, api } from '@/lib/api';
import { ETIQUETA_TIPO, fmtFecha, fmtFechaHora, fmtMonedaExacta, fmtNumero } from '@/lib/format';
import { Cargando, EstadoBadge, MensajeError } from '@/components/ui';
import { notificarError, useUi } from '@/store/ui';
import type { FacturaDetalle as Detalle } from '@/types';

function Dato({ etiqueta, valor, mono }: { etiqueta: string; valor: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{etiqueta}</dt>
      <dd className={`mt-0.5 break-words text-sm text-slate-900 ${mono ? 'font-mono text-xs' : ''}`}>
        {valor}
      </dd>
    </div>
  );
}

export function FacturaDetalle() {
  const { id } = useParams<{ id: string }>();
  const notificar = useUi((s) => s.notificar);

  const [doc, setDoc] = useState<Detalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const cargar = useCallback(() => {
    if (!id) return;
    setCargando(true);
    setError(null);
    api.get<Detalle>(`/api/facturas/${id}`)
      .then(setDoc)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setCargando(false));
  }, [id]);

  useEffect(cargar, [cargar]);

  const accion = async (clave: string, fn: () => Promise<void>) => {
    setOcupado(clave);
    try { await fn(); } finally { setOcupado(null); }
  };

  if (cargando && !doc) return <Cargando texto="Cargando documento…" />;
  if (error) return <MensajeError mensaje={error} onReintentar={cargar} />;
  if (!doc) return null;

  const consultarDian = () => accion('dian', async () => {
    try {
      await api.post(`/api/facturas/${doc.id}/consultar-dian`);
      notificar('exito', 'Estado actualizado desde la DIAN');
      cargar();
    } catch (e) { notificarError(e, 'No se pudo consultar la DIAN'); }
  });

  const reenviar = () => accion('email', async () => {
    try {
      await api.post(`/api/facturas/${doc.id}/reenviar-email`);
      notificar('exito', 'Notificación enviada', doc.adquiriente_email ?? undefined);
      cargar();
    } catch (e) { notificarError(e, 'No se pudo reenviar la notificación'); }
  });

  const verRepresentacion = () => accion('pdf', async () => {
    try {
      await abrirRecursoProtegido(`/api/facturas/${doc.id}/pdf`);
    } catch (e) { notificarError(e, 'No se pudo abrir la representación gráfica'); }
  });

  const descargar = (ruta: string, nombre: string, clave: string) => accion(clave, async () => {
    try {
      await abrirRecursoProtegido(ruta, nombre);
    } catch (e) { notificarError(e, 'No se pudo descargar el archivo'); }
  });

  return (
    <div className="space-y-4">
      {/* ─── Cabecera ─── */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/facturas" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-3 w-3" aria-hidden /> Documentos
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-slate-900">
            {doc.numero_documento}
            <EstadoBadge estado={doc.estado_dian} />
          </h1>
          <p className="text-sm text-slate-500">
            {ETIQUETA_TIPO[doc.tipo_documento]} · {fmtFecha(doc.fecha_emision)} {doc.hora_emision}
            {doc.creado_por_email && <> · emitido por {doc.creado_por_email}</>}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={verRepresentacion} className="btn-secundario" disabled={ocupado === 'pdf'}>
            <Printer className="h-4 w-4" aria-hidden /> Representación gráfica
          </button>
          {doc.tieneXml && (
            <button
              type="button" className="btn-secundario" disabled={ocupado === 'xml'}
              onClick={() => descargar(`/api/facturas/${doc.id}/xml`, doc.nombre_archivo_xml ?? `${doc.numero_documento}.xml`, 'xml')}
            >
              <Download className="h-4 w-4" aria-hidden /> XML firmado
            </button>
          )}
          {doc.tieneApplicationResponse && (
            <button
              type="button" className="btn-secundario" disabled={ocupado === 'ar'}
              onClick={() => descargar(`/api/facturas/${doc.id}/application-response`, `AR_${doc.numero_documento}.xml`, 'ar')}
            >
              <FileCode2 className="h-4 w-4" aria-hidden /> ApplicationResponse
            </button>
          )}
          <button type="button" onClick={consultarDian} className="btn-secundario" disabled={ocupado === 'dian'}>
            <RefreshCw className={`h-4 w-4 ${ocupado === 'dian' ? 'animate-spin' : ''}`} aria-hidden />
            Consultar DIAN
          </button>
          {doc.estado_dian === 'APROBADO' && doc.adquiriente_email && (
            <button type="button" onClick={reenviar} className="btn-primario" disabled={ocupado === 'email'}>
              <Mail className="h-4 w-4" aria-hidden /> Reenviar
            </button>
          )}
        </div>
      </div>

      {/* ─── Mensaje de la DIAN ─── */}
      {doc.mensaje_respuesta && (
        <div className={`tarjeta p-3 ${
          doc.estado_dian === 'APROBADO'
            ? 'border-emerald-200 bg-emerald-50'
            : 'border-rose-200 bg-rose-50'}`}
        >
          <p className="text-xs font-medium text-slate-700">
            Respuesta DIAN {doc.codigo_respuesta && `· código ${doc.codigo_respuesta}`}
          </p>
          <p className="mt-0.5 break-words text-sm text-slate-800">{doc.mensaje_respuesta}</p>
        </div>
      )}

      {doc.motivo_contingencia && doc.estado_dian === 'CONTINGENCIA' && (
        <div className="tarjeta border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-medium text-amber-900">En contingencia</p>
          <p className="mt-0.5 break-words text-sm text-amber-800">{doc.motivo_contingencia}</p>
          <p className="mt-1 text-xs text-amber-700">
            El consecutivo está reservado. El documento se reenviará automáticamente.
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* ─── Datos ─── */}
        <div className="tarjeta space-y-4 p-4">
          <div>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Adquiriente</h2>
            <dl className="space-y-2">
              <Dato etiqueta="Razón social" valor={doc.adquiriente_nombre} />
              <Dato etiqueta="Identificación" valor={doc.adquiriente_doc} />
              <Dato etiqueta="Correo" valor={doc.adquiriente_email ?? '—'} />
            </dl>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Trazabilidad</h2>
            <dl className="space-y-2">
              <Dato etiqueta={doc.tipo_codigo_unico} valor={doc.cufe} mono />
              {doc.cufe_referencia && (
                <Dato etiqueta="Documento referenciado" valor={doc.cufe_referencia} mono />
              )}
              {doc.razon_nota && <Dato etiqueta="Motivo del ajuste" valor={doc.razon_nota} />}
              <Dato etiqueta="Intentos de envío" valor={String(doc.intentos_envio)} />
              <Dato etiqueta="Notificación" valor={doc.email_enviado ? 'Enviada' : 'Pendiente'} />
            </dl>
            {doc.qr_data && (
              <a
                href={doc.qr_data} target="_blank" rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-xs text-marca-600 hover:underline"
              >
                Verificar en el catálogo DIAN
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            )}
          </div>
        </div>

        {/* ─── Ítems y totales ─── */}
        <div className="space-y-4 lg:col-span-2">
          <div className="tarjeta overflow-hidden">
            <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
              Detalle ({doc.items.length} {doc.items.length === 1 ? 'ítem' : 'ítems'})
            </h2>
            <div className="overflow-x-auto">
              <table className="tabla">
                <thead>
                  <tr>
                    <th className="w-10 text-center">#</th>
                    <th>Descripción</th>
                    <th className="text-right">Cant.</th>
                    <th className="text-right">Vr. unitario</th>
                    <th className="text-right">IVA</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.items.map((it) => (
                    <tr key={it.id}>
                      <td className="text-center text-slate-500">{it.linea}</td>
                      <td>
                        <p className="text-slate-800">{it.descripcion}</p>
                        {it.codigo && <p className="text-[11px] text-slate-500">{it.codigo}</p>}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums text-slate-600">
                        {fmtNumero(it.cantidad)} {it.unidad_medida}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums text-slate-600">
                        {fmtMonedaExacta(it.valor_unitario)}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums text-slate-600">
                        {Number(it.porcentaje_iva)}% · {fmtMonedaExacta(it.valor_iva)}
                      </td>
                      <td className="whitespace-nowrap text-right font-medium tabular-nums text-slate-900">
                        {fmtMonedaExacta(it.total_linea)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="tarjeta p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Totales</h2>
            <dl className="ml-auto max-w-sm space-y-1.5 text-sm">
              {[
                ['Subtotal', doc.subtotal],
                ['Descuentos', doc.total_descuentos],
                ['Cargos', doc.total_cargos],
                ['Base gravable', doc.total_base_imponible],
                ['IVA', doc.total_iva],
                ['Impoconsumo', doc.total_impoconsumo],
                ['ICA', doc.total_ica],
                ['Anticipos', doc.total_anticipos],
              ]
                .filter(([etiqueta, v]) =>
                  Number(v) !== 0 || etiqueta === 'Subtotal' || etiqueta === 'IVA')
                .map(([etiqueta, v]) => (
                  <div key={String(etiqueta)} className="flex justify-between gap-4">
                    <dt className="text-slate-500">{etiqueta}</dt>
                    <dd className="tabular-nums text-slate-800">{fmtMonedaExacta(v as number)}</dd>
                  </div>
                ))}
              <div className="flex justify-between gap-4 border-t border-slate-200 pt-2 text-base font-semibold">
                <dt className="text-slate-900">Total a pagar</dt>
                <dd className="tabular-nums text-slate-900">{fmtMonedaExacta(doc.total_a_pagar)}</dd>
              </div>
            </dl>
          </div>

          {/* ─── Bitácora ─── */}
          {doc.transacciones.length > 0 && (
            <div className="tarjeta overflow-hidden">
              <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
                Bitácora de comunicaciones con la DIAN
              </h2>
              <div className="overflow-x-auto">
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Fecha</th><th>Operación</th><th className="text-center">HTTP</th>
                      <th className="text-center">Resultado</th><th className="text-right">Duración</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.transacciones.map((t) => (
                      <tr key={t.id}>
                        <td className="whitespace-nowrap text-slate-600">{fmtFechaHora(t.creado_en)}</td>
                        <td className="text-slate-800">{t.operacion}</td>
                        <td className="text-center tabular-nums text-slate-600">{t.http_status ?? '—'}</td>
                        <td className="text-center">
                          {t.exitosa
                            ? <span className="insignia bg-emerald-50 text-emerald-700 ring-emerald-200">OK</span>
                            : <span className="insignia bg-rose-50 text-rose-700 ring-rose-200">Falló</span>}
                        </td>
                        <td className="whitespace-nowrap text-right tabular-nums text-slate-600">
                          {t.duracion_ms ? `${t.duracion_ms} ms` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
