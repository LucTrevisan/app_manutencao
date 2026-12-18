import { useLayoutEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Field, Input, Modal, Notice, Select, Textarea, fieldErrors, useToast } from './ui';
import { EquipmentSelect, UserSelect } from './EquipmentSelect';

export function WorkOrderForm({ open, onClose, equipmentId, initial, onSaved }: { open: boolean; onClose: () => void; equipmentId?: number; initial?: any; onSaved?: (wo: any) => void }) {
  const editing = !!initial?.id;
  const blank = { equipment_id: equipmentId ?? '', type: 'corretiva', description: '', priority: 'media', assigned_to: null as number | null, due_at: '', is_failure: true, notes: '' };
  const [f, setF] = useState<any>(blank);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const nav = useNavigate();
  const { can } = useAuth();
  useLayoutEffect(() => { if (open) { setErr({}); setF(initial ? { ...blank, ...initial, due_at: initial.due_at ? initial.due_at.slice(0, 10) : '' } : { ...blank, equipment_id: equipmentId ?? '' }); } /* eslint-disable-next-line */ }, [open]);
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.equipment_id) e.equipment_id = 'Selecione o equipamento';
    if ((f.description ?? '').trim().length < 5) e.description = 'Descreva o problema (mín. 5 caracteres)';
    setErr(e); if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const body = { ...f, due_at: f.due_at || null, is_failure: f.type === 'corretiva' ? !!f.is_failure : false };
      const wo = editing ? await api.put(`/work-orders/${initial.id}`, { ...initial, ...body }) : await api.post('/work-orders', body, { offlineQueue: 'Ordem de serviço' });
      toast('success', editing ? 'OS atualizada.' : `OS ${wo.number} aberta${wo.status === 'aguardando_aprovacao' ? ' — aguardando aprovação do gestor/engenheiro' : ''}.`);
      onSaved?.(wo); onClose();
      if (!editing) nav(`/os/${wo.id}`);
    } catch (x: any) {
      if (x.details?.queued) { toast('warning', x.message); onClose(); }
      else { setErr(fieldErrors(x)); toast('error', x.message); }
    } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title={editing ? `Editar ${initial.number}` : 'Abrir ordem de serviço'}
    footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>{editing ? 'Salvar' : 'Abrir OS'}</Button></>}>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Equipamento" required error={err.equipment_id} className="sm:col-span-2">{(i) => <EquipmentSelect id={i} value={f.equipment_id} onChange={(v) => setF({ ...f, equipment_id: v })} invalid={!!err.equipment_id} disabled={editing} />}</Field>
      <Field label="Tipo de manutenção">{(i) => <Select id={i} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="corretiva">Corretiva</option><option value="preventiva">Preventiva</option><option value="preditiva">Preditiva</option><option value="inspecao">Inspeção</option></Select>}</Field>
      <Field label="Prioridade">{(i) => <Select id={i} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="baixa">Baixa</option><option value="media">Média</option><option value="alta">Alta</option><option value="urgente">Urgente</option></Select>}</Field>
      <Field label="Descrição do problema" required error={err.description} className="sm:col-span-2">{(i) => <Textarea id={i} rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} invalid={!!err.description} />}</Field>
      <Field label="Técnico responsável">{(i) => <UserSelect id={i} value={f.assigned_to} onChange={(v) => setF({ ...f, assigned_to: v })} />}</Field>
      <Field label="Data prevista">{(i) => <Input id={i} type="date" value={f.due_at} onChange={(e) => setF({ ...f, due_at: e.target.value })} />}</Field>
      {f.type === 'corretiva' && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={!!f.is_failure} onChange={(e) => setF({ ...f, is_failure: e.target.checked })} />Registrar como falha (entra no cálculo de MTBF/MTTR)</label>}
      {!editing && !can('os:approve') && <div className="sm:col-span-2"><Notice tone="yellow">Seu perfil abre OS com status <b>Aguardando aprovação</b>. Um gestor ou engenheiro precisará aprová-la.</Notice></div>}
    </div>
  </Modal>;
}
