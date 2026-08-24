/**
 * Emisión de facturas de venta y notas de ajuste.
 *
 * Los totales se calculan en el cliente sólo para dar retroalimentación
 * inmediata; la cifra que vale es la que recalcula el backend, porque es la
 * que entra en el CUFE y en el XML.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Plus, Send, Trash2, UserSearch } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { fmtMonedaExacta } from '@/lib/format';
import { Modal } from '@/components/ui';
import { notificarError, useUi } from '@/store/ui';
import type {
  Cliente, ItemFormulario, Municipio, Pagina, ResultadoEmision, Sistema,
} from '@/types';

type Modo = 'factura' | 'nota-credito' | 'nota-debito';

const RUTA: Record<Modo, string> = {
  factura: '/api/facturas',
  'nota-credito': '/api/facturas/notas-credito',
  'nota-debito': '/api/facturas/notas-debito',
};

/** Catálogo 2 DIAN (nota crédito). */
const CORRECCION_NC = [
  ['1', 'Devolución parcial de bienes'],
  ['2', 'Anulación de la factura'],
  ['3', 'Rebaja o descuento parcial'],
  ['4', 'Ajuste de precio'],
  ['5', 'Rescisión'],
  ['6', 'Otros'],
] as const;

/** Catálogo 3 DIAN (nota débito). */
const CORRECCION_ND = [
  ['1', 'Intereses'],
  ['2', 'Gastos por cobrar'],
  ['3', 'Cambio del valor'],
  ['4', 'Otros'],
] as const;

const ITEM_VACIO: ItemFormulario = {
  codigo: '', descripcion: '', cantidad: 1, unidadMedida: '94',
  valorUnitario: 0, descuento: 0, porcentajeIva: 19, porcentajeInc: 0,
};

const ADQUIRIENTE_VACIO = {
  tipoIdentificacion: '31', numeroDocumento: '', digitoVerificacion: '',
  razonSocial: '', tipoPersona: '1', regimenFiscal: '48', responsabilidades: 'O-13',
  direccion: '', municipio: '', departamento: '', pais: 'CO', email: '', telefono: '',
};

