/**
 * Ingreso del personal. El token se guarda en el store de sesión.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Loader2, LogIn, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import type { RespuestaLogin, Salud } from '@/types';

export function Login() {
  const token = useAuth((s) => s.token);
  const iniciarSesion = useAuth((s) => s.iniciarSesion);
  const navegar = useNavigate();
  const ubicacion = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [salud, setSalud] = useState<Salud | null>(null);

  // Sonda de salud: si MySQL o el certificado están caídos, es mejor decirlo
  // antes de que el operador intente emitir y falle a mitad de camino.
  useEffect(() => {
    fetch('/health')
      .then((r) => r.json() as Promise<Salud>)
      .then(setSalud)
      .catch(() => setSalud(null));
  }, []);

  if (token) {
    const desde = (ubicacion.state as { desde?: string } | null)?.desde ?? '/';
    return <Navigate to={desde} replace />;
  }

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const r = await api.post<RespuestaLogin>('/api/auth/login', { email, password });
      iniciarSesion(r.token, r.usuario);
      navegar('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setEnviando(false);
    }
  };

  const degradado = salud && salud.estado !== 'ok';

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-marca-50 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-marca-600 text-white shadow-lg shadow-marca-600/25">
            <ShieldCheck className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="mt-3 text-xl font-semibold text-slate-900">FactElecCOL</h1>
          <p className="text-sm text-slate-500">Facturación electrónica DIAN · Software propio</p>
        </div>

        <form onSubmit={enviar} className="tarjeta space-y-4 p-5">
          <div>
            <label htmlFor="email" className="etiqueta">Correo</label>
            <input
              id="email"
              type="email"
              className="campo"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operador@miempresa.com"
            />
          </div>

          <div>
            <label htmlFor="password" className="etiqueta">Contraseña</label>
            <input
              id="password"
              type="password"
              className="campo"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">
              {error}
            </p>
          )}

          <button type="submit" className="btn-primario w-full" disabled={enviando}>
            {enviando
              ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Verificando…</>
              : <><LogIn className="h-4 w-4" aria-hidden /> Entrar</>}
          </button>
        </form>

        {degradado && (
          <div className="tarjeta mt-3 border-amber-200 bg-amber-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              El servicio está degradado
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-amber-800">
              {salud.mysql !== 'ok' && <li>MySQL: {salud.mysql}</li>}
              {salud.certificado !== 'ok' && <li>Certificado: {salud.certificado}</li>}
            </ul>
          </div>
        )}

        {salud?.estado === 'ok' && (
          <p className="mt-3 text-center text-xs text-slate-400">
            Ambiente {salud.ambiente} · certificado vigente hasta {salud.certificadoVence}
          </p>
        )}
      </div>
    </div>
  );
}
