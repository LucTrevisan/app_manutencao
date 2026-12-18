import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, FileUp, Plus, Radio, SlidersHorizontal, TrendingDown, TrendingUp } from 'lucide-react';
import { api, getToken } from '../lib/api';
import { useApi, useServerEvents } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { CONDITION, fmtDateTime, fmtNum, SEVERITY, toInputDateTime, VARIABLES } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, Select, Spinner, StatusBadge, Table, Textarea, cx, useToast } from './ui';
import { TimeSeriesChart } from './Charts';

export function EquipmentMonitor({ equipmentId, tag }: { equipmentId: number; tag?: string }) {
  const [days, setDays] = useState(30);
  const analysis = useApi<any>(`/equipment/${equipmentId}/analysis?days=${days}`, [equipmentId, days]);
  const vars: any[] = analysis.data?.variables ?? [];
  const [variable, setVariable] = useState<string>('');
  useEffect(() => {
    if (!vars.length) return;
    if (!vars.some((v) => v.variable === variable)) {
      const withData = vars.filter((v) => v.stats.count > 0);
      const worst = [...withData].sort((a, b) => rank(b.condition) - rank(a.condition))[0] ?? vars[0];
      setVariable(worst.variable);
    }
  }, [analysis.data]); // eslint-disable-line
  const series = useApi<any>(variable ? `/measurements/series?equipmentId=${equipmentId}&variable=${variable}&days=${days}` : null, [variable, days, equipmentId]);
  const [modal, setModal] = useState<'' | 'manual' | 'csv' | 'limits'>('');
  const [live, setLive] = useState<any[]>([]);
  const { can } = useAuth();
  useServerEvents({
    measurements: (d) => { if (d.equipmentIds?.includes(equipmentId)) { setLive((l) => [...d.latest.filter((m: any) => m.equipment_id === equipmentId), ...l].slice(0, 8)); series.reload(); } },
    analysis: (d) => { if (d.equipmentId === equipmentId) analysis.reload(); },
  });
  const reloadAll = () => { analysis.reload(); series.reload(); };

  if (analysis.error) return <ErrorBox message={analysis.error} onRetry={analysis.reload} />;
  if (!analysis.data) return <Spinner />;
  const cur = vars.find((v) => v.variable === variable);
  const info = VARIABLES[variable] ?? { label: variable, unit: '' };

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm">Condição geral:</span><StatusBadge map={CONDITION} value={analysis.data.condition} />
      <span className="hidden text-xs text-slate-500 md:inline">Método: {analysis.data.method}</span>
      <div className="flex-1" />
      <Select aria-label="Janela de análise" className="w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}>
        <option value={1}>24 horas</option><option value={7}>7 dias</option><option value={30}>30 dias</option><option value={60}>60 dias</option><option value={90}>90 dias</option></Select>
      {can('measurement:create') && <><Button icon={<Plus className="h-4 w-4" />} onClick={() => setModal('manual')}>Registrar medição</Button>
        <Button variant="secondary" icon={<FileUp className="h-4 w-4" />} onClick={() => setModal('csv')}>Importar CSV</Button></>}
      {can('limits:manage') && <Button variant="secondary" icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setModal('limits')}>Limites</Button>}
      <a href={`/api/measurements/export.csv?equipmentId=${equipmentId}&token=${encodeURIComponent(getToken() ?? '')}`}><Button variant="ghost" icon={<Download className="h-4 w-4" />}>CSV</Button></a>
    </div>

    {!vars.length ? <Empty title="Nenhuma variável monitorada">Registre medições ou configure limites de operação para iniciar o monitoramento.</Empty> : <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
        {vars.map((v) => {
          const s = v.stats; const tone = CONDITION[v.condition]?.tone ?? 'gray';
          return <button key={v.variable} onClick={() => setVariable(v.variable)} className={cx('card p-3 text-left transition', variable === v.variable ? 'ring-2 ring-brand-500' : 'hover:ring-1 hover:ring-slate-300')}>
            <div className="flex items-center justify-between gap-1"><span className="truncate text-xs font-medium text-slate-500">{v.label}</span><Badge tone={tone} dot>{CONDITION[v.condition]?.label}</Badge></div>
            <p className="mt-1 text-xl font-bold tabular-nums">{s.last != null ? fmtNum(s.last, 2) : '—'} <span className="text-xs font-normal text-slate-500">{v.unit}</span></p>
            <p className="flex items-center gap-1 text-[11px] text-slate-500">
              {s.slopePerDay != null && s.r2 >= 0.5 ? <>{s.slopePerDay > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}{fmtNum(s.slopePerDay, 3)}/dia</> : `${s.count} leitura(s)`}</p>
          </button>;
        })}
      </div>

      {cur && <div className="grid gap-4 xl:grid-cols-3">
        <Card title={`${info.label} (${info.unit})`} subtitle={`${cur.stats.count} medições na janela · última ${fmtDateTime(cur.stats.lastAt)}`} className="xl:col-span-2">
          {series.error ? <ErrorBox message={series.error} /> : !series.data ? <Spinner /> : !series.data.points.length ? <Empty title="Sem medições nesta janela" /> :
            <TimeSeriesChart points={series.data.points} limits={series.data.limits} unit={info.unit} />}
          {series.data?.points?.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer text-xs text-slate-500">Ver dados em tabela (últimas 50)</summary>
            <Table className="mt-2 max-h-64 overflow-y-auto"><thead><tr><th className="th">Data/hora</th><th className="th text-right">Valor</th><th className="th text-right">Média móvel</th><th className="th">Origem</th></tr></thead>
              <tbody>{series.data.points.slice(-50).reverse().map((p: any) => <tr key={p.t}><td className="td">{fmtDateTime(new Date(p.t))}</td><td className="td text-right tabular-nums">{fmtNum(p.value, 2)}</td><td className="td text-right tabular-nums">{fmtNum(p.ma, 2)}</td><td className="td text-xs">{p.source}</td></tr>)}</tbody></Table></details>}
        </Card>
        <Card title="Avaliação da variável" subtitle="Regras: limites, média móvel, tendência linear, desvio histórico">
          <div className="mb-3 flex items-center gap-2"><StatusBadge map={CONDITION} value={cur.condition} />{!cur.conclusive && <Badge tone="gray">dados insuficientes</Badge>}</div>
          {cur.findings.length > 0 && <ul className="mb-3 space-y-2">{cur.findings.map((f: any, i: number) => <li key={i} className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700">
            <div className="mb-1"><StatusBadge map={SEVERITY} value={f.severity} /> <span className="text-xs text-slate-500">regra: {f.rule}</span></div>{f.message}</li>)}</ul>}
          {cur.notes.map((n: string, i: number) => <Notice key={i} tone="gray">{n}</Notice>)}
          {cur.condition === 'normal' && !cur.findings.length && <p className="text-sm text-green-700 dark:text-green-400">Nenhuma regra violada. Comportamento compatível com o histórico e os limites.</p>}
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
            {[['Média', cur.stats.mean], ['Desvio padrão', cur.stats.std], ['Mínimo', cur.stats.min], ['Máximo', cur.stats.max], ['Média móvel (5)', cur.stats.movingAvg], ['Média histórica', cur.stats.baselineMean],
              ['Inclinação/dia', cur.stats.slopePerDay], ['R² tendência', cur.stats.r2], ['Desvio (σ)', cur.stats.zRecent]].map(([k, v]) =>
              <div key={k as string} className="rounded bg-slate-50 p-1.5 dark:bg-graphite-900"><dt className="text-slate-500">{k}</dt><dd className="font-semibold tabular-nums">{v == null ? '—' : fmtNum(v as number, 3)}</dd></div>)}
          </dl>
          {cur.limits && <p className="mt-3 text-xs text-slate-500">Limites: alerta {fmtNum(cur.limits.warn_low)}–{fmtNum(cur.limits.warn_high)} · alarme {fmtNum(cur.limits.alarm_low)}–{fmtNum(cur.limits.alarm_high)} {info.unit}</p>}
        </Card>
      </div>}
    </>}

    {live.length > 0 && <Card title={<span className="flex items-center gap-2"><Radio className="h-4 w-4 animate-pulse text-green-500" />Recebidas em tempo real</span>}>
      <div className="flex flex-wrap gap-2">{live.map((m, i) => <Badge key={i} tone="blue">{VARIABLES[m.variable]?.label}: {fmtNum(m.value, 2)} {m.unit} · {new Date(m.measured_at).toLocaleTimeString('pt-BR')}</Badge>)}</div>
    </Card>}

    <ManualEntry open={modal === 'manual'} onClose={() => setModal('')} equipmentId={equipmentId} onSaved={reloadAll} />
    <CsvImport open={modal === 'csv'} onClose={() => setModal('')} equipmentId={equipmentId} tag={tag} onSaved={reloadAll} />
    <LimitsEditor open={modal === 'limits'} onClose={() => setModal('')} equipmentId={equipmentId} current={vars.map((v) => ({ variable: v.variable, ...(v.limits ?? {}) }))} onSaved={reloadAll} />
  </div>;
}
const rank = (c: string) => ({ critico: 4, alerta: 3, atencao: 2, normal: 1, inconclusivo: 0 } as Record<string, number>)[c] ?? 0;

