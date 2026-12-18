import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Boxes, CalendarClock, ClipboardCheck, ClipboardList, CloudOff, FileText, FolderOpen, Gauge, History, KeyRound, LayoutDashboard, LogOut, Menu, Moon, QrCode, RefreshCw, Settings, Sun, Users, Wrench, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useOnline, useServerEvents } from '../lib/hooks';
import { api } from '../lib/api';
import { subscribeQueue, syncQueue, type QueuedRequest } from '../lib/offline';
import { Button, Field, Input, Modal, cx, fieldErrors, useToast } from './ui';

const NAV: { to: string; label: string; icon: ReactNode; perm?: string; group?: string }[] = [
  { to: '/', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, group: 'Operação' },
  { to: '/equipamentos', label: 'Equipamentos', icon: <Boxes className="h-4 w-4" /> },
  { to: '/inspecoes', label: 'Inspeções', icon: <ClipboardCheck className="h-4 w-4" /> },
  { to: '/os', label: 'Ordens de serviço', icon: <Wrench className="h-4 w-4" /> },
  { to: '/preventiva', label: 'Manutenção preventiva', icon: <CalendarClock className="h-4 w-4" /> },
  { to: '/monitoramento', label: 'Monitoramento / Preditiva', icon: <Gauge className="h-4 w-4" />, group: 'Inteligência' },
  { to: '/alertas', label: 'Alertas', icon: <Bell className="h-4 w-4" /> },
  { to: '/ra', label: 'QR Code · 3D · RA', icon: <QrCode className="h-4 w-4" /> },
  { to: '/relatorios', label: 'Relatórios', icon: <FileText className="h-4 w-4" />, perm: 'report:view', group: 'Gestão' },
  { to: '/documentos', label: 'Documentos', icon: <FolderOpen className="h-4 w-4" /> },
  { to: '/usuarios', label: 'Usuários e perfis', icon: <Users className="h-4 w-4" />, perm: 'user:manage', group: 'Administração' },
  { to: '/auditoria', label: 'Histórico de alterações', icon: <History className="h-4 w-4" />, perm: 'audit:view' },
  { to: '/configuracoes', label: 'Configurações', icon: <Settings className="h-4 w-4" /> },
];
const MOBILE = [
  { to: '/', label: 'Início', icon: <LayoutDashboard className="h-5 w-5" /> },
  { to: '/equipamentos', label: 'Ativos', icon: <Boxes className="h-5 w-5" /> },
  { to: '/inspecoes/nova', label: 'Inspeção', icon: <ClipboardCheck className="h-5 w-5" /> },
  { to: '/os', label: 'OS', icon: <ClipboardList className="h-5 w-5" /> },
  { to: '/ra', label: 'QR', icon: <QrCode className="h-5 w-5" /> },
];

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); localStorage.setItem('theme', dark ? 'dark' : 'light'); }, [dark]);
  return { dark, toggle: () => setDark((d) => !d) };
}

