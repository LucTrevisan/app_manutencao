import { useLayoutEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ban, CheckCircle2, CheckSquare, FileText, Link2, Package, Pause, Pencil, Play, Plus, ShieldCheck, Square, Trash2, Wrench } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { DOC_TYPE, fmtDateTime, fmtMoney, fmtNum, PRIORITY, WO_STATUS, WO_TYPE } from '../lib/format';
import { Badge, Button, Card, DefList, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Spinner, StatusBadge, Table, Textarea, fieldErrors, useToast } from '../components/ui';
import { PhotoGallery, PhotoUploader } from '../components/Photos';
import { SignaturePad } from '../components/SignaturePad';
import { WorkOrderForm } from '../components/WorkOrderForm';
import { DocumentUpload } from '../components/DocumentsPanel';

type Part = { name: string; code?: string; qty: number; unit_cost: number };

export default function WorkOrderDetail() {
  const { id } = useParams();
  const { data: wo, error, reload } = useApi<any>(`/work-orders/${id}`, [id]);
  const { can, user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const [complete, setComplete] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [docUp, setDocUp] = useState(false);
  const [busy, setBusy] = useState('');

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!wo) return <Spinner />;
  const closed = ['concluida', 'cancelada'].includes(wo.status);

  const transition = async (status: string, r?: string) => {
    setBusy(status);
    try { await api.post(`/work-orders/${id}/status`, { status, reason: r }); toast('success', `Status: ${WO_STATUS[status].label}`); setCancel(false); setReason(''); reload(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(''); }
  };
  const toggleCheck = async (i: number) => {
    if (closed || !can('os:edit')) return;
    const checklist = wo.checklist.map((c: any, j: number) => (j === i ? { ...c, done: !c.done } : c));
    try { await api.put(`/work-orders/${id}`, { ...wo, checklist, due_at: wo.due_at }); reload(); } catch (e: any) { toast('error', e.message); }
  };
  const linkDoc = async (docId: number, link: boolean) => {
    try { await api.patch(`/documents/${docId}`, { work_order_id: link ? wo.id : null }); reload(); } catch (e: any) { toast('error', e.message); }
  };

  const before = wo.photos.filter((p: any) => p.phase === 'antes'), after = wo.photos.filter((p: any) => p.phase === 'depois'), other = wo.photos.filter((p: any) => p.phase === 'geral');
  const linked = wo.documents.filter((d: any) => d.work_order_id === wo.id), eqDocs = wo.documents.filter((d: any) => d.work_order_id !== wo.id);

  return <div>
    <PageHeader title={`${wo.number}`} icon={<Wrench />}
      subtitle={<span className="flex flex-wrap items-center gap-2"><Link to={`/equipamentos/${wo.equipment_id}`} className="font-mono hover:underline">{wo.tag}</Link> · {wo.equipment_name} <StatusBadge map={WO_STATUS} value={wo.status} /> <StatusBadge map={PRIORITY} value={wo.priority} /> <Badge tone="blue">{WO_TYPE[wo.type]}</Badge>{wo.is_demo && <Badge tone="yellow">fictícia</Badge>}</span>}
      actions={<>
        {wo.status === 'aguardando_aprovacao' && can('os:approve') && <Button variant="success" loading={busy === 'aberta'} icon={<ShieldCheck className="h-4 w-4" />} onClick={() => transition('aberta')}>Aprovar</Button>}
        {['aberta', 'aguardando_pecas'].includes(wo.status) && can('os:edit') && <Button loading={busy === 'em_execucao'} icon={<Play className="h-4 w-4" />} onClick={() => transition('em_execucao')}>{wo.status === 'aberta' ? 'Iniciar execução' : 'Retomar execução'}</Button>}
        {['aberta', 'em_execucao'].includes(wo.status) && can('os:edit') && <Button variant="secondary" loading={busy === 'aguardando_pecas'} icon={<Pause className="h-4 w-4" />} onClick={() => transition('aguardando_pecas')}>Aguardando peças</Button>}
        {['em_execucao', 'aberta', 'aguardando_pecas'].includes(wo.status) && can('os:complete') && <Button variant="success" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => setComplete(true)}>Finalizar OS</Button>}
        {!closed && can('os:edit') && <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(true)}>Editar</Button>}
        {!closed && can('os:edit') && <Button variant="ghost" className="text-red-600" icon={<Ban className="h-4 w-4" />} onClick={() => setCancel(true)}>Cancelar OS</Button>}
        <Button variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => nav(`/relatorios?tipo=manutencao&id=${wo.id}`)}>Relatório PDF</Button>
      </>} />

    {wo.status === 'aguardando_aprovacao' && <div className="mb-4"><Notice tone="yellow">Esta OS foi aberta por {wo.opened_by_name} e aguarda aprovação de um gestor ou engenheiro.</Notice></div>}

    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card title="Dados da ordem de serviço">
          <DefList cols={3} items={[
            ['Equipamento', <Link to={`/equipamentos/${wo.equipment_id}`} className="hover:underline">{wo.tag} — {wo.equipment_name}</Link>], ['Tipo de manutenção', WO_TYPE[wo.type]], ['Prioridade', PRIORITY[wo.priority].label],
            ['Técnico responsável', wo.assigned_name], ['Aberta por', wo.opened_by_name], ['Data de abertura', fmtDateTime(wo.opened_at)],
            ['Data prevista', fmtDateTime(wo.due_at)], ['Início da execução', fmtDateTime(wo.started_at)], ['Data de conclusão', fmtDateTime(wo.completed_at)],
            ['Aprovada por', wo.approved_by_name ? `${wo.approved_by_name} em ${fmtDateTime(wo.approved_at)}` : null], ['Plano preventivo', wo.plan_title], ['Conta como falha', wo.is_failure ? 'Sim (MTBF/MTTR)' : 'Não'],
          ]} />
          <div className="mt-4 space-y-3">
            <DefList cols={1} items={[['Descrição do problema', <span className="whitespace-pre-wrap">{wo.description}</span>], ['Diagnóstico', wo.diagnosis], ['Procedimentos executados', wo.procedures && <span className="whitespace-pre-wrap">{wo.procedures}</span>], ['Observações técnicas', wo.notes && <span className="whitespace-pre-wrap">{wo.notes}</span>]]} />
          </div>
        </Card>

        {wo.checklist.length > 0 && <Card title="Checklist de atividades" subtitle={`${wo.checklist.filter((c: any) => c.done).length}/${wo.checklist.length} concluído(s)`}>
          <ul className="space-y-1">{wo.checklist.map((c: any, i: number) => <li key={i}><button disabled={closed || !can('os:edit')} onClick={() => toggleCheck(i)} className="flex w-full items-center gap-2 rounded px-1 py-1 text-left text-sm hover:bg-slate-50 disabled:hover:bg-transparent dark:hover:bg-graphite-700">
            {c.done ? <CheckSquare className="h-5 w-5 text-green-600" /> : <Square className="h-5 w-5 text-slate-400" />}<span className={c.done ? 'text-slate-500 line-through' : ''}>{c.item}</span></button></li>)}</ul>
        </Card>}

        <Card title="Fotografias antes e depois" actions={!closed && <PhotoUploader compact equipmentId={wo.equipment_id} equipmentTag={wo.tag} workOrderId={wo.id} phase={wo.status === 'em_execucao' ? 'depois' : 'antes'} onUploaded={reload} />}>
          <div className="space-y-4">
            <div><p className="label">Antes da intervenção ({before.length})</p><PhotoGallery photos={before} onChange={reload} emptyText="Sem fotos do estado inicial." /></div>
            <div><p className="label">Depois da intervenção ({after.length})</p><PhotoGallery photos={after} onChange={reload} emptyText="Sem fotos do estado final." /></div>
            {other.length > 0 && <div><p className="label">Gerais</p><PhotoGallery photos={other} onChange={reload} /></div>}
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <Card title="Peças, tempo e custos">
          {wo.parts.length ? <Table><thead><tr><th className="th">Peça</th><th className="th text-right">Qtd</th><th className="th text-right">Total</th></tr></thead>
            <tbody>{wo.parts.map((p: Part, i: number) => <tr key={i}><td className="td">{p.name}</td><td className="td text-right">{fmtNum(p.qty, 2)}</td><td className="td text-right tabular-nums">{fmtMoney(p.qty * p.unit_cost)}</td></tr>)}</tbody></Table>
            : <p className="text-sm text-slate-500">Nenhuma peça registrada.</p>}
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between"><dt>Tempo de execução</dt><dd className="tabular-nums">{wo.labor_hours != null ? `${fmtNum(wo.labor_hours, 2)} h` : '—'}</dd></div>
            <div className="flex justify-between"><dt>Tempo de parada</dt><dd className="tabular-nums">{wo.downtime_hours != null ? `${fmtNum(wo.downtime_hours, 2)} h` : '—'}</dd></div>
            <div className="flex justify-between"><dt>Mão de obra</dt><dd className="tabular-nums">{fmtMoney(wo.labor_cost)}</dd></div>
            <div className="flex justify-between"><dt>Peças</dt><dd className="tabular-nums">{fmtMoney(wo.parts_cost)}</dd></div>
            <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold dark:border-slate-700"><dt>Total</dt><dd className="tabular-nums">{fmtMoney(wo.total_cost)}</dd></div>
          </dl>
        </Card>
        {wo.status === 'concluida' && <Card title="Confirmação do responsável">
          {wo.signature_data ? <img src={wo.signature_data} alt="Assinatura" className="h-24 rounded border border-slate-200 bg-white" /> : <p className="text-sm text-slate-500">Concluída por confirmação (sem assinatura manuscrita).</p>}
          <p className="mt-2 text-sm"><b>{wo.signed_by_name}</b> · {fmtDateTime(wo.signed_at)}</p>
        </Card>}
        <Card title="Documentos e procedimentos" actions={can('doc:upload') && <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setDocUp(true)}>Anexar</Button>}>
          {linked.length ? <ul className="space-y-1.5 text-sm">{linked.map((d: any) => <li key={d.id} className="flex items-center gap-2"><FileText className="h-4 w-4 text-brand-600" /><a href={d.file_path} target="_blank" rel="noreferrer" className="flex-1 hover:underline">{d.title}</a>
            {can('doc:upload') && <button onClick={() => linkDoc(d.id, false)} className="text-slate-400 hover:text-red-600" aria-label="Desvincular"><Trash2 className="h-4 w-4" /></button>}</li>)}</ul> : <p className="text-sm text-slate-500">Nenhum documento vinculado à OS.</p>}
          {eqDocs.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs text-slate-500">Documentos do equipamento ({eqDocs.length})</summary>
            <ul className="mt-2 space-y-1.5 text-sm">{eqDocs.map((d: any) => <li key={d.id} className="flex items-center gap-2"><a href={d.file_path} target="_blank" rel="noreferrer" className="flex-1 hover:underline">{d.title} <span className="text-xs text-slate-500">({DOC_TYPE[d.doc_type]})</span></a>
              {can('doc:upload') && d.equipment_id && <button onClick={() => linkDoc(d.id, true)} className="text-brand-600" title="Vincular à OS" aria-label="Vincular à OS"><Link2 className="h-4 w-4" /></button>}</li>)}</ul></details>}
        </Card>
        <Card title="Histórico da OS">
          {wo.history.length ? <ol className="space-y-2 text-xs">{wo.history.map((h: any) => <li key={h.id}><b>{h.action.replace('_', ' ')}</b> · {h.user_name} · {fmtDateTime(h.created_at)}
            {h.details?.de && h.details?.para && <span className="text-slate-500"> ({WO_STATUS[h.details.de]?.label} → {WO_STATUS[h.details.para]?.label})</span>}{h.details?.motivo && <p className="text-slate-500">Motivo: {h.details.motivo}</p>}</li>)}</ol>
            : <Empty title="Sem registros" />}
        </Card>
      </div>
    </div>

    <WorkOrderForm open={edit} onClose={() => setEdit(false)} initial={wo} onSaved={reload} />
    <CompleteModal open={complete} onClose={() => setComplete(false)} wo={wo} defaultName={user?.name ?? ''} onDone={reload} />
    <DocumentUpload open={docUp} onClose={() => setDocUp(false)} equipmentId={wo.equipment_id} workOrderId={wo.id} onSaved={reload} defaultType="procedimento" />
    <Modal open={cancel} onClose={() => setCancel(false)} title="Cancelar ordem de serviço" size="sm"
      footer={<><Button variant="secondary" onClick={() => setCancel(false)}>Voltar</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={busy === 'cancelada'} onClick={() => transition('cancelada', reason)}>Cancelar OS</Button></>}>
      <Field label="Motivo do cancelamento" required>{(i) => <Textarea id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Modal>
  </div>;
}