function ManualEntry({ open, onClose, equipmentId, onSaved }: { open: boolean; onClose: () => void; equipmentId: number; onSaved: () => void }) {
  const [when, setWhen] = useState(toInputDateTime());
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toast = useToast();
  const initialWhen = useRef('');
  // useLayoutEffect: limpa o formulário antes da primeira pintura, para não apagar o que o usuário já digitou
  useLayoutEffect(() => { if (open) { const w = toInputDateTime(); initialWhen.current = w; setWhen(w); setVals({}); setErr(''); } }, [open]);
  const submit = async () => {
    const at = when === initialWhen.current ? new Date().toISOString() : new Date(when).toISOString();
    const items = Object.entries(vals).filter(([, v]) => v !== '').map(([variable, v]) => ({ equipment_id: equipmentId, variable, value: Number(v.replace(',', '.')), measured_at: at }));
    if (!items.length) return setErr('Informe ao menos um valor.');
    if (items.some((i) => !Number.isFinite(i.value))) return setErr('Há valores não numéricos.');
    if (new Date(when) > new Date(Date.now() + 60000)) return setErr('A data não pode estar no futuro.');
    setBusy(true);
    try { const r = await api.post('/measurements', items, { offlineQueue: 'Medições' }); toast('success', `${r.inserted} medição(ões) registrada(s). Análise atualizada.`); onSaved(); onClose(); }
    catch (e: any) { if (e.details?.queued) { toast('warning', e.message); onClose(); } else setErr(e.message); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title="Registrar medições" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Registrar</Button></>}>
    <Field label="Data e hora da medição">{(i) => <Input id={i} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {Object.entries(VARIABLES).map(([k, v]) => <Field key={k} label={`${v.label} (${v.unit})`}>{(i) => <Input id={i} inputMode="decimal" value={vals[k] ?? ''} onChange={(e) => { const value = e.target.value; setVals((prev) => ({ ...prev, [k]: value })); }} />}</Field>)}
    </div>
    {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
  </Modal>;
}

function CsvImport({ open, onClose, equipmentId, tag, onSaved }: { open: boolean; onClose: () => void; equipmentId: number; tag?: string; onSaved: () => void }) {
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const toast = useToast();
  const example = `data_hora;tag;temperatura;vibracao;corrente\n${new Date().toLocaleDateString('pt-BR')} 08:00;${tag ?? 'TAG'};62,4;1,9;120,5\n${new Date().toLocaleDateString('pt-BR')} 09:00;${tag ?? 'TAG'};62,9;2,0;121,1`;
  const submit = async () => {
    setBusy(true); setResult(null);
    try { const r = await api.post('/measurements/import-csv', { csv, equipment_id: equipmentId }); setResult(r); toast('success', `${r.inserted} medição(ões) importada(s).`); onSaved(); }
    catch (e: any) { setResult({ error: e.message, errors: Array.isArray(e.details) ? e.details : [] }); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title="Importar medições (CSV)" size="lg" footer={<><Button variant="secondary" onClick={onClose}>Fechar</Button><Button loading={busy} disabled={!csv.trim()} onClick={submit}>Importar</Button></>}>
    <div className="space-y-3">
      <Notice>Cabeçalho obrigatório; separador <code>;</code> ou <code>,</code>. Formatos aceitos: <b>largo</b> (<code>data_hora;tag;temperatura;vibracao;...</code>) ou <b>longo</b> (<code>data_hora;tag;variavel;valor</code>). Sem coluna <code>tag</code>, as linhas são atribuídas a este equipamento. Datas ISO ou dd/mm/aaaa hh:mm.</Notice>
      <Input type="file" accept=".csv,text/csv" aria-label="Arquivo CSV" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
      <Textarea rows={8} className="font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={example} aria-label="Conteúdo CSV" />
      <Button size="sm" variant="ghost" onClick={() => setCsv(example)}>Usar exemplo</Button>
      {result && (result.error ? <ErrorBox message={result.error} /> : <Notice tone="blue">{result.inserted} medição(ões) importada(s).</Notice>)}
      {result?.errors?.length > 0 && <div className="max-h-40 overflow-y-auto rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <p className="font-semibold">Linhas rejeitadas:</p>{result.errors.map((x: any, i: number) => <p key={i}>{typeof x === 'string' ? x : `${x.index + 1}: ${x.reason}`}</p>)}</div>}
    </div>
  </Modal>;
}

function LimitsEditor({ open, onClose, equipmentId, current, onSaved }: { open: boolean; onClose: () => void; equipmentId: number; current: any[]; onSaved: () => void }) {
  const [rows, setRows] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const toast = useToast();
  useLayoutEffect(() => { if (open) { setErr(''); setRows(Object.fromEntries(Object.keys(VARIABLES).map((k) => { const c = current.find((x) => x.variable === k) ?? {}; return [k, { warn_low: c.warn_low ?? '', warn_high: c.warn_high ?? '', alarm_low: c.alarm_low ?? '', alarm_high: c.alarm_high ?? '' }]; }))); } }, [open]); // eslint-disable-line
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      await api.put(`/equipment/${equipmentId}/limits`, Object.entries(rows).map(([variable, r]) => ({ variable, ...r })));
      toast('success', 'Limites salvos e análise recalculada.'); onSaved(); onClose();
    } catch (e: any) { setErr(e.fields?.map((f: any) => `${f.field}: ${f.message}`).join('; ') || e.message); } finally { setBusy(false); }
  };
  const cell = (k: string, f: string) => <input aria-label={`${k} ${f}`} className="input px-2 py-1 text-right tabular-nums" inputMode="decimal" value={rows[k]?.[f] ?? ''} onChange={(e) => setRows({ ...rows, [k]: { ...rows[k], [f]: e.target.value } })} />;
  return <Modal open={open} onClose={onClose} title="Limites de operação" size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Salvar limites</Button></>}>
    <Notice>Faixa de <b>alerta</b> (amarelo) e de <b>alarme</b> (vermelho → crítico). Deixe em branco os limites não aplicáveis. Recomenda-se basear vibração na ISO 10816/20816 e temperatura na classe de isolamento/rolamentos.</Notice>
    <Table className="mt-3"><thead><tr><th className="th">Variável</th><th className="th">Alarme mín.</th><th className="th">Alerta mín.</th><th className="th">Alerta máx.</th><th className="th">Alarme máx.</th></tr></thead>
      <tbody>{Object.entries(VARIABLES).map(([k, v]) => <tr key={k}><td className="td whitespace-nowrap">{v.label} <span className="text-xs text-slate-500">({v.unit})</span></td>
        <td className="td">{cell(k, 'alarm_low')}</td><td className="td">{cell(k, 'warn_low')}</td><td className="td">{cell(k, 'warn_high')}</td><td className="td">{cell(k, 'alarm_high')}</td></tr>)}</tbody></Table>
    {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
  </Modal>;
}
