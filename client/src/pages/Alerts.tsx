import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BellRing, Check, CheckCheck, Wrench } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi, useServerEvents } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { fmtDateTime, relTime, SEVERITY, VARIABLES } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, PageHeader, Select, Spinner, StatusBadge, cx, useToast } from '../components/ui';
import { EquipmentSelect } from '../components/EquipmentSelect';
import { WorkOrderForm } from '../components/WorkOrderForm';

const SOURCE: Record<string, string> = { preditiva: 'Análise de dados', preventiva: 'Preventiva', inspecao: 'Inspeção', sistema: 'Sistema' };

export default function Alerts() {
  const [sp] = useSearchParams();
  const [f, setF] = useState({ status: 'ativo,reconhecido', severity: '', source: '', equipmentId: (sp.get('equipmentId') ? Number(sp.get('equipmentId')) : '') as number | '' });
  const { data, error, reload } = useApi<any[]>(`/alerts${qs(f)}`, [JSON.stringify(f)]);
  const [wo, setWo] = useState<any>(null);
  const { can } = useAuth();
  const toast = useToast();
  useServerEvents({ alerts: () => reload(), analysis: () => reload() });
  const act = async (a: any, action: 'acknowledge' | 'resolve') => {
    try { await api.post(`/alerts/${a.id}/${action}`); toast('success', action === 'resolve' ? 'Alerta resolvido.' : 'Alerta reconhecido.'); reload(); } catch (e: any) { toast('error', e.message); }
  };
  return <div>
    <PageHeader title="Alertas" icon={<BellRing />} subtitle="Gerados por análise de dados, planos preventivos e inspeções" />
    <Card>
      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <Select aria-label="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="ativo,reconhecido">Abertos</option><option value="ativo">Ativos (não reconhecidos)</option><option value="reconhecido">Reconhecidos</option><option value="resolvido">Resolvidos</option></Select>
        <Select aria-label="Severidade" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}><option value="">Todas as severidades</option>{Object.entries(SEVERITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        <Select aria-label="Origem" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}><option value="">Todas as origens</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <EquipmentSelect value={f.equipmentId} onChange={(v) => setF({ ...f, equipmentId: v })} emptyLabel="Todos os equipamentos" />
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : !data ? <Spinner /> : !data.length ? <Empty icon={<CheckCheck className="h-8 w-8 text-green-500" />} title="Nenhum alerta para os filtros selecionados" /> :
        <ul className="space-y-2">{data.map((a) => <li key={a.id} className={cx('rounded-lg border-l-4 bg-slate-50 p-3 dark:bg-graphite-900', a.severity === 'critico' ? 'border-red-500' : a.severity === 'alerta' ? 'border-orange-500' : 'border-amber-400')}>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge map={SEVERITY} value={a.severity} /><Badge tone="gray">{SOURCE[a.source]}</Badge>{a.variable && <Badge tone="blue">{VARIABLES[a.variable]?.label}</Badge>}
            <Link to={`/equipamentos/${a.equipment_id}`} className="font-mono text-sm font-semibold hover:underline">{a.tag}</Link><span className="text-xs text-slate-500">{a.equipment_name}</span>
            <span className="ml-auto text-xs text-slate-500" title={fmtDateTime(a.created_at)}>{relTime(a.created_at)}{a.status === 'reconhecido' && ` · reconhecido por ${a.acknowledged_by_name}`}{a.status === 'resolvido' && ` · resolvido ${fmtDateTime(a.resolved_at)}`}</span>
          </div>
          <p className="mt-1.5 text-sm">{a.message}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Regra: {a.rule}</p>
          {a.status !== 'resolvido' && <div className="mt-2 flex flex-wrap gap-2">
            {can('os:create') && <Button size="sm" icon={<Wrench className="h-3.5 w-3.5" />} onClick={() => setWo(a)}>Abrir OS</Button>}
            {can('alert:manage') && a.status === 'ativo' && <Button size="sm" variant="secondary" icon={<Check className="h-3.5 w-3.5" />} onClick={() => act(a, 'acknowledge')}>Reconhecer</Button>}
            {can('alert:manage') && <Button size="sm" variant="ghost" icon={<CheckCheck className="h-3.5 w-3.5" />} onClick={() => act(a, 'resolve')}>Resolver</Button>}
          </div>}
        </li>)}</ul>}
      <p className="mt-3 text-xs text-slate-500">Alertas da análise de dados são resolvidos automaticamente quando a condição deixa de ocorrer; se a condição persistir, um alerta resolvido manualmente pode ser reaberto na próxima análise.</p>
    </Card>
    <WorkOrderForm open={!!wo} onClose={() => setWo(null)} equipmentId={wo?.equipment_id}
      initial={wo && { type: wo.source === 'preditiva' ? 'preditiva' : wo.source === 'preventiva' ? 'preventiva' : 'corretiva', priority: wo.severity === 'critico' ? 'urgente' : wo.severity === 'alerta' ? 'alta' : 'media', description: `Originada de alerta (${SOURCE[wo.source]}): ${wo.message}` }} />
  </div>;
}
