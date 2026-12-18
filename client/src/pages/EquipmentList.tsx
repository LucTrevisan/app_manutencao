import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Boxes, Plus, Search } from 'lucide-react';
import { useApi, useDebounced } from '../lib/hooks';
import { qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CONDITION, EQ_STATUS, fmtNum } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Input, PageHeader, Select, Spinner, StatusBadge, Table } from '../components/ui';

export default function EquipmentList() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const dq = useDebounced(q);
  const f = { sector: sp.get('sector') ?? '', category: sp.get('category') ?? '', status: sp.get('status') ?? '', condition: sp.get('condition') ?? '' };
  const { data, error, loading, reload } = useApi<any[]>(`/equipment${qs({ q: dq, ...f })}`, [dq, sp.toString()]);
  const meta = useApi<any>('/equipment/meta');
  const { can } = useAuth();
  const nav = useNavigate();
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); setSp(n, { replace: true }); };

  return <div>
    <PageHeader title="Equipamentos" icon={<Boxes />} subtitle="Cadastro e gestão de ativos industriais"
      actions={can('equipment:create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => nav('/equipamentos/novo')}>Novo equipamento</Button>} />
    <Card>
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input aria-label="Buscar" placeholder="Buscar por nome, TAG, código ou fabricante" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select aria-label="Setor" value={f.sector} onChange={(e) => set('sector', e.target.value)}><option value="">Todos os setores</option>{meta.data?.sectors.map((s: string) => <option key={s}>{s}</option>)}</Select>
        <Select aria-label="Status" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">Todos os status</option>{Object.entries(EQ_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        <Select aria-label="Condição" value={f.condition} onChange={(e) => set('condition', e.target.value)}><option value="">Todas as condições</option>{['normal', 'atencao', 'alerta', 'critico'].map((k) => <option key={k} value={k}>{CONDITION[k].label}</option>)}</Select>
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : !data ? <Spinner /> : !data.length ? <Empty icon={<Boxes className="h-8 w-8" />} title="Nenhum equipamento encontrado">Ajuste os filtros ou cadastre um novo equipamento.</Empty> : <>
        {/* tabela (desktop) */}
        <Table className={loading ? 'hidden opacity-60 md:block' : 'hidden md:block'}>
          <thead><tr><th className="th">TAG</th><th className="th">Equipamento</th><th className="th">Setor / local</th><th className="th">Status</th><th className="th">Condição</th><th className="th text-right">OS abertas</th><th className="th text-right">Horas</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
            {data.map((e) => <tr key={e.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-graphite-700/40" onClick={() => nav(`/equipamentos/${e.id}`)}>
              <td className="td font-mono font-semibold text-brand-700 dark:text-brand-300"><Link to={`/equipamentos/${e.id}`} onClick={(ev) => ev.stopPropagation()}>{e.tag}</Link></td>
              <td className="td"><p className="font-medium">{e.name}</p><p className="text-xs text-slate-500">{e.category} · {e.manufacturer ?? '—'} {e.model ?? ''}</p></td>
              <td className="td text-sm">{e.sector ?? '—'}<p className="text-xs text-slate-500">{e.location}</p></td>
              <td className="td"><StatusBadge map={EQ_STATUS} value={e.status} /></td>
              <td className="td">{e.status === 'desativado' ? '—' : <StatusBadge map={CONDITION} value={e.condition} />}{e.active_alerts > 0 && <span className="ml-1 text-xs text-slate-500">({e.active_alerts})</span>}</td>
              <td className="td text-right tabular-nums">{e.open_orders || '—'}</td>
              <td className="td text-right tabular-nums">{fmtNum(e.operating_hours, 0)}</td>
            </tr>)}
          </tbody>
        </Table>
        {/* cartões (mobile) */}
        <ul className="space-y-2 md:hidden">
          {data.map((e) => <li key={e.id}><Link to={`/equipamentos/${e.id}`} className="block rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex items-center justify-between"><span className="font-mono font-semibold text-brand-700 dark:text-brand-300">{e.tag}</span>{e.status !== 'desativado' && <StatusBadge map={CONDITION} value={e.condition} />}</div>
            <p className="mt-1 text-sm font-medium">{e.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500"><StatusBadge map={EQ_STATUS} value={e.status} />{e.sector}{e.open_orders > 0 && <Badge tone="blue">{e.open_orders} OS</Badge>}</div>
          </Link></li>)}
        </ul>
        <p className="mt-3 text-xs text-slate-500">{data.length} equipamento(s). Condição derivada dos alertas ativos (análise de dados, preventiva e inspeções).</p>
      </>}
    </Card>
  </div>;
}
