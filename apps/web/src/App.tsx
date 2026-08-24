/**
 * Rutas del panel.
 *
 * `RutaProtegida` cierra el paso a quien no tenga sesión y `RutaAdmin` a quien
 * no sea administrador; la API vuelve a comprobar ambas cosas en cada petición
 * (el guardia del cliente es comodidad, no seguridad).
 */
import type { ReactElement } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/store/auth';
import { Layout } from '@/components/Layout';
import { Login } from '@/pages/Login';
import { Dashboard } from '@/pages/Dashboard';
import { Facturas } from '@/pages/Facturas';
import { FacturaDetalle } from '@/pages/FacturaDetalle';
import { Emitir } from '@/pages/Emitir';
import { Clientes } from '@/pages/Clientes';
import { Cobertura } from '@/pages/Cobertura';
import { Configuracion } from '@/pages/Configuracion';
import { Cuenta } from '@/pages/Cuenta';

function RutaProtegida({ children }: { children: ReactElement }) {
  const autenticado = useAuth((s) => Boolean(s.token));
  const ubicacion = useLocation();
  if (!autenticado) return <Navigate to="/login" state={{ desde: ubicacion.pathname }} replace />;
  return children;
}

function RutaAdmin({ children }: { children: ReactElement }) {
  const rol = useAuth((s) => s.usuario?.rol);
  if (rol !== 'admin') return <Navigate to="/" replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route element={<RutaProtegida><Layout /></RutaProtegida>}>
        <Route index element={<Dashboard />} />
        <Route path="facturas" element={<Facturas />} />
        <Route path="facturas/:id" element={<FacturaDetalle />} />
        <Route path="emitir" element={<Emitir />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="mapa" element={<Cobertura />} />
        <Route path="cuenta" element={<Cuenta />} />
        <Route path="configuracion" element={<RutaAdmin><Configuracion /></RutaAdmin>} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
