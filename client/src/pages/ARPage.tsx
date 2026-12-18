import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Boxes, Camera, CameraOff, ChevronLeft, ChevronRight, Eye, Glasses, Layers, ListChecks, MapPin, QrCode, Search, Wrench } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useServerEvents } from '../lib/hooks';
import { CONDITION, fmtNum, VARIABLES, WO_STATUS, SEVERITY, relTime } from '../lib/format';
import { Badge, Button, Card, DefList, ErrorBox, Input, Notice, PageHeader, Select, Spinner, StatusBadge, cx, useToast } from '../components/ui';
import { QrScanner } from '../components/QrScanner';
import type { EquipmentScene, PartInfo, Step } from '../ar/scene';

export default function ARPage() {
  const [sp, setSp] = useSearchParams();
  const eqId = sp.get('equipamento') ? Number(sp.get('equipamento')) : null;
  const [scan, setScan] = useState(!eqId);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const nav = useNavigate();
  const resolve = useCallback(async (text: string) => {
    setErr('');
    // URL do próprio sistema (/equipamentos/ID) ou TAG / código patrimonial
    const m = text.match(/\/equipamentos\/(\d+)/);
    try {
      const id = m ? Number(m[1]) : (await api.get(`/equipment/lookup/${encodeURIComponent(text.trim())}`)).id;
      setScan(false); setSp({ equipamento: String(id) });
    } catch (e: any) { setErr(e.message); }
  }, [setSp]);

  return <div>
    <PageHeader title="QR Code · Visualização 3D · Realidade Aumentada" icon={<QrCode />} subtitle="Identifique o equipamento e visualize dados, componentes e procedimentos sobre o modelo 3D ou o ambiente real" />
    <Card className="mb-4" title="Identificação do equipamento" actions={<Button size="sm" variant={scan ? 'secondary' : 'primary'} icon={scan ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />} onClick={() => setScan(!scan)}>{scan ? 'Fechar câmera' : 'Ler QR Code'}</Button>}>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        {scan && <QrScanner onResult={resolve} />}
        <div className="flex-1 space-y-2">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) resolve(code); }}>
            <Input aria-label="TAG ou código" placeholder="Digite a TAG (ex.: MOT-101) ou código patrimonial" value={code} onChange={(e) => setCode(e.target.value)} />
            <Button type="submit" icon={<Search className="h-4 w-4" />}>Buscar</Button>
          </form>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <p className="text-xs text-slate-500">Os QR Codes são gerados e impressos na página de cada equipamento. A câmera do celular também abre o link diretamente.</p>
        </div>
      </div>
    </Card>
    {eqId ? <Viewer key={eqId} id={eqId} onOpen={(p) => nav(p)} /> : <Notice>Leia um QR Code ou digite a TAG para carregar o equipamento.</Notice>}
  </div>;
}

