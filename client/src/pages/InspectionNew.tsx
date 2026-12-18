import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, MinusCircle, Plus, Trash2, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { CONDITION, toInputDateTime, VARIABLES } from '../lib/format';
import { Button, Card, Field, Input, Notice, PageHeader, Textarea, cx, fieldErrors, useToast } from '../components/ui';
import { EquipmentSelect } from '../components/EquipmentSelect';
import { PhotoGallery, PhotoUploader, type Photo } from '../components/Photos';
import { WorkOrderForm } from '../components/WorkOrderForm';

const DEFAULT_CHECKLIST = ['Ruído e vibração dentro do habitual', 'Temperatura da carcaça/mancais adequada', 'Ausência de vazamentos', 'Fixações, proteções e acoplamento íntegros',
  'Ausência de corrosão ou desgaste aparente', 'Painel/conexões elétricas sem aquecimento', 'Limpeza e ventilação adequadas', 'Sinalização e condições de segurança'];
type Item = { item: string; status: 'ok' | 'nok' | 'na'; note?: string };

export default function InspectionNew() {
  const [sp] = useSearchParams();
  const [eqId, setEqId] = useState<number | ''>(sp.get('equipamento') ? Number(sp.get('equipamento')) : '');
  const eq = useApi<any>(eqId ? `/equipment/${eqId}` : null, [eqId]);
  const [initialWhen] = useState(toInputDateTime());
  const [when, setWhen] = useState(initialWhen);
  const [checklist, setChecklist] = useState<Item[]>(DEFAULT_CHECKLIST.map((item) => ({ item, status: 'ok' })));
  const [newItem, setNewItem] = useState('');
  const [readings, setReadings] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [f, setF] = useState({ condition: 'normal', summary: '', findings: '', recommendations: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<any>(null);
  const [woOpen, setWoOpen] = useState(false);
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const nok = checklist.filter((c) => c.status === 'nok').length;
  useEffect(() => { if (nok && f.condition === 'normal') setF((x) => ({ ...x, condition: 'atencao' })); }, [nok]); // eslint-disable-line

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!eqId) e.equipment_id = 'Selecione o equipamento';
    if (f.summary.trim().length < 5) e.summary = 'Descreva as condições encontradas (mín. 5 caracteres)';
    const rd = Object.entries(readings).filter(([, v]) => v.trim() !== '').map(([variable, v]) => ({ variable, value: Number(v.replace(',', '.')) }));
    if (rd.some((r) => !Number.isFinite(r.value))) e.readings = 'Há medições com valor inválido';
    setErr(e);
    if (Object.keys(e).length) { toast('error', 'Corrija os campos destacados.'); return; }
    setBusy(true);
    try {
      const r = await api.post('/inspections', { equipment_id: eqId, performed_at: (when === initialWhen ? new Date() : new Date(when)).toISOString(), ...f, checklist, readings: rd, photo_ids: photos.map((p) => p.id) }, { offlineQueue: 'Inspeção' });
      setCreated(r); toast('success', 'Inspeção registrada.' + (rd.length ? ' Medições enviadas para análise.' : ''));
    } catch (x: any) {
      if (x.details?.queued) { toast('warning', x.message); nav('/inspecoes'); }
      else { setErr(fieldErrors(x)); toast('error', x.message); }
    } finally { setBusy(false); }
  };

  if (created) return <div className="mx-auto max-w-lg">
    <Card><div className="flex flex-col items-center gap-3 py-6 text-center">
      <CheckCircle2 className="h-14 w-14 text-green-500" />
      <h2 className="text-lg font-semibold">Inspeção registrada</h2>
      <p className="text-sm text-slate-500">{eq.data?.tag} · condição <b>{CONDITION[created.condition]?.label}</b> · {photos.length} foto(s)</p>
      {(created.condition === 'alerta' || created.condition === 'critico') && <Notice tone="yellow">Condição anormal registrada — um alerta foi gerado. Recomenda-se abrir uma ordem de serviço.</Notice>}
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => setWoOpen(true)}>Abrir OS a partir da inspeção</Button>
        <Button variant="secondary" onClick={() => nav(`/equipamentos/${eqId}`)}>Ver equipamento</Button>
        <Button variant="ghost" onClick={() => nav('/inspecoes')}>Lista de inspeções</Button>
      </div>
    </div></Card>
    <WorkOrderForm open={woOpen} onClose={() => setWoOpen(false)} equipmentId={eqId as number}
      initial={{ type: created.condition === 'critico' ? 'corretiva' : 'preditiva', priority: created.condition === 'critico' ? 'urgente' : 'alta', description: `Originada da inspeção de ${new Date(created.performed_at).toLocaleDateString('pt-BR')}: ${created.summary}${created.recommendations ? `\nRecomendação: ${created.recommendations}` : ''}` }} />
  </div>;

  const set = (i: number, patch: Partial<Item>) => setChecklist((c) => c.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return <div className="mx-auto max-w-5xl">
    <PageHeader title="Nova inspeção técnica" icon={<ClipboardCheck />} subtitle={`Inspetor: ${user?.name} · data/hora registradas automaticamente`}
      actions={<Button loading={busy} onClick={submit}>Registrar inspeção</Button>} />
    <div className="space-y-4">
      <Card title="1. Equipamento">
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <Field label="Equipamento" required error={err.equipment_id}>{(i) => <EquipmentSelect id={i} value={eqId} onChange={(v) => { setEqId(v); setPhotos([]); }} invalid={!!err.equipment_id} />}</Field>
          <Field label="Data e hora">{(i) => <Input id={i} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
        </div>
        {eq.data && <p className="mt-2 text-xs text-slate-500">{eq.data.category} · {eq.data.location} · ref.: {eq.data.temp_normal_c ?? '—'} °C, {eq.data.vibration_ref_mms ?? '—'} mm/s, {eq.data.current_a ?? '—'} A</p>}
      </Card>

      <Card title="2. Checklist de inspeção" subtitle={`${nok} item(ns) não conforme(s)`}>
        <ul className="divide-y divide-slate-100 dark:divide-slate-700">{checklist.map((c, i) => <li key={i} className="py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-sm">{c.item}</span>
            <div className="flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600" role="radiogroup" aria-label={c.item}>
              {([['ok', 'OK', <CheckCircle2 key="a" className="h-4 w-4" />, 'bg-green-600'], ['nok', 'Não conforme', <XCircle key="b" className="h-4 w-4" />, 'bg-red-600'], ['na', 'N/A', <MinusCircle key="c" className="h-4 w-4" />, 'bg-slate-500']] as const).map(([v, l, ic, bg]) =>
                <button key={v} type="button" role="radio" aria-checked={c.status === v} onClick={() => set(i, { status: v })} className={cx('flex items-center gap-1 px-2.5 py-1.5 text-xs', c.status === v ? `${bg} text-white` : 'bg-white dark:bg-graphite-900')}>{ic}<span className="hidden sm:inline">{l}</span></button>)}
            </div>
            <button type="button" onClick={() => setChecklist((x) => x.filter((_, j) => j !== i))} className="p-1 text-slate-400 hover:text-red-600" aria-label="Remover item"><Trash2 className="h-4 w-4" /></button>
          </div>
          {c.status === 'nok' && <Input className="mt-2" placeholder="Descreva a não conformidade" value={c.note ?? ''} onChange={(e) => set(i, { note: e.target.value })} aria-label="Observação" />}
        </li>)}</ul>
        <div className="mt-2 flex gap-2"><Input placeholder="Adicionar item ao checklist" value={newItem} onChange={(e) => setNewItem(e.target.value)} aria-label="Novo item" onKeyDown={(e) => { if (e.key === 'Enter' && newItem.trim()) { setChecklist([...checklist, { item: newItem.trim(), status: 'ok' }]); setNewItem(''); } }} />
          <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => { if (newItem.trim()) { setChecklist([...checklist, { item: newItem.trim(), status: 'ok' }]); setNewItem(''); } }}>Adicionar</Button></div>
      </Card>

      <Card title="3. Dados coletados (medições)" subtitle="Valores entram no histórico e na análise preditiva">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Object.entries(VARIABLES).map(([k, v]) => <Field key={k} label={`${v.label} (${v.unit})`}>{(i) => <Input id={i} inputMode="decimal" value={readings[k] ?? ''} onChange={(e) => setReadings({ ...readings, [k]: e.target.value })} />}</Field>)}</div>
        {err.readings && <p className="mt-2 text-sm text-red-600">{err.readings}</p>}
      </Card>

      <Card title="4. Registro fotográfico" subtitle="Fotografe pela câmera do dispositivo, marque regiões com problema e descreva" actions={<PhotoUploader compact equipmentId={eqId} equipmentTag={eq.data?.tag} onUploaded={(p) => setPhotos((x) => [p, ...x])} />}>
        {!eqId ? <p className="text-sm text-slate-500">Selecione o equipamento para registrar fotos.</p> : <PhotoGallery photos={photos} onChange={() => undefined} emptyText="Nenhuma foto nesta inspeção ainda." />}
      </Card>

      <Card title="5. Condição e recomendações">
        <div role="radiogroup" aria-label="Condição encontrada" className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(['normal', 'atencao', 'alerta', 'critico'] as const).map((c) => {
            const col = { normal: 'border-green-500 bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300', atencao: 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300', alerta: 'border-orange-500 bg-orange-50 text-orange-800 dark:bg-orange-500/10 dark:text-orange-300', critico: 'border-red-500 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300' }[c];
            return <button key={c} type="button" role="radio" aria-checked={f.condition === c} onClick={() => setF({ ...f, condition: c })} className={cx('rounded-lg border-2 px-3 py-2 text-sm font-semibold', f.condition === c ? col : 'border-slate-200 dark:border-slate-700')}>{CONDITION[c].label}</button>;
          })}
        </div>
        <div className="grid gap-3">
          <Field label="Condições encontradas (resumo)" required error={err.summary}>{(i) => <Textarea id={i} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} invalid={!!err.summary} />}</Field>
          <Field label="Anomalias identificadas">{(i) => <Textarea id={i} value={f.findings} onChange={(e) => setF({ ...f, findings: e.target.value })} />}</Field>
          <Field label="Recomendações">{(i) => <Textarea id={i} value={f.recommendations} onChange={(e) => setF({ ...f, recommendations: e.target.value })} />}</Field>
        </div>
      </Card>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => nav(-1)}>Cancelar</Button><Button loading={busy} onClick={submit}>Registrar inspeção</Button></div>
    </div>
  </div>;
}
