/**
 * Cuenta propia: datos de la sesión y cambio de contraseña.
 */
import { useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtFechaHora } from '@/lib/format';
import { notificarError, useUi } from '@/store/ui';
import { useAuth } from '@/store/auth';

export function Cuenta() {
  const usuario = useAuth((s) => s.usuario);
  const notificar = useUi((s) => s.notificar);

  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cambiar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (nueva !== repetida) {
      setError('La confirmación no coincide con la nueva contraseña.');
      return;
    }

    setGuardando(true);
    try {
      await api.post('/api/auth/cambiar-password', {
        passwordActual: actual, passwordNueva: nueva,
      });
      notificar('exito', 'Contraseña actualizada');
      setActual(''); setNueva(''); setRepetida('');
    } catch (err) {
      notificarError(err, 'No se pudo cambiar la contraseña');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Mi cuenta</h1>
        <p className="text-sm text-slate-500">Datos de la sesión y seguridad</p>
      </div>

      <div className="tarjeta p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-marca-600" aria-hidden /> Perfil
        </h2>
        <dl className="space-y-2 text-sm">
          {[
            ['Nombre', usuario?.nombre ?? '—'],
            ['Correo', usuario?.email ?? '—'],
            ['Rol', usuario?.rol ?? '—'],
            ['Último acceso', fmtFechaHora(usuario?.ultimoAcceso)],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <form onSubmit={cambiar} className="tarjeta space-y-3 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <KeyRound className="h-4 w-4 text-marca-600" aria-hidden /> Cambiar contraseña
        </h2>

        <div>
          <label className="etiqueta" htmlFor="actual">Contraseña actual *</label>
          <input
            id="actual" type="password" className="campo" required autoComplete="current-password"
            value={actual} onChange={(e) => setActual(e.target.value)}
          />
        </div>
        <div>
          <label className="etiqueta" htmlFor="nueva">Nueva contraseña *</label>
          <input
            id="nueva" type="password" className="campo" required minLength={10}
            autoComplete="new-password"
            value={nueva} onChange={(e) => setNueva(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-slate-500">Mínimo 10 caracteres, con letras y números.</p>
        </div>
        <div>
          <label className="etiqueta" htmlFor="repetida">Confirmar nueva contraseña *</label>
          <input
            id="repetida" type="password" className="campo" required minLength={10}
            autoComplete="new-password"
            value={repetida} onChange={(e) => setRepetida(e.target.value)}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">
            {error}
          </p>
        )}

        <div className="flex justify-end border-t border-slate-200 pt-3">
          <button type="submit" className="btn-primario" disabled={guardando}>
            {guardando ? 'Aplicando…' : 'Cambiar contraseña'}
          </button>
        </div>
      </form>
    </div>
  );
}