function Viewer({ id, onOpen }: { id: number; onOpen: (path: string) => void }) {
  const eq = useApi<any>(`/equipment/${id}`, [id]);
  const analysis = useApi<any>(`/equipment/${id}/analysis?days=30`, [id]);
  const docs = useApi<any[]>(`/documents?equipmentId=${id}&type=modelo3d`, [id]);
  const orders = useApi<any[]>(`/work-orders?equipmentId=${id}&status=aberta,aguardando_aprovacao,em_execucao,aguardando_pecas`, [id]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<EquipmentScene | null>(null);
  const modRef = useRef<typeof import('../ar/scene') | null>(null);
  const [status, setStatus] = useState('Inicializando 3D...');
  const [fatal, setFatal] = useState('');
  const [part, setPart] = useState<PartInfo | null>(null);
  const [model, setModel] = useState('procedural');
  const [exploded, setExploded] = useState(false);
  const [points, setPoints] = useState(true);
  const [panel, setPanel] = useState(true);
  const [arOk, setArOk] = useState<boolean | null>(null);
  const [inAr, setInAr] = useState(false);
  const [step, setStep] = useState(-1);
  const [checks, setChecks] = useState<boolean[]>([]);
  const [ready, setReady] = useState(false);
  const toast = useToast();
  useServerEvents({ analysis: (d) => { if (d.equipmentId === id) analysis.reload(); }, measurements: (d) => { if (d.equipmentIds?.includes(id)) analysis.reload(); } });

  const kind = eq.data?.model_kind && eq.data.model_kind !== 'generico' ? eq.data.model_kind : 'generico';
  const proc = modRef.current?.PROCEDURES[kind] ?? null;

  // A) inicialização da cena (import dinâmico: Babylon só é baixado nesta página)
  useEffect(() => {
    let disposed = false;
    const onErr = (e: ErrorEvent) => setStatus(`Erro: ${e.message}`);
    window.addEventListener('error', onErr);
    (async () => {
      try {
        const mod = await import('../ar/scene');
        if (disposed || !canvas.current) return;
        modRef.current = mod;
        const s = new mod.EquipmentScene(canvas.current);
        s.onPick = (p) => setPart(p);
        s.onStatus = setStatus;
        sceneRef.current = s;
        setReady(true);
        mod.EquipmentScene.arSupported().then(setArOk);
      } catch (e: any) { setFatal(`Não foi possível iniciar o 3D (WebGL): ${e.message}`); }
    })();
    return () => { disposed = true; window.removeEventListener('error', onErr); sceneRef.current?.dispose(); sceneRef.current = null; };
  }, []);

  // B) modelo
  useEffect(() => {
    const s = sceneRef.current;
    if (!ready || !s || !eq.data) return;
    setPart(null); setExploded(false); setStep(-1);
    (async () => {
      try {
        if (model === 'procedural') s.buildProcedural(kind);
        else { const d = docs.data?.find((x) => String(x.id) === model); if (d) await s.loadGlb(d.file_path, d.file_path.toLowerCase().endsWith('.gltf') ? '.gltf' : '.glb'); }
      } catch (e: any) { setStatus(`Falha ao carregar o modelo: ${e.message}. Exibindo modelo ilustrativo.`); s.buildProcedural(kind); }
      applyOverlay();
    })();
  }, [ready, eq.data, model]); // eslint-disable-line

  // dados sobrepostos + componentes que necessitam manutenção
  const applyOverlay = useCallback(() => {
    const s = sceneRef.current, mod = modRef.current;
    if (!s || !mod || !eq.data) return;
    s.showInspectionPoints(points);
    const vars: any[] = analysis.data?.variables ?? [];
    const pri = ['temperatura', 'vibracao', 'corrente', 'pressao', 'rotacao', 'tensao'];
    const readings = vars.filter((v) => v.stats.count > 0).sort((a, b) => pri.indexOf(a.variable) - pri.indexOf(b.variable)).slice(0, 5)
      .map((v) => ({ label: v.label, value: `${fmtNum(v.stats.last, 2)} ${v.unit}`, tone: v.condition }));
    const cond = analysis.data?.condition ?? 'inconclusivo';
    s.setOverlay(panel ? { tag: eq.data.tag, name: eq.data.name, condition: CONDITION[cond]?.label ?? cond, tone: cond, readings, alerts: eq.data.alerts.map((a: any) => a.message) } : null);
    const marks = vars.filter((v) => ['atencao', 'alerta', 'critico'].includes(v.condition)).flatMap((v) => (mod.VARIABLE_PARTS[v.variable] ?? []).map((partHint) => ({ partHint, tone: v.condition })));
    s.markComponents(marks);
  }, [analysis.data, eq.data, points, panel]);
  useEffect(() => { if (ready) applyOverlay(); }, [ready, applyOverlay]);

  useEffect(() => { if (proc) setChecks(proc.steps.map(() => false)); }, [proc?.title]); // eslint-disable-line
  const goStep = (i: number) => { if (!proc) return; const n = Math.max(0, Math.min(proc.steps.length - 1, i)); setStep(n); sceneRef.current?.runStep(proc.steps[n] as Step); if (proc.steps[n].explode !== undefined) setExploded(!!proc.steps[n].explode); };
  const enterAR = async () => {
    if (!overlay.current || !sceneRef.current) return;
    try {
      await sceneRef.current.enterAR(overlay.current); setInAr(true);
      sceneRef.current.xr?.baseExperience.onStateChangedObservable.add((st) => { if (st === 3 /* NOT_IN_XR */) setInAr(false); });
    } catch (e: any) { toast('warning', `Realidade aumentada indisponível neste dispositivo/navegador. ${e?.message ?? ''}`); }
  };
  const exitAR = () => { sceneRef.current?.xr?.baseExperience.exitXRAsync(); setInAr(false); };

  if (eq.error) return <ErrorBox message={eq.error} />;
  if (!eq.data) return <Spinner />;
  const e = eq.data;
  const cond = analysis.data?.condition;

  return <div className="grid gap-4 2xl:grid-cols-[1fr_380px]">
    <Card title={<span className="flex items-center gap-2"><Boxes className="h-4 w-4" />{e.tag} — modelo 3D {model === 'procedural' && <Badge tone="gray">ilustrativo</Badge>}</span>}
      actions={<>
        <Select aria-label="Modelo 3D" className="w-auto py-1 text-xs" value={model} onChange={(ev) => setModel(ev.target.value)}>
          <option value="procedural">Modelo paramétrico ({kind})</option>{(docs.data ?? []).map((d) => <option key={d.id} value={String(d.id)}>GLB: {d.title}</option>)}</Select>
        <Button size="sm" variant={exploded ? 'primary' : 'secondary'} icon={<Layers className="h-4 w-4" />} onClick={() => { sceneRef.current?.setExploded(!exploded); setExploded(!exploded); }}>Vista explodida</Button>
        <Button size="sm" variant={points ? 'primary' : 'secondary'} icon={<MapPin className="h-4 w-4" />} onClick={() => setPoints(!points)}>Pontos de inspeção</Button>
        <Button size="sm" variant={panel ? 'primary' : 'secondary'} icon={<Eye className="h-4 w-4" />} onClick={() => setPanel(!panel)}>Painel de dados</Button>
        <Button size="sm" variant="success" icon={<Glasses className="h-4 w-4" />} disabled={!arOk} onClick={enterAR} title={arOk ? 'Abrir sessão WebXR immersive-ar' : 'WebXR AR não suportado neste navegador'}>Entrar em RA</Button>
      </>}>
      {fatal ? <ErrorBox message={fatal} /> : <div className="relative">
        <canvas ref={canvas} className="h-[52vh] min-h-[340px] w-full touch-none rounded-lg bg-slate-200 outline-none dark:bg-graphite-900" aria-label={`Modelo 3D de ${e.tag}. Arraste para girar, use a roda ou pinça para zoom e toque nos componentes.`} />
        {/* painel não-cobridor (pointer-events só nos filhos) */}
        <div className="pointer-events-none absolute left-2 top-2 max-w-[70%] rounded bg-white/85 px-2 py-1 text-[11px] text-slate-600 dark:bg-graphite-800/85 dark:text-slate-300">{status}</div>
      </div>}
      {arOk === false && <div className="mt-2"><Notice tone="gray">Este navegador/dispositivo não oferece WebXR AR (requer Chrome no Android com ARCore e HTTPS). Use a visualização 3D acima — os dados e procedimentos são os mesmos.</Notice></div>}

      {/* Raiz do DOM overlay: vira camada sobre a câmera durante a sessão de RA */}
      <div ref={overlay} id="ar-overlay" className={cx('mt-3 space-y-3', inAr && 'ar-active')}>
        {inAr && <div className="flex justify-between"><Badge tone="green" dot>RA ativa — {e.tag}</Badge><Button size="sm" variant="danger" onClick={exitAR}>Sair da RA</Button></div>}
        {part && <div className="rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm dark:border-sky-500/40 dark:bg-sky-500/10">
          <p className="font-semibold">{part.label}</p><p className="text-slate-600 dark:text-slate-300">{part.description}</p>{part.inspection && <p className="mt-1 text-xs"><b>Ponto de inspeção:</b> {part.inspection}</p>}</div>}
        {proc && <div className="rounded-lg border border-slate-200 bg-white/95 p-3 dark:border-slate-700 dark:bg-graphite-800/95">
          <div className="mb-2 flex items-center justify-between gap-2"><p className="flex items-center gap-2 text-sm font-semibold"><ListChecks className="h-4 w-4" />Assistência: {proc.title}</p>
            <span className="text-xs text-slate-500">{checks.filter(Boolean).length}/{proc.steps.length}</span></div>
          {step < 0 ? <Button size="sm" onClick={() => goStep(0)}>Iniciar passo a passo</Button> : <>
            <p className="mb-2 text-sm"><b>Passo {step + 1}:</b> {proc.steps[step].text}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" icon={<ChevronLeft className="h-4 w-4" />} disabled={step === 0} onClick={() => goStep(step - 1)}>Anterior</Button>
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={!!checks[step]} onChange={() => setChecks(checks.map((c, i) => (i === step ? !c : c)))} />Concluído</label>
              <Button size="sm" icon={<ChevronRight className="h-4 w-4" />} disabled={step === proc.steps.length - 1} onClick={() => { setChecks(checks.map((c, i) => (i === step ? true : c))); goStep(step + 1); }}>Próximo</Button>
            </div>
            <ol className="mt-2 space-y-0.5 text-xs">{proc.steps.map((s, i) => <li key={i}><button onClick={() => goStep(i)} className={cx('text-left', i === step ? 'font-semibold text-brand-700 dark:text-brand-300' : checks[i] ? 'text-slate-400 line-through' : 'text-slate-600 dark:text-slate-400')}>{i + 1}. {s.text}</button></li>)}</ol>
          </>}
          <p className="mt-2 text-[11px] text-slate-500">Procedimento ilustrativo. Siga sempre o procedimento oficial e as normas de segurança (NR-10/NR-12).</p>
        </div>}
      </div>
    </Card>

    <div className="space-y-4">
      <Card title="Informações técnicas" actions={<Link to={`/equipamentos/${id}`} className="text-xs text-brand-600 hover:underline">Ficha completa</Link>}>
        <div className="mb-3 flex flex-wrap gap-2">{cond && <StatusBadge map={CONDITION} value={cond} />}<Badge tone="gray">{e.category}</Badge></div>
        <DefList cols={2} items={[['TAG', e.tag], ['Fabricante', e.manufacturer], ['Modelo', e.model], ['Potência', e.power_kw ? `${e.power_kw} kW` : null], ['Rotação', e.rpm ? `${e.rpm} RPM` : null], ['Corrente', e.current_a ? `${e.current_a} A` : null], ['Local', e.location], ['Horas', `${fmtNum(e.operating_hours, 0)} h`]]} />
      </Card>
      <Card title="Condição operacional (ao vivo)">
        {!analysis.data ? <Spinner /> : <ul className="space-y-1.5 text-sm">{analysis.data.variables.filter((v: any) => v.stats.count > 0).map((v: any) => <li key={v.variable} className="flex items-center justify-between gap-2">
          <span>{VARIABLES[v.variable]?.label}</span><span className="flex items-center gap-2 tabular-nums"><b>{fmtNum(v.stats.last, 2)} {v.unit}</b><StatusBadge map={CONDITION} value={v.condition} /></span></li>)}</ul>}
        {e.alerts.length > 0 && <ul className="mt-3 space-y-1 text-xs">{e.alerts.slice(0, 4).map((a: any) => <li key={a.id}><StatusBadge map={SEVERITY} value={a.severity} /> {a.message}</li>)}</ul>}
        <p className="mt-2 text-[11px] text-slate-500">Componentes destacados em cor no modelo indicam variáveis em atenção/alerta/crítico.</p>
      </Card>
      <Card title="Histórico e OS abertas" actions={<Button size="sm" variant="secondary" icon={<Wrench className="h-4 w-4" />} onClick={() => onOpen(`/equipamentos/${id}`)}>Histórico</Button>}>
        {!orders.data ? <Spinner /> : !orders.data.length ? <p className="text-sm text-slate-500">Nenhuma OS em aberto.</p> :
          <ul className="space-y-1.5 text-sm">{orders.data.map((w) => <li key={w.id}><Link to={`/os/${w.id}`} className="flex items-center justify-between gap-2 hover:underline"><span className="truncate">{w.number} · {w.description}</span><StatusBadge map={WO_STATUS} value={w.status} /></Link></li>)}</ul>}
        {e.latest[0] && <p className="mt-2 text-xs text-slate-500">Última medição {relTime(e.latest[0].measured_at)}.</p>}
      </Card>
    </div>
  </div>;
}