export function Emitir() {
  const navegar = useNavigate();
  const notificar = useUi((s) => s.notificar);
  const [params] = useSearchParams();

  const [modo, setModo] = useState<Modo>('factura');
  const [adquiriente, setAdquiriente] = useState({ ...ADQUIRIENTE_VACIO });
  const [items, setItems] = useState<ItemFormulario[]>([{ ...ITEM_VACIO }]);
  const [pago, setPago] = useState({ formaPago: '1', medioPago: '10', diasPlazo: 30 });
  const [notas, setNotas] = useState('');
  const [notificarCliente, setNotificarCliente] = useState(true);
  const [referenciaId, setReferenciaId] = useState(params.get('referencia') ?? '');
  const [codigoCorreccion, setCodigoCorreccion] = useState('1');
  const [razonNota, setRazonNota] = useState('');

  const [municipios, setMunicipios] = useState<Municipio[]>([]);
  const [sistema, setSistema] = useState<Sistema | null>(null);
  const [modoPrueba, setModoPrueba] = useState(false);
  const [buscadorAbierto, setBuscadorAbierto] = useState(false);
  const [busquedaCliente, setBusquedaCliente] = useState('');
  const [resultados, setResultados] = useState<Cliente[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [errores, setErrores] = useState<Array<{ campo: string; mensaje: string }>>([]);

  useEffect(() => {
    api.get<Municipio[]>('/api/clientes/municipios').then(setMunicipios).catch(() => setMunicipios([]));
  }, []);

  useEffect(() => {
    api.get<Sistema>('/api/sistema').then(setSistema).catch(() => setSistema(null));
  }, []);

  // ─── Totales de referencia (el backend recalcula) ─────────────────────────
  const totales = useMemo(() => {
    let subtotal = 0, iva = 0, inc = 0;
    for (const it of items) {
      const bruto = (Number(it.cantidad) || 0) * (Number(it.valorUnitario) || 0);
      const base = Math.max(0, bruto - (Number(it.descuento) || 0));
      subtotal += base;
      iva += base * ((Number(it.porcentajeIva) || 0) / 100);
      inc += base * ((Number(it.porcentajeInc) || 0) / 100);
    }
    const redondear = (v: number) => Math.round(v * 100) / 100;
    return {
      subtotal: redondear(subtotal), iva: redondear(iva), inc: redondear(inc),
      total: redondear(subtotal + iva + inc),
    };
  }, [items]);

  const actualizarItem = (i: number, campo: keyof ItemFormulario, valor: string | number) => {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [campo]: valor } : it)));
  };

  const buscarClientes = async (texto: string) => {
    setBusquedaCliente(texto);
    if (texto.trim().length < 2) { setResultados([]); return; }
    try {
      const p = await api.get<Pagina<Cliente>>('/api/clientes', { busqueda: texto, porPagina: 8 });
      setResultados(p.datos);
    } catch { setResultados([]); }
  };

  const elegirCliente = (c: Cliente) => {
    setAdquiriente({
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
    setBuscadorAbierto(false);
    setBusquedaCliente('');
    setResultados([]);
  };

  const alCambiarMunicipio = (codigo: string) => {
    const m = municipios.find((x) => x.codigo_dane === codigo);
    setAdquiriente((a) => ({ ...a, municipio: codigo, departamento: m?.departamento ?? '' }));
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErrores([]);
    setEnviando(true);

    const cuerpo: Record<string, unknown> = {
      adquiriente: {
        ...adquiriente,
        digitoVerificacion: adquiriente.digitoVerificacion || undefined,
        direccion: adquiriente.direccion || undefined,
        municipio: adquiriente.municipio || undefined,
        departamento: adquiriente.departamento || undefined,
        email: adquiriente.email || undefined,
        telefono: adquiriente.telefono || undefined,
      },
      items: items.map((it) => ({ ...it, codigo: it.codigo || undefined })),
      notificar: notificarCliente,
      notas: notas.trim() ? [notas.trim()] : undefined,
      modoPrueba,
    };

    if (modo === 'factura') {
      cuerpo.pago = {
        formaPago: pago.formaPago,
        medioPago: pago.medioPago,
        diasPlazo: pago.formaPago === '2' ? Number(pago.diasPlazo) : undefined,
      };
    } else {
      cuerpo.referenciaId = Number(referenciaId);
      cuerpo.codigoCorreccion = codigoCorreccion;
      cuerpo.razonNota = razonNota;
    }

    try {
      const r = await api.post<ResultadoEmision>(RUTA[modo], cuerpo);
      if (modoPrueba && r.estado === 'ENVIADO') {
        notificar('info', `${r.numeroDocumento} enviado al set de pruebas`,
          'Es un proceso asíncrono: use "Consultar DIAN" en el detalle en unos minutos para ver el veredicto.');
      } else if (r.estado === 'APROBADO') {
        notificar('exito', `${r.numeroDocumento} aprobado por la DIAN`, r.mensaje ?? undefined);
      } else if (r.estado === 'CONTINGENCIA') {
        notificar('alerta', `${r.numeroDocumento} quedó en contingencia`,
          'La DIAN no respondió. El documento se reenviará automáticamente.');
      } else {
        notificar('error', `${r.numeroDocumento} fue rechazado`,
          r.errores.join(' · ') || r.mensaje || undefined);
      }
      navegar(`/facturas/${r.id}`);
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) {
        setErrores(err.details as Array<{ campo: string; mensaje: string }>);
      }
      notificarError(err, 'No se pudo emitir el documento');
    } finally {
      setEnviando(false);
    }
  };

  const esNota = modo !== 'factura';
  const correcciones = modo === 'nota-credito' ? CORRECCION_NC : CORRECCION_ND;

  return (
    <form onSubmit={enviar} className="space-y-4 pb-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Emitir documento</h1>
        <p className="text-sm text-slate-500">
          Se calcula el CUFE, se firma con XAdES-EPES y se envía a validación previa.
        </p>
      </div>

      {/* ─── Tipo ─── */}
      <div className="tarjeta p-3">
        <div className="flex flex-wrap gap-2">
          {([
            ['factura', 'Factura de venta'],
            ['nota-credito', 'Nota crédito'],
            ['nota-debito', 'Nota débito'],
          ] as const).map(([valor, texto]) => (
            <button
              key={valor} type="button"
              onClick={() => { setModo(valor); setCodigoCorreccion('1'); }}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                modo === valor
                  ? 'bg-marca-600 text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {texto}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Set de pruebas de habilitación ─── */}
      {sistema?.ambiente === '2' && (
        <div className="tarjeta border-amber-200 bg-amber-50 p-3">
          <label className="flex items-start gap-2 text-sm text-amber-900">
            <input
              type="checkbox" className="mt-0.5 h-4 w-4 rounded border-amber-300 text-marca-600"
              checked={modoPrueba}
              disabled={!sistema.capacidades.setPruebas}
              onChange={(e) => setModoPrueba(e.target.checked)}
            />
            <span>
              <span className="font-medium">Enviar como documento del set de pruebas de habilitación</span>
              <span className="block text-xs text-amber-800">
                Usa <code>SendTestSetAsync</code> en lugar de <code>SendBillSync</code>. La DIAN
                sólo confirma la recepción de inmediato (proceso asíncrono); el veredicto se
                consulta después con &quot;Consultar DIAN&quot; en el detalle del documento. No se
                notifica al adquiriente.
              </span>
              {!sistema.capacidades.setPruebas && (
                <span className="mt-1 block text-xs font-medium text-rose-700">
                  Deshabilitado: falta DIAN_TEST_SET_ID en la configuración de la API. Ese valor
                  lo entrega la DIAN al registrarse como facturador con software propio en el
                  portal de habilitación (MUISCA).
                </span>
              )}
            </span>
          </label>
        </div>
      )}

      {errores.length > 0 && (
        <div className="tarjeta border-rose-200 bg-rose-50 p-3">
          <p className="text-sm font-medium text-rose-900">Revise estos campos:</p>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs text-rose-800">
            {errores.map((e, i) => <li key={i}><code>{e.campo}</code>: {e.mensaje}</li>)}
          </ul>
        </div>
      )}

      {/* ─── Referencia (notas) ─── */}
      {esNota && (
        <div className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Documento que se ajusta</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="etiqueta" htmlFor="referenciaId">ID del documento *</label>
              <input
                id="referenciaId" className="campo" type="number" required min={1}
                value={referenciaId} onChange={(e) => setReferenciaId(e.target.value)}
                placeholder="Ej. 12"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                El identificador interno de la factura aprobada.
              </p>
            </div>
            <div>
              <label className="etiqueta" htmlFor="codigoCorreccion">Motivo (catálogo DIAN) *</label>
              <select
                id="codigoCorreccion" className="campo" value={codigoCorreccion}
                onChange={(e) => setCodigoCorreccion(e.target.value)}
              >
                {correcciones.map(([v, t]) => <option key={v} value={v}>{v} — {t}</option>)}
              </select>
            </div>
            <div>
              <label className="etiqueta" htmlFor="razonNota">Descripción del ajuste *</label>
              <input
                id="razonNota" className="campo" required maxLength={255}
                value={razonNota} onChange={(e) => setRazonNota(e.target.value)}
                placeholder="Ej. Devolución de 2 unidades"
              />
            </div>
          </div>
        </div>
      )}

      {/* ─── Adquiriente ─── */}
      <div className="tarjeta p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Adquiriente</h2>
          <button type="button" onClick={() => setBuscadorAbierto(true)} className="btn-secundario text-xs">
            <UserSearch className="h-3.5 w-3.5" aria-hidden /> Buscar cliente
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="etiqueta" htmlFor="tipoId">Tipo de identificación</label>
            <select
              id="tipoId" className="campo" value={adquiriente.tipoIdentificacion}
              onChange={(e) => setAdquiriente({ ...adquiriente, tipoIdentificacion: e.target.value })}
            >
              <option value="31">31 — NIT</option>
              <option value="13">13 — Cédula de ciudadanía</option>
              <option value="22">22 — Cédula de extranjería</option>
              <option value="41">41 — Pasaporte</option>
              <option value="42">42 — Documento extranjero</option>
            </select>
          </div>
          <div>
            <label className="etiqueta" htmlFor="numDoc">Número *</label>
            <input
              id="numDoc" className="campo" required pattern="[0-9]+"
              value={adquiriente.numeroDocumento}
              onChange={(e) => setAdquiriente({ ...adquiriente, numeroDocumento: e.target.value })}
              placeholder="900123456"
            />
          </div>
          <div>
            <label className="etiqueta" htmlFor="dv">
              Dígito de verificación {adquiriente.tipoIdentificacion === '31' && '*'}
            </label>
            <input
              id="dv" className="campo" maxLength={1} pattern="[0-9]"
              required={adquiriente.tipoIdentificacion === '31'}
              value={adquiriente.digitoVerificacion}
              onChange={(e) => setAdquiriente({ ...adquiriente, digitoVerificacion: e.target.value })}
            />
          </div>
          <div>
            <label className="etiqueta" htmlFor="regimen">Régimen</label>
            <select
              id="regimen" className="campo" value={adquiriente.regimenFiscal}
              onChange={(e) => setAdquiriente({ ...adquiriente, regimenFiscal: e.target.value })}
            >
              <option value="48">48 — Responsable de IVA</option>
              <option value="49">49 — No responsable de IVA</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="etiqueta" htmlFor="razon">Razón social / nombre *</label>
            <input
              id="razon" className="campo" required maxLength={255}
              value={adquiriente.razonSocial}
              onChange={(e) => setAdquiriente({ ...adquiriente, razonSocial: e.target.value })}
            />
          </div>
          <div>
            <label className="etiqueta" htmlFor="tipoPersona">Tipo de persona</label>
            <select
              id="tipoPersona" className="campo" value={adquiriente.tipoPersona}
              onChange={(e) => setAdquiriente({ ...adquiriente, tipoPersona: e.target.value })}
            >
              <option value="1">1 — Jurídica</option>
              <option value="2">2 — Natural</option>
            </select>
          </div>
          <div>
            <label className="etiqueta" htmlFor="resp">Responsabilidades</label>
            <input
              id="resp" className="campo" value={adquiriente.responsabilidades}
              onChange={(e) => setAdquiriente({ ...adquiriente, responsabilidades: e.target.value })}
              placeholder="O-13 o R-99-PN"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="etiqueta" htmlFor="dir">Dirección</label>
            <input
              id="dir" className="campo" value={adquiriente.direccion}
              onChange={(e) => setAdquiriente({ ...adquiriente, direccion: e.target.value })}
            />
          </div>
          <div>
            <label className="etiqueta" htmlFor="mun">Municipio (DANE)</label>
            <select
              id="mun" className="campo" value={adquiriente.municipio}
              onChange={(e) => alCambiarMunicipio(e.target.value)}
            >
              <option value="">Seleccione…</option>
              {municipios.map((m) => (
                <option key={m.codigo_dane} value={m.codigo_dane}>
                  {m.nombre} — {m.departamento_nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="etiqueta" htmlFor="tel">Teléfono</label>
            <input
              id="tel" className="campo" value={adquiriente.telefono}
              onChange={(e) => setAdquiriente({ ...adquiriente, telefono: e.target.value })}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="etiqueta" htmlFor="mail">
              Correo {notificarCliente && '(obligatorio para notificar)'}
            </label>
            <input
              id="mail" type="email" className="campo" required={notificarCliente}
              value={adquiriente.email}
              onChange={(e) => setAdquiriente({ ...adquiriente, email: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* ─── Ítems ─── */}
      <div className="tarjeta overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Detalle</h2>
          <button
            type="button" className="btn-secundario text-xs"
            onClick={() => setItems((p) => [...p, { ...ITEM_VACIO }])}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> Agregar ítem
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="tabla">
            <thead>
              <tr>
                <th className="w-24">Código</th>
                <th className="min-w-[200px]">Descripción *</th>
                <th className="w-20 text-right">Cant. *</th>
                <th className="w-20">U.M.</th>
                <th className="w-28 text-right">Vr. unitario *</th>
                <th className="w-24 text-right">Descuento</th>
                <th className="w-20 text-right">IVA %</th>
                <th className="w-28 text-right">Total</th>
                <th className="w-px" />
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => {
                const bruto = (Number(it.cantidad) || 0) * (Number(it.valorUnitario) || 0);
                const base = Math.max(0, bruto - (Number(it.descuento) || 0));
                const total = base * (1 + (Number(it.porcentajeIva) || 0) / 100
                  + (Number(it.porcentajeInc) || 0) / 100);
                return (
                  <tr key={i}>
                    <td><input className="campo px-2 py-1 text-xs" value={it.codigo}
                      onChange={(e) => actualizarItem(i, 'codigo', e.target.value)} /></td>
                    <td><input className="campo px-2 py-1 text-xs" required value={it.descripcion}
                      onChange={(e) => actualizarItem(i, 'descripcion', e.target.value)} /></td>
                    <td><input className="campo px-2 py-1 text-right text-xs" type="number" required
                      min="0.000001" step="any" value={it.cantidad}
                      onChange={(e) => actualizarItem(i, 'cantidad', Number(e.target.value))} /></td>
                    <td><input className="campo px-2 py-1 text-xs" value={it.unidadMedida}
                      onChange={(e) => actualizarItem(i, 'unidadMedida', e.target.value)} /></td>
                    <td><input className="campo px-2 py-1 text-right text-xs" type="number" required
                      min="0" step="any" value={it.valorUnitario}
                      onChange={(e) => actualizarItem(i, 'valorUnitario', Number(e.target.value))} /></td>
                    <td><input className="campo px-2 py-1 text-right text-xs" type="number"
                      min="0" step="any" value={it.descuento}
                      onChange={(e) => actualizarItem(i, 'descuento', Number(e.target.value))} /></td>
                    <td><input className="campo px-2 py-1 text-right text-xs" type="number"
                      min="0" max="100" step="any" value={it.porcentajeIva}
                      onChange={(e) => actualizarItem(i, 'porcentajeIva', Number(e.target.value))} /></td>
                    <td className="whitespace-nowrap text-right text-xs font-medium tabular-nums text-slate-900">
                      {fmtMonedaExacta(total)}
                    </td>
                    <td>
                      <button
                        type="button" className="btn-sutil p-1 text-rose-500"
                        disabled={items.length === 1} title="Quitar ítem"
                        onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ─── Pago, notas y resumen ─── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="tarjeta space-y-3 p-4 lg:col-span-2">
          {!esNota && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="etiqueta" htmlFor="formaPago">Forma de pago</label>
                <select
                  id="formaPago" className="campo" value={pago.formaPago}
                  onChange={(e) => setPago({ ...pago, formaPago: e.target.value })}
                >
                  <option value="1">1 — Contado</option>
                  <option value="2">2 — Crédito</option>
                </select>
              </div>
              <div>
                <label className="etiqueta" htmlFor="medioPago">Medio de pago</label>
                <select
                  id="medioPago" className="campo" value={pago.medioPago}
                  onChange={(e) => setPago({ ...pago, medioPago: e.target.value })}
                >
                  <option value="10">10 — Efectivo</option>
                  <option value="31">31 — Transferencia</option>
                  <option value="47">47 — Débito</option>
                  <option value="48">48 — Tarjeta crédito</option>
                  <option value="49">49 — Tarjeta débito</option>
                  <option value="20">20 — Cheque</option>
                </select>
              </div>
              {pago.formaPago === '2' && (
                <div>
                  <label className="etiqueta" htmlFor="plazo">Días de plazo</label>
                  <input
                    id="plazo" type="number" className="campo" min={0} max={3650}
                    value={pago.diasPlazo}
                    onChange={(e) => setPago({ ...pago, diasPlazo: Number(e.target.value) })}
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="etiqueta" htmlFor="notas">Nota del documento (opcional)</label>
            <textarea
              id="notas" className="campo" rows={2} maxLength={500}
              value={notas} onChange={(e) => setNotas(e.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox" className="h-4 w-4 rounded border-slate-300 text-marca-600"
              checked={notificarCliente}
              onChange={(e) => setNotificarCliente(e.target.checked)}
            />
            Enviar al adquiriente el PDF y el ZIP con el XML legal tras la aprobación
          </label>
        </div>

        <div className="tarjeta p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Totales estimados</h2>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt>
              <dd className="tabular-nums">{fmtMonedaExacta(totales.subtotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">IVA</dt>
              <dd className="tabular-nums">{fmtMonedaExacta(totales.iva)}</dd></div>
            {totales.inc > 0 && (
              <div className="flex justify-between"><dt className="text-slate-500">Impoconsumo</dt>
                <dd className="tabular-nums">{fmtMonedaExacta(totales.inc)}</dd></div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold">
              <dt>Total</dt><dd className="tabular-nums">{fmtMonedaExacta(totales.total)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-[11px] leading-snug text-slate-500">
            Cálculo de referencia. El backend lo recalcula con redondeo half-up
            antes de generar el CUFE.
          </p>

          <button type="submit" className="btn-primario mt-4 w-full" disabled={enviando}>
            {enviando
              ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Emitiendo…</>
              : <><Send className="h-4 w-4" aria-hidden /> Emitir y enviar a la DIAN</>}
          </button>
        </div>
      </div>

      {/* ─── Buscador de clientes ─── */}
      <Modal abierto={buscadorAbierto} titulo="Buscar cliente" onCerrar={() => setBuscadorAbierto(false)}>
        <input
          className="campo" autoFocus placeholder="Razón social, NIT o correo…"
          value={busquedaCliente} onChange={(e) => void buscarClientes(e.target.value)}
        />
        <ul className="mt-3 space-y-1">
          {resultados.map((c) => (
            <li key={c.id}>
              <button
                type="button" onClick={() => elegirCliente(c)}
                className="w-full rounded-lg border border-slate-200 p-2.5 text-left hover:bg-slate-50"
              >
                <p className="text-sm font-medium text-slate-900">{c.razon_social}</p>
                <p className="text-xs text-slate-500">
                  {c.numero_documento}{c.digito_verificacion && `-${c.digito_verificacion}`}
                  {c.email && ` · ${c.email}`}
                </p>
              </button>
            </li>
          ))}
          {busquedaCliente.length >= 2 && resultados.length === 0 && (
            <li className="py-4 text-center text-sm text-slate-500">Sin coincidencias</li>
          )}
        </ul>
      </Modal>
    </form>
  );
}