function CompleteModal({ open, onClose, wo, defaultName, onDone }: { open: boolean; onClose: () => void; wo: any; defaultName: string; onDone: () => void }) {
  const [f, setF] = useState<any>({});
  const [parts, setParts] = useState<Part[]>([]);
  const [sig, setSig] = useState<string | null>(null);
  const [mode, setMode] = useState<'assinatura' | 'confirmacao'>('assinatura');
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  // useLayoutEffect: inicializa o formulário antes da primeira pintura (evita perder o que for digitado logo ao abrir)
  useLayoutEffect(() => {
    if (!open) return;
    setErr({}); setSig(null);
    setF({ diagnosis: wo.diagnosis ?? '', procedures: wo.procedures ?? '', labor_hours: wo.labor_hours ?? '', downtime_hours: wo.downtime_hours ?? '', labor_cost: wo.labor_cost || '', notes: '', is_failure: wo.is_failure, signed_by_name: defaultName, confirm: false, checklist: wo.checklist ?? [] });
    setParts(wo.parts ?? []);
  }, [open]); // eslint-disable-line
  const partsCost = parts.reduce((s, p) => s + (Number(p.qty) || 0) * (Number(p.unit_cost) || 0), 0);
  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.diagnosis.trim().length < 3) e.diagnosis = 'Informe o diagnóstico';
    if (f.procedures.trim().length < 3) e.procedures = 'Descreva os procedimentos';
    if (f.labor_hours === '' || Number(f.labor_hours) < 0) e.labor_hours = 'Informe o tempo de execução';
    if (parts.some((p) => !p.name.trim() || !(Number(p.qty) > 0) || Number(p.unit_cost) < 0)) e.parts = 'Revise as peças (nome, quantidade > 0, custo ≥ 0)';
    if ((f.checklist ?? []).some((c: any) => !c.done)) e.checklist = 'Conclua todos os itens do checklist';
    if (mode === 'assinatura' && !sig) e.signature = 'Assine no quadro ou utilize confirmação';
    if (!f.confirm) e.confirm = 'Confirme a conclusão';
    setErr(e); if (Object.keys(e).length) { toast('error', `Corrija ${Object.keys(e).length} campo(s) destacado(s) antes de concluir.`); return; }
    setBusy(true);
    try {
      await api.post(`/work-orders/${wo.id}/complete`, { ...f, labor_hours: Number(f.labor_hours), downtime_hours: Number(f.downtime_hours || 0), labor_cost: Number(f.labor_cost || 0), parts: parts.map((p) => ({ ...p, qty: Number(p.qty), unit_cost: Number(p.unit_cost) })), signature_data: mode === 'assinatura' ? sig : null });
      toast('success', 'OS concluída e assinada.'); onDone(); onClose();
    } catch (x: any) { setErr({ ...fieldErrors(x), _: x.message }); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title={`Finalizar ${wo.number}`} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={submit} icon={<CheckCircle2 className="h-4 w-4" />}>Concluir OS</Button></>}>
    <div className="grid gap-3 md:grid-cols-2">
      <Field label="Diagnóstico" required error={err.diagnosis} className="md:col-span-2">{(i) => <Textarea id={i} value={f.diagnosis ?? ''} onChange={(e) => setF({ ...f, diagnosis: e.target.value })} invalid={!!err.diagnosis} />}</Field>
      <Field label="Procedimentos executados" required error={err.procedures} className="md:col-span-2">{(i) => <Textarea id={i} rows={4} value={f.procedures ?? ''} onChange={(e) => setF({ ...f, procedures: e.target.value })} invalid={!!err.procedures} />}</Field>
      <div className="md:col-span-2">
        <p className="label flex items-center gap-1"><Package className="h-3.5 w-3.5" />Peças utilizadas</p>
        {parts.map((p, i) => <div key={i} className="mb-2 grid grid-cols-[1fr_70px_100px_auto] gap-2">
          <Input aria-label="Peça" placeholder="Descrição da peça" value={p.name} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <Input aria-label="Quantidade" inputMode="decimal" placeholder="Qtd" value={p.qty} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, qty: e.target.value as any } : x)))} />
          <Input aria-label="Custo unitário" inputMode="decimal" placeholder="R$ unit." value={p.unit_cost} onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, unit_cost: e.target.value as any } : x)))} />
          <button onClick={() => setParts(parts.filter((_, j) => j !== i))} className="p-2 text-slate-400 hover:text-red-600" aria-label="Remover peça"><Trash2 className="h-4 w-4" /></button>
        </div>)}
        <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setParts([...parts, { name: '', qty: 1, unit_cost: 0 }])}>Adicionar peça</Button>
        {err.parts && <p className="mt-1 text-xs text-red-600">{err.parts}</p>}
      </div>
      <Field label="Tempo de execução (h)" required error={err.labor_hours}>{(i) => <Input id={i} type="number" step="0.25" min="0" value={f.labor_hours} onChange={(e) => setF({ ...f, labor_hours: e.target.value })} invalid={!!err.labor_hours} />}</Field>
      <Field label="Tempo de parada do equipamento (h)" hint="Usado no MTTR e disponibilidade">{(i) => <Input id={i} type="number" step="0.25" min="0" value={f.downtime_hours} onChange={(e) => setF({ ...f, downtime_hours: e.target.value })} />}</Field>
      <Field label="Custo de mão de obra (R$)">{(i) => <Input id={i} type="number" step="0.01" min="0" value={f.labor_cost} onChange={(e) => setF({ ...f, labor_cost: e.target.value })} />}</Field>
      <div className="flex flex-col justify-end text-sm"><p>Peças: <b>{fmtMoney(partsCost)}</b></p><p>Total: <b>{fmtMoney(partsCost + Number(f.labor_cost || 0))}</b></p></div>
      {wo.type === 'corretiva' && <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={!!f.is_failure} onChange={(e) => setF({ ...f, is_failure: e.target.checked })} />Registrar como falha (entra no MTBF/MTTR)</label>}
      {f.checklist?.length > 0 && <div className="md:col-span-2"><p className="label">Checklist</p>{f.checklist.map((c: any, i: number) => <label key={i} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.done} onChange={() => setF({ ...f, checklist: f.checklist.map((x: any, j: number) => (j === i ? { ...x, done: !x.done } : x)) })} />{c.item}</label>)}
        {err.checklist && <p className="text-xs text-red-600">{err.checklist}</p>}</div>}
      <Field label="Observações técnicas" className="md:col-span-2">{(i) => <Textarea id={i} value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} />}</Field>
      <div className="md:col-span-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div className="mb-2 flex gap-4 text-sm"><label className="flex items-center gap-1.5"><input type="radio" checked={mode === 'assinatura'} onChange={() => setMode('assinatura')} />Assinatura digital</label>
          <label className="flex items-center gap-1.5"><input type="radio" checked={mode === 'confirmacao'} onChange={() => setMode('confirmacao')} />Confirmação do responsável</label></div>
        <Field label="Nome do responsável" required error={err.signed_by_name}>{(i) => <Input id={i} value={f.signed_by_name ?? ''} onChange={(e) => setF({ ...f, signed_by_name: e.target.value })} />}</Field>
        {mode === 'assinatura' && <div className="mt-2"><SignaturePad onChange={setSig} />{err.signature && <p className="text-xs text-red-600">{err.signature}</p>}</div>}
        <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={!!f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.checked })} />Declaro que os serviços foram executados conforme descrito e o equipamento foi liberado em condições seguras de operação.</label>
        {err.confirm && <p className="text-xs text-red-600">{err.confirm}</p>}
      </div>
      {err._ && <p className="text-sm text-red-600 md:col-span-2">{err._}</p>}
    </div>
  </Modal>;
}
