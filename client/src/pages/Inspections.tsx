import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, MinusCircle, Plus, XCircle } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { CONDITION, fmtDateTime, VARIABLES, fmtNum } from '../lib/format';
import { Button, Card, DefList, Empty, ErrorBox, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Table } from '../components/ui';
import { EquipmentSelect } from '../components/EquipmentSelect';
import { PhotoGallery } from '../components/Photos';

export default function Inspections() {
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState({ equipmentId: '' as number | '', condition: '', from: '', to: '' });
  const { data, error, reload } = useApi<any[]>(`/inspections${qs(f)}`, [JSON.stringify(f)]);
  const openId = sp.get('id');
  const { can } = useAuth();
  const nav = useNavigate();
  return <div>
    <PageHeader title="Inspeções técnicas" icon={<ClipboardCheck />} subtitle="Registros de campo com checklist, medições e evidências fotográficas"
      actions={can('inspection:create') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => nav('/inspecoes/nova')}>Nova inspeção</Button>} />
    <Card>
      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <EquipmentSelect value={f.equipmentId} onChange={(v) => setF({ ...f, equipmentId: v })} emptyLabel="Todos os equipamentos" includeInactive />
        <Select aria-label="Condição" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}><option value="">Todas as condições</option>{['normal', 'atencao', 'alerta', 'critico'].map((c) => <option key={c} value={c}>{CONDITION[c].label}</option>)}</Select>
        <Input type="date" aria-label="De" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <Input type="date" aria-label="Até" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : !data ? <Spinner /> : !data.length ? <Empty title="Nenhuma inspeção encontrada" /> :
        <Table><thead><tr><th className="th">Data</th><th className="th">Equipamento</th><th className="th">Condição</th><th className="th">Resumo</th><th className="th">Inspetor</th><th className="th text-right">Fotos</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">{data.map((i) => <tr key={i.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-graphite-700/40" onClick={() => setSp({ id: String(i.id) })}>
            <td className="td whitespace-nowrap">{fmtDateTime(i.performed_at)}</td><td className="td"><span className="font-mono font-medium">{i.tag}</span><p className="text-xs text-slate-500">{i.equipment_name}</p></td>
            <td className="td"><StatusBadge map={CONDITION} value={i.condition} /></td><td className="td max-w-sm"><p className="line-clamp-2 text-sm">{i.summary}</p></td>
            <td className="td text-sm">{i.inspector_name}</td><td className="td text-right">{i.photo_count}</td></tr>)}</tbody></Table>}
    </Card>
    <InspectionModal id={openId} onClose={() => setSp({})} />
  </div>;
}

function InspectionModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, reload } = useApi<any>(id ? `/inspections/${id}` : null, [id]);
  const nav = useNavigate();
  const icon = { ok: <CheckCircle2 className="h-4 w-4 text-green-600" />, nok: <XCircle className="h-4 w-4 text-red-600" />, na: <MinusCircle className="h-4 w-4 text-slate-400" /> } as Record<string, any>;
  return <Modal open={!!id} onClose={onClose} title={data ? `Inspeção — ${data.tag}` : 'Inspeção'} size="lg"
    footer={data && <><Button variant="secondary" onClick={() => nav(`/relatorios?tipo=inspecao&id=${data.id}`)}>Gerar relatório PDF</Button><Button onClick={() => nav(`/equipamentos/${data.equipment_id}`)}>Ver equipamento</Button></>}>
    {!data ? <Spinner /> : <div className="space-y-4">
      <DefList cols={3} items={[['Equipamento', `${data.tag} — ${data.equipment_name}`], ['Data', fmtDateTime(data.performed_at)], ['Inspetor', data.inspector_name], ['Condição', <StatusBadge map={CONDITION} value={data.condition} />], ['Setor', data.sector], ['Local', data.location]]} />
      <DefList cols={1} items={[['Condições encontradas', data.summary], ['Anomalias identificadas', data.findings], ['Recomendações', data.recommendations]]} />
      {data.checklist.length > 0 && <div><p className="label">Checklist</p><ul className="space-y-1 text-sm">{data.checklist.map((c: any, i: number) => <li key={i} className="flex items-start gap-2">{icon[c.status]}<span>{c.item}{c.note && <span className="text-slate-500"> — {c.note}</span>}</span></li>)}</ul></div>}
      {data.readings.length > 0 && <div><p className="label">Medições</p><div className="flex flex-wrap gap-2 text-sm">{data.readings.map((r: any) => <span key={r.variable} className="rounded bg-slate-100 px-2 py-1 dark:bg-graphite-900">{VARIABLES[r.variable]?.label}: <b>{fmtNum(r.value, 2)} {VARIABLES[r.variable]?.unit}</b></span>)}</div></div>}
      <div><p className="label">Fotografias</p><PhotoGallery photos={data.photos} onChange={reload} /></div>
    </div>}
  </Modal>;
}
