import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, Wrench } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi, useDebounced, useServerEvents } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { fmtDate, fmtMoney, PRIORITY, WO_STATUS, WO_TYPE } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Input, PageHeader, Select, Spinner, StatusBadge, Table, cx } from '../components/ui';
import { WorkOrderForm } from '../components/WorkOrderForm';

const GROUPS: Record<string, string> = { '': 'Todas', 'aberta,aguardando_aprovacao,em_execucao,aguardando_pecas': 'Em andamento', aguardando_aprovacao: 'Aguardando aprovação', em_execucao: 'Em execução', aguardando_pecas: 'Aguardando peças', concluida: 'Concluídas', cancelada: 'Canceladas' };

export default function WorkOrders() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const status = sp.get('status') ?? 'aberta,aguardando_aprovacao,em_execucao,aguardando_pecas';
  const [type, setType] = useState(''); const [priority, setPriority] = useState(''); const [mine, setMine] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/work-orders${qs({ status, type, priority, q: dq, assigned: mine ? 'me' : '' })}`, [status, type, priority, dq, mine]);
  const [open, setOpen] = useState(false);
  const { can } = useAuth();
  const nav = useNavigate();
  useServerEvents({ workorders: () => reload() });
  const overdue = (w: any) => w.due_at && !['concluida', 'cancelada'].includes(w.status) && new Date(w.due_at) < new Date();
  return <div>
    <PageHeader title="Ordens de serviço" icon={<Wrench />} subtitle="Abertura, aprovação, execução e conclusão com assinatura"
      actions={can('os:create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Nova OS</Button>} />
    <div className="mb-3 flex gap-1 overflow-x-auto">{Object.entries(GROUPS).map(([k, l]) => <button key={k} onClick={() => setSp(k ? { status: k } : { status: '' })}
      className={cx('whitespace-nowrap rounded-full px-3 py-1 text-sm', status === k ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-graphite-800 dark:text-slate-300 dark:ring-slate-700')}>{l}</button>)}</div>
    <Card>
      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <div className="relative sm:col-span-2"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input className="pl-9" placeholder="Número, descrição ou TAG" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select aria-label="Tipo" value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos os tipos</option>{Object.entries(WO_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select aria-label="Prioridade" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="">Todas as prioridades</option>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
      </div>
      <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Somente atribuídas a mim</label>
      {error ? <ErrorBox message={error} onRetry={reload} /> : !data ? <Spinner /> : !data.length ? <Empty icon={<Wrench className="h-8 w-8" />} title="Nenhuma OS encontrada" /> : <>
        <Table className="hidden md:block"><thead><tr><th className="th">Número</th><th className="th">Equipamento</th><th className="th">Tipo</th><th className="th">Descrição</th><th className="th">Prioridade</th><th className="th">Responsável</th><th className="th">Prevista</th><th className="th">Status</th><th className="th text-right">Custo</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">{data.map((w) => <tr key={w.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-graphite-700/40" onClick={() => nav(`/os/${w.id}`)}>
            <td className="td font-mono font-semibold text-brand-700 dark:text-brand-300">{w.number}</td><td className="td font-mono">{w.tag}</td><td className="td">{WO_TYPE[w.type]}</td>
            <td className="td max-w-xs"><p className="line-clamp-2 text-sm">{w.description}</p></td><td className="td"><StatusBadge map={PRIORITY} value={w.priority} /></td>
            <td className="td text-sm">{w.assigned_name ?? '—'}</td><td className={cx('td whitespace-nowrap', overdue(w) && 'font-semibold text-red-600')}>{fmtDate(w.due_at)}{overdue(w) && ' ⚠'}</td>
            <td className="td"><StatusBadge map={WO_STATUS} value={w.status} /></td><td className="td text-right tabular-nums">{w.status === 'concluida' ? fmtMoney(w.total_cost) : '—'}</td></tr>)}</tbody></Table>
        <ul className="space-y-2 md:hidden">{data.map((w) => <li key={w.id}><button onClick={() => nav(`/os/${w.id}`)} className="w-full rounded-lg border border-slate-200 p-3 text-left dark:border-slate-700">
          <div className="flex items-center justify-between"><span className="font-mono font-semibold">{w.number}</span><StatusBadge map={WO_STATUS} value={w.status} /></div>
          <p className="mt-1 line-clamp-2 text-sm">{w.description}</p>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-500"><Badge tone="gray">{w.tag}</Badge>{WO_TYPE[w.type]}<StatusBadge map={PRIORITY} value={w.priority} />{w.due_at && <span className={overdue(w) ? 'text-red-600' : ''}>prev. {fmtDate(w.due_at)}</span>}</div>
        </button></li>)}</ul>
      </>}
    </Card>
    <WorkOrderForm open={open} onClose={() => setOpen(false)} onSaved={reload} />
  </div>;
}
