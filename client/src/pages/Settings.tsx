import { useEffect, useState } from 'react';
import { RefreshCw, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { discard, subscribeQueue, syncQueue, type QueuedRequest } from '../lib/offline';
import { fmtDateTime } from '../lib/format';
import { Button, Card, Empty, Field, Input, Notice, PageHeader, Spinner, useToast } from '../components/ui';
import { useTheme } from '../components/Layout';

export default function Settings() {
  const { data } = useApi<any>('/settings');
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<QueuedRequest[]>([]);
  const { can } = useAuth();
  const toast = useToast();
  const { dark, toggle } = useTheme();
  useEffect(() => { if (data) setF(data); }, [data]);
  useEffect(() => subscribeQueue(setQueue), []);
  const save = async () => {
    setBusy(true);
    try { await api.put('/settings', f); toast('success', 'Configurações salvas. Serão usadas nos próximos relatórios.'); } catch (e: any) { toast('error', e.message); } finally { setBusy(false); }
  };
  const onLogo = (file?: File) => {
    if (!file) return;
    if (file.size > 250_000) return toast('error', 'Logotipo deve ter até 250 KB.');
    const r = new FileReader(); r.onload = () => setF({ ...f, logo_data: r.result }); r.readAsDataURL(file);
  };
  return <div>
    <PageHeader title="Configurações" icon={<SettingsIcon />} />
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Identidade visual dos relatórios">
        {!f ? <Spinner /> : <fieldset disabled={!can('settings:manage')} className="space-y-3">
          <Field label="Empresa / instituição">{(i) => <Input id={i} value={f.company_name} onChange={(e) => setF({ ...f, company_name: e.target.value })} />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="CNPJ / identificação">{(i) => <Input id={i} value={f.company_doc} onChange={(e) => setF({ ...f, company_doc: e.target.value })} />}</Field>
            <Field label="Cor principal">{(i) => <Input id={i} type="color" value={f.primary_color} onChange={(e) => setF({ ...f, primary_color: e.target.value })} className="h-10 p-1" />}</Field>
          </div>
          <Field label="Endereço">{(i) => <Input id={i} value={f.company_address} onChange={(e) => setF({ ...f, company_address: e.target.value })} />}</Field>
          <Field label="Rodapé dos relatórios">{(i) => <Input id={i} value={f.report_footer} onChange={(e) => setF({ ...f, report_footer: e.target.value })} />}</Field>
          <Field label="Logotipo (PNG/JPG até 250 KB)">{(i) => <div className="flex items-center gap-3">{f.logo_data && <img src={f.logo_data} alt="Logotipo" className="h-12 rounded border bg-white p-1" />}
            <Input id={i} type="file" accept="image/png,image/jpeg" onChange={(e) => onLogo(e.target.files?.[0])} />{f.logo_data && <Button size="sm" variant="ghost" onClick={() => setF({ ...f, logo_data: null })}>Remover</Button>}</div>}</Field>
          {can('settings:manage') ? <Button loading={busy} onClick={save}>Salvar</Button> : <Notice tone="gray">Somente administradores e gestores podem alterar.</Notice>}
        </fieldset>}
      </Card>
      <div className="space-y-4">
        <Card title="Aparência"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dark} onChange={toggle} />Tema escuro</label></Card>
        <Card title="Operação offline" subtitle="Registros feitos sem conexão aguardando sincronização" actions={queue.length > 0 && <Button size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={async () => { const r = await syncQueue(); toast(r.failed ? 'warning' : 'success', `${r.sent} enviado(s), ${r.failed} pendente(s).`); }}>Sincronizar agora</Button>}>
          {!queue.length ? <Empty title="Nenhum registro pendente" /> : <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-700">{queue.map((q) => <li key={q.id} className="flex items-center gap-2 py-2">
            <div className="flex-1"><p className="font-medium">{q.label}</p><p className="text-xs text-slate-500">{fmtDateTime(q.createdAt)} · tentativas: {q.attempts}{q.lastError && <span className="text-red-600"> · {q.lastError}</span>}</p></div>
            <button onClick={() => discard(q.id)} className="p-1 text-slate-400 hover:text-red-600" aria-label="Descartar"><Trash2 className="h-4 w-4" /></button></li>)}</ul>}
          <p className="mt-2 text-xs text-slate-500">Inspeções, medições, OS e fotografias registradas sem rede são guardadas neste dispositivo (IndexedDB) e enviadas automaticamente quando a conexão volta. Consultas recentes ficam em cache para leitura offline.</p>
        </Card>
      </div>
    </div>
  </div>;
}