export default function Layout() {
  const { user, logout, can } = useAuth();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const { dark, toggle } = useTheme();
  const online = useOnline();
  const [queue, setQueue] = useState<QueuedRequest[]>([]);
  const [alertCount, setAlertCount] = useState(0);
  const toast = useToast();
  const loc = useLocation();
  const nav = useNavigate();

  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => subscribeQueue(setQueue), []);
  const loadAlerts = () => api.get<any[]>('/alerts').then((a) => setAlertCount(a.filter((x) => x.severity !== 'atencao').length)).catch(() => undefined);
  useEffect(() => { loadAlerts(); }, [loc.pathname]);
  useServerEvents({ alerts: () => { loadAlerts(); toast('warning', 'Novo alerta de condição gerado pela análise.'); }, analysis: () => loadAlerts() });

  const doSync = async () => {
    const r = await syncQueue();
    if (r.sent) toast('success', `${r.sent} registro(s) offline sincronizado(s).`);
    if (r.failed) toast('error', `${r.failed} registro(s) não puderam ser sincronizados. Verifique em Configurações.`);
  };
  useEffect(() => { if (online && queue.length) doSync(); /* eslint-disable-next-line */ }, [online]);

  const items = NAV.filter((n) => !n.perm || can(n.perm));
  const sidebar = <nav className="flex h-full flex-col bg-brand-900 text-slate-300 dark:bg-graphite-800" aria-label="Navegação principal">
    <Link to="/" className="flex items-center gap-3 px-5 py-4">
      <img src="/icon.svg" alt="" className="h-9 w-9" />
      <div className="leading-tight"><p className="font-bold text-white">Manutenção</p><p className="text-xs text-brand-200">Inteligente · CMMS</p></div>
    </Link>
    <div className="flex-1 overflow-y-auto px-3 pb-4">
      {items.map((n) => <div key={n.to}>
        {n.group && <p className="mb-1 mt-4 px-3 text-[10px] font-semibold uppercase tracking-widest text-brand-300/70">{n.group}</p>}
        <NavLink to={n.to} end={n.to === '/'} className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition',
          isActive ? 'bg-white/10 font-medium text-white shadow-inner' : 'hover:bg-white/5 hover:text-white')}>
          {n.icon}<span className="flex-1">{n.label}</span>
          {n.to === '/alertas' && alertCount > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{alertCount}</span>}
        </NavLink>
      </div>)}
    </div>
    <div className="border-t border-white/10 p-3 text-xs">
      <p className="truncate font-medium text-white">{user?.name}</p>
      <p className="truncate text-brand-200">{user?.roleLabel}</p>
    </div>
  </nav>;

  return <div className="flex h-full">
    <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Pular para o conteúdo</a>
    <aside className="no-print hidden w-64 shrink-0 lg:block">{sidebar}</aside>
    {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
      <aside className="absolute inset-y-0 left-0 w-72">{sidebar}<button className="absolute right-3 top-4 text-white" onClick={() => setOpen(false)} aria-label="Fechar menu"><X /></button></aside></div>}
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur sm:px-5 dark:border-slate-700 dark:bg-graphite-800/90">
        <button className="rounded p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menu"><Menu className="h-5 w-5" /></button>
        <span className="hidden rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 sm:inline dark:bg-amber-500/15 dark:text-amber-300" title="A base inicial contém dados fictícios para demonstração">DADOS DEMONSTRATIVOS FICTÍCIOS</span>
        <div className="flex-1" />
        {!online && <span className="flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-xs text-white"><CloudOff className="h-3.5 w-3.5" />Offline</span>}
        {queue.length > 0 && <Button size="sm" variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={doSync} title="Registros feitos offline aguardando envio">{queue.length} pendente(s)</Button>}
        <button onClick={() => nav('/alertas')} className="relative rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label={`Alertas: ${alertCount}`}>
          <Bell className="h-5 w-5" />{alertCount > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{alertCount}</span>}
        </button>
        <button onClick={toggle} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label={dark ? 'Tema claro' : 'Tema escuro'}>{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
        <button onClick={() => setPwOpen(true)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label="Alterar senha" title="Alterar senha"><KeyRound className="h-5 w-5" /></button>
        <button onClick={logout} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label="Sair" title="Sair"><LogOut className="h-5 w-5" /></button>
      </header>
      <main id="conteudo" className="flex-1 overflow-y-auto px-3 pb-24 pt-4 sm:px-6 lg:pb-8"><Outlet /></main>
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden dark:border-slate-700 dark:bg-graphite-800" aria-label="Navegação de campo">
        {MOBILE.map((m) => <NavLink key={m.to} to={m.to} end={m.to === '/'} className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500')}>{m.icon}{m.label}</NavLink>)}
      </nav>
    </div>
    <ChangePassword open={pwOpen} onClose={() => setPwOpen(false)} />
  </div>;
}

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async () => {
    if (f.next !== f.confirm) return setErr({ confirm: 'As senhas não conferem' });
    setBusy(true);
    try { await api.post('/auth/change-password', { current: f.current, next: f.next }); toast('success', 'Senha alterada.'); setF({ current: '', next: '', confirm: '' }); onClose(); }
    catch (e: any) { setErr({ ...fieldErrors(e), _: e.message }); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title="Alterar senha" size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Salvar</Button></>}>
    <div className="space-y-3">
      <Field label="Senha atual">{(id) => <Input id={id} type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />}</Field>
      <Field label="Nova senha" error={err.next} hint="Mínimo de 8 caracteres">{(id) => <Input id={id} type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />}</Field>
      <Field label="Confirmar nova senha" error={err.confirm}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} />}</Field>
      {err._ && <p className="text-sm text-red-600">{err._}</p>}
    </div>
  </Modal>;
}
