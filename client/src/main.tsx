import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth';
import { ConfirmProvider, Spinner, ToastProvider } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const EquipmentList = lazy(() => import('./pages/EquipmentList'));
const EquipmentForm = lazy(() => import('./pages/EquipmentForm'));
const EquipmentDetail = lazy(() => import('./pages/EquipmentDetail'));
const Inspections = lazy(() => import('./pages/Inspections'));
const InspectionNew = lazy(() => import('./pages/InspectionNew'));
const WorkOrders = lazy(() => import('./pages/WorkOrders'));
const WorkOrderDetail = lazy(() => import('./pages/WorkOrderDetail'));
const Preventive = lazy(() => import('./pages/Preventive'));
const Monitoring = lazy(() => import('./pages/Monitoring'));
const Alerts = lazy(() => import('./pages/Alerts'));
const Reports = lazy(() => import('./pages/Reports'));
const Documents = lazy(() => import('./pages/Documents'));
const ARPage = lazy(() => import('./pages/ARPage'));
const UsersPage = lazy(() => import('./pages/Users'));
const Audit = lazy(() => import('./pages/Audit'));
const SettingsPage = lazy(() => import('./pages/Settings'));

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Verificando sessão..." />;
  if (!user) return <Navigate to="/login" replace />;
  return <Layout />;
}

const S = ({ children }: { children: React.ReactNode }) => <Suspense fallback={<Spinner />}>{children}</Suspense>;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider><ConfirmProvider><AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<Protected />}>
            <Route index element={<S><Dashboard /></S>} />
            <Route path="equipamentos" element={<S><EquipmentList /></S>} />
            <Route path="equipamentos/novo" element={<S><EquipmentForm /></S>} />
            <Route path="equipamentos/:id" element={<S><EquipmentDetail /></S>} />
            <Route path="equipamentos/:id/editar" element={<S><EquipmentForm /></S>} />
            <Route path="inspecoes" element={<S><Inspections /></S>} />
            <Route path="inspecoes/nova" element={<S><InspectionNew /></S>} />
            <Route path="os" element={<S><WorkOrders /></S>} />
            <Route path="os/:id" element={<S><WorkOrderDetail /></S>} />
            <Route path="preventiva" element={<S><Preventive /></S>} />
            <Route path="monitoramento" element={<S><Monitoring /></S>} />
            <Route path="alertas" element={<S><Alerts /></S>} />
            <Route path="relatorios" element={<S><Reports /></S>} />
            <Route path="documentos" element={<S><Documents /></S>} />
            <Route path="ra" element={<S><ARPage /></S>} />
            <Route path="usuarios" element={<S><UsersPage /></S>} />
            <Route path="auditoria" element={<S><Audit /></S>} />
            <Route path="configuracoes" element={<S><SettingsPage /></S>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider></ConfirmProvider></ToastProvider>
  </StrictMode>,
);
