import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, ClipboardPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { FREQ, fmtDate, fmtNum, PLAN_STATE, toInputDate } from '../lib/format';
import { Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatCard, StatusBadge, Table, Tabs, Textarea, fieldErrors, useConfirm, useToast } from '../components/ui';
import { EquipmentSelect, UserSelect } from '../components/EquipmentSelect';
import { MaintenanceCalendar } from '../components/Charts';

export default function Preventive() {
  const [sp] = useSearchParams();
  const [eq, setEq] = useState<number | ''>(sp.get('equipamento') ? Number(sp.get('equipamento')) : '');
  const [state, setState] = useState('');
  const [tab, setTab] = useState<'planos' | 'calendario'>('planos');
  const { data, error, reload } = useApi<any[]>(`/plans${qs({ equipmentId: eq, state })}`, [eq, state]);
  const all = useApi<any[]>('/plans');
  const [form, setForm] = useState<any>(null);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const cal = useApi<any[]>(tab === 'calendario' ? `/plans/calendar?from=${new Date(month.getFullYear(), month.getMonth(), -6).toISOString()}&to=${new Date(month.getFullYear(), month.getMonth() + 1, 7).toISOString()}` : null, [month, tab]);
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const counts = (all.data ?? []).reduce((a: any, p: any) => ({ ...a, [p.state]: (a[p.state] ?? 0) + 1 }), {});
  const reloadAll = () => { reload(); all.reload(); };

  const generate = async (p: any) => {
    try { const wo = await api.post(`/plans/${p.id}/generate-order`); toast('success', `OS ${wo.number} gerada com o checklist do plano.`); nav(`/os/${wo.id}`); }
    catch (e: any) { if (e.details?.orderId) { toast('info', e.message); nav(`/os/${e.details.orderId}`); } else toast('error', e.message); }
  };
  const del = async (p: any) => {
    if (!(await confirm({ title: 'Excluir plano', message: `Excluir o plano "${p.title}"? As OS já geradas são mantidas.`, danger: true, confirmLabel: 'Excluir' }))) return;
    try { await api.del(`/plans/${p.id}`); toast('success', 'Plano excluído.'); reloadAll(); } catch (e: any) { toast('error', e.message); }
  };

  return <div>
    <PageHeader title="Manutenção preventiva" icon={<CalendarClock />} subtitle="Planos por calendário (dias, semanas, meses) ou por horas de operação"
      actions={can('plan:manage') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({})}>Novo plano</Button>} />
    <div className="mb-4 grid grid-cols-3 gap-3">
      <StatCard label="Atrasadas" value={counts.vencida ?? 0} tone="red" onClick={() => setState('vencida')} />
      <StatCard label="Próximas do vencimento" value={counts.proxima ?? 0} tone="yellow" onClick={() => setState('proxima')} />
      <StatCard label="Em dia" value={counts.em_dia ?? 0} tone="green" onClick={() => setState('em_dia')} />
    </div>
    <Tabs value={tab} onChange={setTab} tabs={[{ id: 'planos', label: 'Planos' }, { id: 'calendario', label: 'Calendário' }]} />
    {tab === 'calendario' ? <Card>{cal.data ? <MaintenanceCalendar events={cal.data} month={month} onMonth={setMonth} onEvent={(e) => e.kind === 'os' ? nav(`/os/${e.orderId}`) : setForm(all.data?.find((p) => p.id === e.planId))} /> : <Spinner />}</Card> :
      <Card>
        <div className="mb-4 grid gap-2 sm:grid-cols-3">
          <EquipmentSelect value={eq} onChange={setEq} emptyLabel="Todos os equipamentos" />
          <Select aria-label="Situação" value={state} onChange={(e) => setState(e.target.value)}><option value="">Todas as situações</option>{Object.entries(PLAN_STATE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        </div>
        {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : !data.length ? <Empty title="Nenhum plano encontrado" /> :
          <Table><thead><tr><th className="th">Plano</th><th className="th">Equipamento</th><th className="th">Periodicidade</th><th className="th">Última</th><th className="th">Próxima</th><th className="th">Situação</th><th className="th">Responsável</th><th className="th"></th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">{data.map((p) => <tr key={p.id}>
              <td className="td"><p className="font-medium">{p.title}</p><p className="text-xs text-slate-500">{p.checklist.length} itens · {p.estimated_minutes ?? '—'} min{!p.active && ' · inativo'}</p></td>
              <td className="td"><Link to={`/equipamentos/${p.equipment_id}`} className="font-mono hover:underline">{p.tag}</Link></td>
              <td className="td text-sm">a cada {p.frequency_value} {FREQ[p.frequency_type]}</td>
              <td className="td text-sm">{p.frequency_type === 'horas' ? (p.last_done_hours != null ? `${fmtNum(p.last_done_hours, 0)} h` : '—') : fmtDate(p.last_done_at)}</td>
              <td className="td text-sm">{p.frequency_type === 'horas' ? `${fmtNum(p.next_due_hours, 0)} h` : fmtDate(p.next_due_at)}<p className="text-xs text-slate-500">{p.remaining != null && (p.remaining >= 0 ? `faltam ${p.remaining} ${p.unit}` : `atrasada ${-p.remaining} ${p.unit}`)}</p></td>
              <td className="td"><StatusBadge map={PLAN_STATE} value={p.state} /></td>
              <td className="td text-sm">{p.responsible_name ?? '—'}</td>
              <td className="td"><div className="flex justify-end gap-1">
                {can('os:create') && (p.open_order_id ? <Button size="sm" variant="secondary" onClick={() => nav(`/os/${p.open_order_id}`)}>Ver OS</Button> : <Button size="sm" icon={<ClipboardPlus className="h-3.5 w-3.5" />} onClick={() => generate(p)}>Gerar OS</Button>)}
                {can('plan:manage') && <><button onClick={() => setForm(p)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label="Editar"><Pencil className="h-4 w-4" /></button>
                  <button onClick={() => del(p)} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Excluir"><Trash2 className="h-4 w-4" /></button></>}
              </div></td></tr>)}</tbody></Table>}
        <p className="mt-3 text-xs text-slate-500">Planos por horas usam o horímetro do equipamento (atualizado por medições da variável "horas"). Alertas automáticos: próximo do vencimento (≤ 7 dias ou ≤ 10% do intervalo), atrasado e substituição de componentes.</p>
      </Card>}
    <PlanForm plan={form} onClose={() => setForm(null)} onSaved={reloadAll} defaultEquipment={eq} />
  </div>;
}

function PlanForm({ plan, onClose, onSaved, defaultEquipment }: { plan: any; onClose: () => void; onSaved: () => void; defaultEquipment: number | '' }) {
  const editing = !!plan?.id;
  const [f, setF] = useState<any>({});
  const [item, setItem] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { can } = useAuth();
  useEffect(() => {
    if (!plan) return;
    setErr({});
    setF({ equipment_id: plan.equipment_id ?? defaultEquipment, title: plan.title ?? '', procedure: plan.procedure ?? '', frequency_type: plan.frequency_type ?? 'meses', frequency_value: plan.frequency_value ?? 1,
      checklist: plan.checklist ?? [], responsible_id: plan.responsible_id ?? null, estimated_minutes: plan.estimated_minutes ?? '', materials: plan.materials ?? '', tools: plan.tools ?? '',
      approval_criteria: plan.approval_criteria ?? '', last_done_at: toInputDate(plan.last_done_at), active: plan.active ?? true });
  }, [plan]); // eslint-disable-line
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.equipment_id) e.equipment_id = 'Selecione o equipamento';
    if (f.title.trim().length < 3) e.title = 'Título obrigatório';
    if (!(Number(f.frequency_value) > 0)) e.frequency_value = 'Deve ser maior que zero';
    setErr(e); if (Object.keys(e).length) return;
    setBusy(true);
    try { editing ? await api.put(`/plans/${plan.id}`, f) : await api.post('/plans', f); toast('success', 'Plano salvo. Próximo vencimento calculado.'); onSaved(); onClose(); }
    catch (x: any) { setErr(fieldErrors(x)); toast('error', x.message); } finally { setBusy(false); }
  };
  const readOnly = !can('plan:manage');
  return <Modal open={!!plan} onClose={onClose} title={editing ? 'Plano de manutenção' : 'Novo plano de manutenção'} size="lg"
    footer={!readOnly && <><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Salvar plano</Button></>}>
    {f.title !== undefined && <fieldset disabled={readOnly} className="grid gap-3 md:grid-cols-2">
      <Field label="Equipamento" required error={err.equipment_id}>{(i) => <EquipmentSelect id={i} value={f.equipment_id} onChange={(v) => setF({ ...f, equipment_id: v })} invalid={!!err.equipment_id} />}</Field>
      <Field label="Título" required error={err.title}>{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} invalid={!!err.title} placeholder="Ex.: Relubrificação dos rolamentos" />}</Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="A cada" required error={err.frequency_value}>{(i) => <Input id={i} type="number" min={1} value={f.frequency_value} onChange={(e) => setF({ ...f, frequency_value: e.target.value })} />}</Field>
        <Field label="Unidade">{(i) => <Select id={i} value={f.frequency_type} onChange={(e) => setF({ ...f, frequency_type: e.target.value })}><option value="dias">Dias</option><option value="semanas">Semanas</option><option value="meses">Meses</option><option value="horas">Horas de operação</option></Select>}</Field>
      </div>
      {f.frequency_type !== 'horas' ? <Field label="Última execução" hint="Base para o próximo vencimento (vazio = a partir de hoje)">{(i) => <Input id={i} type="date" value={f.last_done_at} onChange={(e) => setF({ ...f, last_done_at: e.target.value })} />}</Field>
        : <p className="self-end text-xs text-slate-500">Base: horímetro atual do equipamento (ou da última execução).</p>}
      <Field label="Responsável pela execução">{(i) => <UserSelect id={i} value={f.responsible_id} onChange={(v) => setF({ ...f, responsible_id: v })} />}</Field>
      <Field label="Tempo estimado (min)">{(i) => <Input id={i} type="number" min={0} value={f.estimated_minutes} onChange={(e) => setF({ ...f, estimated_minutes: e.target.value })} />}</Field>
      <Field label="Procedimentos técnicos" className="md:col-span-2">{(i) => <Textarea id={i} rows={3} value={f.procedure} onChange={(e) => setF({ ...f, procedure: e.target.value })} />}</Field>
      <div className="md:col-span-2"><p className="label">Checklist de atividades</p>
        <ol className="mb-2 list-inside list-decimal space-y-1 text-sm">{f.checklist.map((c: string, i: number) => <li key={i} className="flex items-center gap-2"><span className="flex-1">{i + 1}. {c}</span>
          {!readOnly && <button type="button" onClick={() => setF({ ...f, checklist: f.checklist.filter((_: any, j: number) => j !== i) })} className="text-slate-400 hover:text-red-600" aria-label="Remover"><Trash2 className="h-4 w-4" /></button>}</li>)}</ol>
        {!readOnly && <div className="flex gap-2"><Input aria-label="Nova atividade" placeholder="Nova atividade" value={item} onChange={(e) => setItem(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && item.trim()) { e.preventDefault(); setF({ ...f, checklist: [...f.checklist, item.trim()] }); setItem(''); } }} />
          <Button variant="secondary" onClick={() => { if (item.trim()) { setF({ ...f, checklist: [...f.checklist, item.trim()] }); setItem(''); } }}>Adicionar</Button></div>}
      </div>
      <Field label="Materiais necessários">{(i) => <Textarea id={i} rows={2} value={f.materials} onChange={(e) => setF({ ...f, materials: e.target.value })} />}</Field>
      <Field label="Ferramentas necessárias">{(i) => <Textarea id={i} rows={2} value={f.tools} onChange={(e) => setF({ ...f, tools: e.target.value })} />}</Field>
      <Field label="Critérios de aprovação" className="md:col-span-2">{(i) => <Textarea id={i} rows={2} value={f.approval_criteria} onChange={(e) => setF({ ...f, approval_criteria: e.target.value })} />}</Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Plano ativo</label>
    </fieldset>}
  </Modal>;
}
