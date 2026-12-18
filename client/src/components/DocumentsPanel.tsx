import { useState } from 'react';
import { Download, FileText, Trash2, Upload } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { DOC_TYPE, fmtDate } from '../lib/format';
import { Badge, Button, Empty, ErrorBox, Field, Input, Modal, Select, Spinner, useConfirm, useToast } from './ui';
import { EquipmentSelect } from './EquipmentSelect';

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export function DocumentUpload({ open, onClose, equipmentId, workOrderId, onSaved, defaultType = 'manual' }: { open: boolean; onClose: () => void; equipmentId?: number; workOrderId?: number; onSaved: () => void; defaultType?: string }) {
  const [f, setF] = useState<{ title: string; doc_type: string; equipment_id: number | ''; file: File | null }>({ title: '', doc_type: defaultType, equipment_id: equipmentId ?? '', file: null });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!f.file) e.file = 'Selecione um arquivo';
    if (f.title.trim().length < 2) e.title = 'Informe o título';
    if (!f.equipment_id && !workOrderId && f.doc_type !== 'norma') e.equipment_id = 'Relacione a um equipamento (exceto normas gerais)';
    setErr(e); if (Object.keys(e).length) return;
    const fd = new FormData();
    fd.append('title', f.title); fd.append('doc_type', f.doc_type); fd.append('equipment_id', String(f.equipment_id || ''));
    if (workOrderId) fd.append('work_order_id', String(workOrderId));
    fd.append('file', f.file!);
    setBusy(true);
    try { await api.post('/documents', fd); toast('success', 'Documento enviado.'); onSaved(); onClose(); setF({ title: '', doc_type: defaultType, equipment_id: equipmentId ?? '', file: null }); }
    catch (x: any) { toast('error', x.message); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title="Enviar documento" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit} icon={<Upload className="h-4 w-4" />}>Enviar</Button></>}>
    <div className="space-y-3">
      <Field label="Arquivo" required error={err.file} hint="PDF, imagens, DWG/DXF, Office, CSV, GLB/GLTF (modelos 3D) — até 60 MB">{(i) => <Input id={i} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.svg,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.csv,.txt,.glb,.gltf,.zip"
        onChange={(e) => { const file = e.target.files?.[0] ?? null; setF((x) => ({ ...x, file, title: x.title || (file?.name.replace(/\.[^.]+$/, '') ?? ''), doc_type: file && /\.(glb|gltf)$/i.test(file.name) ? 'modelo3d' : x.doc_type })); }} />}</Field>
      <Field label="Título" required error={err.title}>{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
      <Field label="Tipo">{(i) => <Select id={i} value={f.doc_type} onChange={(e) => setF({ ...f, doc_type: e.target.value })}>{Object.entries(DOC_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
      {!equipmentId && <Field label="Equipamento" error={err.equipment_id}>{(i) => <EquipmentSelect id={i} value={f.equipment_id} onChange={(v) => setF({ ...f, equipment_id: v })} emptyLabel="Nenhum (documento geral)" />}</Field>}
    </div>
  </Modal>;
}

export function DocumentsPanel({ equipmentId, workOrderId, showEquipment }: { equipmentId?: number; workOrderId?: number; showEquipment?: boolean }) {
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const { data, error, reload } = useApi<any[]>(`/documents${qs({ equipmentId, workOrderId, type, q })}`, [equipmentId, workOrderId, type, q]);
  const [up, setUp] = useState(false);
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const del = async (d: any) => {
    if (!(await confirm({ title: 'Excluir documento', message: `Excluir "${d.title}"?`, danger: true, confirmLabel: 'Excluir' }))) return;
    try { await api.del(`/documents/${d.id}`); toast('success', 'Documento excluído.'); reload(); } catch (e: any) { toast('error', e.message); }
  };
  return <div>
    <div className="mb-3 flex flex-wrap gap-2">
      <Input aria-label="Buscar documento" placeholder="Buscar título..." value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
      <Select aria-label="Tipo" className="w-auto" value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos os tipos</option>{Object.entries(DOC_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      <div className="flex-1" />
      {can('doc:upload') && <Button icon={<Upload className="h-4 w-4" />} onClick={() => setUp(true)}>Enviar documento</Button>}
    </div>
    {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : !data.length ? <Empty icon={<FileText className="h-8 w-8" />} title="Nenhum documento" /> :
      <ul className="divide-y divide-slate-100 dark:divide-slate-700">{data.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5">
        <FileText className="h-8 w-8 shrink-0 text-brand-600" />
        <div className="min-w-0 flex-1"><a href={d.file_path} target="_blank" rel="noreferrer" className="font-medium hover:underline">{d.title}</a>
          <p className="text-xs text-slate-500">{DOC_TYPE[d.doc_type] ?? d.doc_type} · {fmtSize(d.size)} · {fmtDate(d.created_at)} · {d.uploaded_by_name ?? '—'}
            {showEquipment && d.tag && <> · <b>{d.tag}</b></>}{d.order_number && <> · OS {d.order_number}</>}</p></div>
        {d.doc_type === 'modelo3d' && <Badge tone="purple">3D</Badge>}
        <a href={d.file_path} download={d.original_name} className="rounded p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label="Baixar"><Download className="h-4 w-4" /></a>
        {can('doc:delete') && <button onClick={() => del(d)} className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Excluir"><Trash2 className="h-4 w-4" /></button>}
      </li>)}</ul>}
    <DocumentUpload open={up} onClose={() => setUp(false)} equipmentId={equipmentId} workOrderId={workOrderId} onSaved={reload} />
  </div>;
}
