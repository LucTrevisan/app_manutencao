import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Activity, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Button, Field, Input } from '../components/ui';

const DEMO = [['admin', 'Administrador'], ['gestor', 'Gestor'], ['engenheiro', 'Engenheiro'], ['tecnico', 'Técnico'], ['inspetor', 'Inspetor'], ['visualizador', 'Visualizador']];

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault(); setErr(''); setBusy(true);
    try { await login(email, password); nav('/'); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return <div className="grid min-h-full lg:grid-cols-2">
    <div className="relative hidden flex-col justify-between overflow-hidden bg-brand-900 p-10 text-white lg:flex">
      <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '32px 32px' }} />
      <div className="relative flex items-center gap-3"><img src="/icon.svg" className="h-11 w-11" alt="" /><div><p className="text-lg font-bold">Manutenção Inteligente</p><p className="text-sm text-brand-200">Plataforma CMMS industrial</p></div></div>
      <div className="relative space-y-5">
        <h1 className="text-3xl font-bold leading-tight">Gestão de ativos, manutenção preventiva, preditiva e corretiva em uma só plataforma.</h1>
        <ul className="space-y-2 text-brand-100">
          <li className="flex gap-2"><Activity className="h-5 w-5 text-green-400" />Monitoramento de condição com IoT (MQTT/ESP32)</li>
          <li className="flex gap-2"><ShieldCheck className="h-5 w-5 text-green-400" />Ordens de serviço com assinatura digital e rastreabilidade</li>
          <li className="flex gap-2"><LogIn className="h-5 w-5 text-green-400" />Inspeções em campo com câmera, QR Code e realidade aumentada</li>
        </ul>
      </div>
      <p className="relative text-xs text-brand-300">Base inicial com dados demonstrativos fictícios.</p>
    </div>
    <div className="flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4">
        <div className="mb-6 lg:hidden"><img src="/icon.svg" className="mb-3 h-12 w-12" alt="" /><p className="text-lg font-bold">Manutenção Inteligente</p></div>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Entrar</h2>
        <Field label="E-mail">{(id) => <Input id={id} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Senha">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {err && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300" role="alert">{err}</p>}
        <Button type="submit" loading={busy} className="w-full" icon={<LogIn className="h-4 w-4" />}>Entrar</Button>
        <div className="rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-600">
          <p className="mb-2 font-semibold">Acesso de demonstração (senha <code>Demo@2026</code>):</p>
          <div className="flex flex-wrap gap-1.5">{DEMO.map(([r, l]) => <button type="button" key={r} onClick={() => { setEmail(`${r}@cmms.demo`); setPassword('Demo@2026'); }}
            className="rounded-md bg-slate-100 px-2 py-1 hover:bg-brand-100 dark:bg-graphite-700">{l}</button>)}</div>
        </div>
      </form>
    </div>
  </div>;
}
