import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Boxes, Save } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { toInputDate } from '../lib/format';
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, Textarea, fieldErrors, useToast } from '../components/ui';
import { UserSelect } from '../components/EquipmentSelect';

const EMPTY: Record<string, any> = {
  asset_code: '', tag: '', name: '', category: '', manufacturer: '', model: '', serial_number: '', manufacture_year: '', location: '', sector: '', technician_id: null,
  power_kw: '', voltage_v: '', current_a: '', rpm: '', temp_normal_c: '', pressure_bar: '', vibration_ref_mms: '', operating_hours: 0, installed_at: '', useful_life_years: '',
  status: 'operacao', model_kind: 'generico', notes: '',
};
const CATEGORIES = ['Motor elétrico', 'Bomba centrífuga', 'Compressor de ar', 'Redutor', 'Ventilador industrial', 'Esteira transportadora', 'Painel elétrico', 'Trocador de calor', 'Outro'];
const KIND_BY_CAT: Record<string, string> = { 'Motor elétrico': 'motor', 'Bomba centrífuga': 'bomba', 'Compressor de ar': 'compressor', Redutor: 'redutor', 'Ventilador industrial': 'ventilador', 'Esteira transportadora': 'esteira' };

export default function EquipmentForm() {
  const { id } = useParams();
  const editing = !!id;
  const { data, error } = useApi<any>(editing ? `/equipment/${id}` : null);
  const meta = useApi<any>('/equipment/meta');
  const [f, setF] = useState<Record<string, any>>(EMPTY);
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const nav = useNavigate();
  useEffect(() => { if (data) setF({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, data[k] ?? EMPTY[k]])), installed_at: toInputDate(data.installed_at) }); }, [data]);
  if (editing && error) return <ErrorBox message={error} />;
  if (editing && !data) return <Spinner />;

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.asset_code.trim()) e.asset_code = 'Obrigatório';
    if (!/^[A-Za-z0-9._\-/]{2,}$/.test(f.tag)) e.tag = 'TAG obrigatória (letras, números, - _ . /)';
    if (f.name.trim().length < 3) e.name = 'Mínimo de 3 caracteres';
    if (!f.category) e.category = 'Obrigatório';
    for (const k of ['power_kw', 'voltage_v', 'current_a', 'rpm', 'pressure_bar', 'vibration_ref_mms', 'operating_hours', 'useful_life_years'])
      if (f[k] !== '' && f[k] != null && (isNaN(Number(f[k])) || Number(f[k]) < 0)) e[k] = 'Número ≥ 0';
    if (f.manufacture_year && (Number(f.manufacture_year) < 1900 || Number(f.manufacture_year) > new Date().getFullYear() + 1)) e.manufacture_year = 'Ano inválido';
    setErr(e); return !Object.keys(e).length;
  };
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) { toast('error', 'Corrija os campos destacados.'); return; }
    setBusy(true);
    try {
      const body = { ...f, model_kind: f.model_kind === 'generico' ? KIND_BY_CAT[f.category] ?? 'generico' : f.model_kind };
      const r = editing ? await api.put(`/equipment/${id}`, body) : await api.post('/equipment', body);
      toast('success', editing ? 'Equipamento atualizado.' : 'Equipamento cadastrado. Limites de operação padrão foram criados a partir dos dados nominais.');
      nav(`/equipamentos/${r.id}`);
    } catch (e: any) { setErr(fieldErrors(e)); toast('error', e.message); } finally { setBusy(false); }
  };
  const num = (k: string, label: string, unit: string, hint?: string) =>
    <Field label={`${label} (${unit})`} error={err[k]} hint={hint}>{(i) => <Input id={i} type="number" step="any" inputMode="decimal" value={f[k] ?? ''} onChange={set(k)} invalid={!!err[k]} />}</Field>;
  const txt = (k: string, label: string, req = false, ph?: string) =>
    <Field label={label} error={err[k]} required={req}>{(i) => <Input id={i} value={f[k] ?? ''} onChange={set(k)} invalid={!!err[k]} placeholder={ph} />}</Field>;

  return <form onSubmit={submit} noValidate>
    <PageHeader title={editing ? `Editar ${data.tag}` : 'Novo equipamento'} icon={<Boxes />}
      actions={<><Button variant="secondary" onClick={() => nav(-1)}>Cancelar</Button><Button type="submit" loading={busy} icon={<Save className="h-4 w-4" />}>Salvar</Button></>} />
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Identificação">
        <div className="grid gap-3 sm:grid-cols-2">
          {txt('asset_code', 'Código patrimonial', true, 'PAT-000123')}
          {txt('tag', 'TAG industrial', true, 'MOT-102')}
          <div className="sm:col-span-2">{txt('name', 'Nome do equipamento', true)}</div>
          <Field label="Categoria" required error={err.category}>{(i) => <><Input id={i} list="cats" value={f.category} onChange={set('category')} invalid={!!err.category} />
            <datalist id="cats">{[...new Set([...CATEGORIES, ...(meta.data?.categories ?? [])])].map((c) => <option key={c} value={c} />)}</datalist></>}</Field>
          {txt('manufacturer', 'Fabricante')}
          {txt('model', 'Modelo')}
          {txt('serial_number', 'Número de série')}
          <Field label="Ano de fabricação" error={err.manufacture_year}>{(i) => <Input id={i} type="number" value={f.manufacture_year ?? ''} onChange={set('manufacture_year')} invalid={!!err.manufacture_year} />}</Field>
          <Field label="Setor industrial">{(i) => <><Input id={i} list="sectors" value={f.sector ?? ''} onChange={set('sector')} /><datalist id="sectors">{meta.data?.sectors.map((s: string) => <option key={s} value={s} />)}</datalist></>}</Field>
          <div className="sm:col-span-2">{txt('location', 'Localização')}</div>
          <Field label="Responsável técnico">{(i) => <UserSelect id={i} value={f.technician_id} onChange={(v) => setF((x) => ({ ...x, technician_id: v }))} />}</Field>
          <Field label="Status">{(i) => <Select id={i} value={f.status} onChange={set('status')}><option value="operacao">Em operação</option><option value="manutencao">Em manutenção</option><option value="parado">Parado</option><option value="desativado">Desativado</option></Select>}</Field>
        </div>
      </Card>
      <Card title="Informações técnicas" subtitle="Os valores nominais geram limites de operação padrão (ajustáveis no monitoramento)">
        <div className="grid gap-3 sm:grid-cols-2">
          {num('power_kw', 'Potência', 'kW')}
          {num('voltage_v', 'Tensão', 'V')}
          {num('current_a', 'Corrente nominal', 'A')}
          {num('rpm', 'Rotação nominal', 'RPM')}
          {num('temp_normal_c', 'Temperatura normal de operação', '°C')}
          {num('pressure_bar', 'Pressão de trabalho', 'bar')}
          {num('vibration_ref_mms', 'Vibração de referência', 'mm/s', 'Velocidade RMS (ISO 10816)')}
          {num('operating_hours', 'Horas de operação', 'h', 'Atualizado automaticamente por horímetro')}
          <Field label="Data de instalação">{(i) => <Input id={i} type="date" value={f.installed_at ?? ''} onChange={set('installed_at')} />}</Field>
          {num('useful_life_years', 'Vida útil estimada', 'anos')}
          <Field label="Modelo 3D (visualização RA)" hint="Usado quando não há arquivo GLB próprio">{(i) => <Select id={i} value={f.model_kind} onChange={set('model_kind')}>
            <option value="generico">Automático pela categoria</option><option value="motor">Motor</option><option value="bomba">Bomba</option><option value="compressor">Compressor</option><option value="redutor">Redutor</option><option value="ventilador">Ventilador</option><option value="esteira">Esteira</option></Select>}</Field>
          <div className="sm:col-span-2"><Field label="Observações">{(i) => <Textarea id={i} value={f.notes ?? ''} onChange={set('notes')} />}</Field></div>
        </div>
      </Card>
    </div>
    <p className="mt-3 text-xs text-slate-500">Documentação (manuais, desenhos, diagramas, certificados, modelos 3D) e fotografias são anexadas na página do equipamento após o cadastro.</p>
  </form>;
}
