import { useEffect, useRef, useState } from 'react';
import { Camera, Columns2, ImagePlus, Pencil, SwitchCamera, Trash2, Upload, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { enqueuePhoto } from '../lib/offline';
import { fmtDateTime, PHOTO_CATEGORY } from '../lib/format';
import { Badge, Button, Empty, Field, Input, Modal, Select, Textarea, cx, useConfirm, useToast } from './ui';

export interface Annotation { x: number; y: number; w: number; h: number; label: string; color?: string }
export interface Photo { id: number; equipment_id: number; file_path: string; caption?: string; notes?: string; category: string; phase: string; taken_at: string; user_name?: string; annotations: Annotation[]; tag?: string; work_order_id?: number | null; inspection_id?: number | null }

const MAX_DIM = 1600;

/** Redimensiona e carimba a imagem (TAG, data/hora, técnico) — evidência rastreável. */
export async function processImage(src: Blob, stamp: string[]): Promise<{ blob: Blob; dataUrl: string }> {
  const url = URL.createObjectURL(src);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Imagem inválida ou formato não suportado')); i.src = url; });
    const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const fs = Math.max(14, Math.round(w / 55));
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    const lh = fs * 1.35, boxH = lh * stamp.length + fs * 0.6;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, h - boxH, w, boxH);
    ctx.fillStyle = '#fff';
    stamp.forEach((s, i) => ctx.fillText(s, fs * 0.6, h - boxH + fs * 0.3 + lh * (i + 1) - fs * 0.3));
    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    const blob = await (await fetch(dataUrl)).blob();
    return { blob, dataUrl };
  } finally { URL.revokeObjectURL(url); }
}

/** Câmera do dispositivo via getUserMedia, com troca frontal/traseira. */
export function CameraCapture({ open, onClose, onCapture }: { open: boolean; onClose: () => void; onCapture: (b: Blob) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    setErr('');
    if (!navigator.mediaDevices?.getUserMedia) { setErr('Este navegador não permite acesso à câmera (requer HTTPS ou localhost). Use "Enviar arquivo".'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; video.current.play().catch(() => undefined); } })
      .catch((e) => setErr(e.name === 'NotAllowedError' ? 'Permissão de câmera negada. Libere o acesso nas configurações do navegador.' : `Não foi possível abrir a câmera: ${e.message}`));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [open, facing]);
  const shoot = () => {
    const v = video.current; if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) { onCapture(b); onClose(); } }, 'image/jpeg', 0.92);
  };
  if (!open) return null;
  return <div className="fixed inset-0 z-[70] flex flex-col bg-black">
    <div className="flex items-center justify-between p-3 text-white"><span className="font-medium">Câmera</span><button onClick={onClose} aria-label="Fechar câmera"><X /></button></div>
    <div className="relative flex flex-1 items-center justify-center overflow-hidden">
      {err ? <p className="max-w-sm p-6 text-center text-white">{err}</p> : <video ref={video} playsInline muted className="max-h-full max-w-full" />}
    </div>
    <div className="flex items-center justify-center gap-8 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
      <button className="rounded-full bg-white/15 p-3 text-white" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Alternar câmera"><SwitchCamera /></button>
      <button disabled={!!err} onClick={shoot} className="h-16 w-16 rounded-full border-4 border-white bg-white/30 disabled:opacity-40" aria-label="Capturar foto" />
      <span className="w-12" />
    </div>
  </div>;
}

/** Desenho de regiões (retângulos) com rótulo sobre a imagem. Coordenadas normalizadas 0..1. */
export function PhotoAnnotator({ src, value, onChange, readOnly }: { src: string; value: Annotation[]; onChange?: (a: Annotation[]) => void; readOnly?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [pending, setPending] = useState<Annotation | null>(null);
  const [label, setLabel] = useState('');
  const [color, setColor] = useState('#ef4444');
  const pos = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const down = (e: React.PointerEvent) => { if (readOnly || pending) return; (e.target as HTMLElement).setPointerCapture(e.pointerId); const p = pos(e); setStart(p); setDraft({ ...p, w: 0, h: 0, label: '', color }); };
  const move = (e: React.PointerEvent) => { if (!start) return; const p = pos(e); setDraft({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y), label: '', color }); };
  const up = () => { if (draft && draft.w > 0.02 && draft.h > 0.02) { setPending(draft); setLabel(''); } setStart(null); setDraft(null); };
  const confirm = () => { if (!pending) return; onChange?.([...value, { ...pending, label: label.trim() || 'Problema identificado', color }]); setPending(null); };
  const boxes = [...value, ...(draft ? [draft] : []), ...(pending ? [pending] : [])];
  return <div>
    <div ref={box} className={cx('relative select-none overflow-hidden rounded-lg bg-slate-900', !readOnly && 'cursor-crosshair touch-none')} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
      <img src={src} alt="Fotografia" className="pointer-events-none block w-full" draggable={false} />
      {boxes.map((a, i) => <div key={i} className="pointer-events-none absolute border-[3px]" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%`, borderColor: a.color ?? '#ef4444' }}>
        {a.label && <span className="absolute -top-6 left-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold text-white" style={{ background: a.color ?? '#ef4444' }}>{i + 1}. {a.label}</span>}
      </div>)}
    </div>
    {!readOnly && <div className="mt-2 space-y-2">
      {pending ? <div className="flex flex-wrap items-end gap-2 rounded-lg border border-brand-200 bg-brand-50 p-2 dark:border-brand-500/30 dark:bg-brand-500/10">
        <Field label="Descrição da região" className="min-w-48 flex-1">{(i) => <Input id={i} autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: trinca na carcaça" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), confirm())} />}</Field>
        <Button size="sm" onClick={confirm}>Adicionar</Button><Button size="sm" variant="ghost" onClick={() => setPending(null)}>Descartar</Button>
      </div> : <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500"><Pencil className="h-3.5 w-3.5" />Arraste sobre a imagem para marcar uma região com problema.
        <span className="ml-auto flex gap-1">{['#ef4444', '#f59e0b', '#2563eb'].map((c) => <button key={c} type="button" aria-label={`Cor ${c}`} onClick={() => setColor(c)} className={cx('h-5 w-5 rounded-full ring-offset-1', color === c && 'ring-2 ring-slate-500')} style={{ background: c }} />)}</span></div>}
      {value.length > 0 && <ul className="space-y-1 text-sm">{value.map((a, i) => <li key={i} className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: a.color }} />{i + 1}. {a.label}
        <button type="button" className="ml-auto text-slate-400 hover:text-red-600" onClick={() => onChange?.(value.filter((_, j) => j !== i))} aria-label="Remover região"><Trash2 className="h-4 w-4" /></button></li>)}</ul>}
    </div>}
  </div>;
}

/** Fluxo completo: capturar/enviar → carimbar → anotar → descrever → upload. */
export function PhotoUploader({ equipmentId, equipmentTag, workOrderId, inspectionId, phase = 'geral', onUploaded, compact }: {
  equipmentId: number | ''; equipmentTag?: string; workOrderId?: number; inspectionId?: number; phase?: 'geral' | 'antes' | 'depois'; onUploaded: (p: Photo) => void; compact?: boolean;
}) {
  const { user, can } = useAuth();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [cam, setCam] = useState(false);
  const [img, setImg] = useState<{ blob: Blob; dataUrl: string; takenAt: Date } | null>(null);
  const [meta, setMeta] = useState({ category: 'geral', caption: '', notes: '', phase });
  const [ann, setAnn] = useState<Annotation[]>([]);
  const [busy, setBusy] = useState(false);
  if (!can('inspection:create')) return null;
  const handle = async (b: Blob) => {
    try {
      const takenAt = new Date();
      const r = await processImage(b, [`${equipmentTag ?? ''}  ·  ${takenAt.toLocaleString('pt-BR')}`, `Responsável: ${user?.name ?? ''}`]);
      setImg({ ...r, takenAt }); setAnn([]); setMeta({ category: 'geral', caption: '', notes: '', phase });
    } catch (e: any) { toast('error', e.message); }
  };
  const save = async () => {
    if (!img || !equipmentId) return;
    setBusy(true);
    const fields: Record<string, string> = { equipment_id: String(equipmentId), category: meta.category, caption: meta.caption, notes: meta.notes, phase: meta.phase, taken_at: img.takenAt.toISOString(), annotations: JSON.stringify(ann) };
    if (workOrderId) fields.work_order_id = String(workOrderId);
    if (inspectionId) fields.inspection_id = String(inspectionId);
    const fd = new FormData();
    Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
    fd.append('photo', img.blob, `foto-${Date.now()}.jpg`);
    try { const p = await api.post<Photo>('/photos', fd); onUploaded(p); toast('success', 'Fotografia registrada.'); setImg(null); }
    catch (e: any) {
      if (e.status === 0) { await enqueuePhoto(fields, img.dataUrl); toast('warning', 'Sem conexão: a foto foi guardada no dispositivo e será enviada ao reconectar.'); setImg(null); }
      else toast('error', e.message);
    } finally { setBusy(false); }
  };
  return <>
    <div className="flex flex-wrap gap-2">
      <Button size={compact ? 'sm' : 'md'} icon={<Camera className="h-4 w-4" />} disabled={!equipmentId} onClick={() => setCam(true)}>Fotografar</Button>
      <Button size={compact ? 'sm' : 'md'} variant="secondary" icon={<Upload className="h-4 w-4" />} disabled={!equipmentId} onClick={() => fileRef.current?.click()}>Enviar arquivo</Button>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handle(f); e.target.value = ''; }} />
    </div>
    <CameraCapture open={cam} onClose={() => setCam(false)} onCapture={handle} />
    <Modal open={!!img} onClose={() => setImg(null)} title="Registrar evidência fotográfica" size="lg"
      footer={<><Button variant="secondary" onClick={() => setImg(null)}>Descartar</Button><Button loading={busy} onClick={save} icon={<ImagePlus className="h-4 w-4" />}>Salvar fotografia</Button></>}>
      {img && <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <PhotoAnnotator src={img.dataUrl} value={ann} onChange={setAnn} />
        <div className="space-y-3">
          <p className="text-xs text-slate-500">Data/hora e técnico registrados automaticamente: <b>{img.takenAt.toLocaleString('pt-BR')}</b> · {user?.name}</p>
          <Field label="Categoria">{(i) => <Select id={i} value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>{Object.entries(PHOTO_CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          {workOrderId && <Field label="Momento">{(i) => <Select id={i} value={meta.phase} onChange={(e) => setMeta({ ...meta, phase: e.target.value as any })}><option value="antes">Antes da intervenção</option><option value="depois">Depois da intervenção</option><option value="geral">Geral</option></Select>}</Field>}
          <Field label="Descrição da imagem">{(i) => <Input id={i} value={meta.caption} maxLength={300} onChange={(e) => setMeta({ ...meta, caption: e.target.value })} placeholder="Ex.: vazamento no selo mecânico" />}</Field>
          <Field label="Anotações sobre a ocorrência">{(i) => <Textarea id={i} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} />}</Field>
        </div>
      </div>}
    </Modal>
  </>;
}

/** Comparação lado a lado com controle deslizante (anterior × atual). */
export function PhotoCompare({ a, b }: { a: Photo; b: Photo }) {
  const [pos, setPos] = useState(50);
  const [older, newer] = new Date(a.taken_at) <= new Date(b.taken_at) ? [a, b] : [b, a];
  return <div>
    <div className="relative overflow-hidden rounded-lg bg-slate-900">
      <img src={newer.file_path} alt="Atual" className="block w-full" />
      <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}><img src={older.file_path} alt="Anterior" className="block w-full" /></div>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${pos}%` }} />
      <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">Anterior · {fmtDateTime(older.taken_at)}</span>
      <span className="absolute right-2 top-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">Atual · {fmtDateTime(newer.taken_at)}</span>
    </div>
    <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="mt-3 w-full" aria-label="Posição da comparação" />
    <div className="mt-2 grid grid-cols-2 gap-4 text-sm"><p><b>Anterior:</b> {older.caption || PHOTO_CATEGORY[older.category]}</p><p><b>Atual:</b> {newer.caption || PHOTO_CATEGORY[newer.category]}</p></div>
  </div>;
}

export function PhotoGallery({ photos, onChange, emptyText = 'Nenhuma fotografia registrada.' }: { photos: Photo[]; onChange?: () => void; emptyText?: string }) {
  const [view, setView] = useState<Photo | null>(null);
  const [editAnn, setEditAnn] = useState<Annotation[] | null>(null);
  const [cmp, setCmp] = useState<number[]>([]);
  const [cmpOpen, setCmpOpen] = useState(false);
  const [cat, setCat] = useState('');
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const list = cat ? photos.filter((p) => p.category === cat) : photos;
  const toggleCmp = (id: number) => setCmp((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c.slice(-1), id]));
  const del = async (p: Photo) => {
    if (!(await confirm({ title: 'Excluir fotografia', message: 'A evidência será removida permanentemente. Esta ação fica registrada no histórico.', danger: true, confirmLabel: 'Excluir' }))) return;
    try { await api.del(`/photos/${p.id}`); setView(null); onChange?.(); toast('success', 'Fotografia excluída.'); } catch (e: any) { toast('error', e.message); }
  };
  const saveAnn = async () => {
    if (!view || !editAnn) return;
    try { await api.patch(`/photos/${view.id}`, { annotations: editAnn }); setView({ ...view, annotations: editAnn }); setEditAnn(null); onChange?.(); toast('success', 'Marcações salvas.'); } catch (e: any) { toast('error', e.message); }
  };
  if (!photos.length) return <Empty icon={<Camera className="h-8 w-8" />} title={emptyText} />;
  const cats = [...new Set(photos.map((p) => p.category))];
  return <div>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Select aria-label="Filtrar categoria" className="w-auto" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Todas as categorias ({photos.length})</option>{cats.map((c) => <option key={c} value={c}>{PHOTO_CATEGORY[c] ?? c}</option>)}</Select>
      <span className="text-xs text-slate-500">Selecione 2 fotos (☐) para comparar</span>
      <Button size="sm" variant="secondary" icon={<Columns2 className="h-4 w-4" />} disabled={cmp.length !== 2} onClick={() => setCmpOpen(true)}>Comparar</Button>
    </div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {list.map((p) => <figure key={p.id} className={cx('group relative overflow-hidden rounded-lg border bg-slate-50 dark:bg-graphite-900', cmp.includes(p.id) ? 'border-brand-500 ring-2 ring-brand-500' : 'border-slate-200 dark:border-slate-700')}>
        <button onClick={() => setView(p)} className="block w-full"><div className="relative aspect-[4/3] overflow-hidden">
          <img src={p.file_path} alt={p.caption || 'Fotografia'} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />
          {p.annotations?.length > 0 && <span className="absolute bottom-1 right-1 rounded bg-red-600 px-1.5 text-[10px] font-semibold text-white">{p.annotations.length} marcação(ões)</span>}
          {p.phase !== 'geral' && <span className="absolute left-1 top-1"><Badge tone={p.phase === 'antes' ? 'orange' : 'green'}>{p.phase}</Badge></span>}
        </div></button>
        <label className="absolute right-1 top-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded bg-white/90 dark:bg-graphite-800/90" title="Selecionar para comparação">
          <input type="checkbox" checked={cmp.includes(p.id)} onChange={() => toggleCmp(p.id)} aria-label="Selecionar para comparar" /></label>
        <figcaption className="p-2 text-xs"><p className="truncate font-medium">{p.caption || PHOTO_CATEGORY[p.category]}</p><p className="text-slate-500">{fmtDateTime(p.taken_at)}{p.tag && ` · ${p.tag}`}</p></figcaption>
      </figure>)}
    </div>
    <Modal open={!!view} onClose={() => { setView(null); setEditAnn(null); }} title={view?.caption || 'Fotografia'} size="lg"
      footer={view && <>
        {can('photo:delete') && <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => del(view)} className="mr-auto">Excluir</Button>}
        {can('inspection:create') && (editAnn ? <><Button variant="secondary" onClick={() => setEditAnn(null)}>Cancelar</Button><Button onClick={saveAnn}>Salvar marcações</Button></>
          : <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditAnn(view.annotations ?? [])}>Marcar regiões</Button>)}
        <a href={view.file_path} target="_blank" rel="noreferrer"><Button variant="ghost">Abrir original</Button></a>
      </>}>
      {view && <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <PhotoAnnotator src={view.file_path} value={editAnn ?? view.annotations ?? []} onChange={setEditAnn} readOnly={!editAnn} />
        <dl className="space-y-2 text-sm">
          <div><dt className="label">Data e hora</dt><dd>{fmtDateTime(view.taken_at)}</dd></div>
          <div><dt className="label">Técnico responsável</dt><dd>{view.user_name ?? '—'}</dd></div>
          <div><dt className="label">Categoria</dt><dd>{PHOTO_CATEGORY[view.category] ?? view.category}</dd></div>
          {view.tag && <div><dt className="label">Equipamento</dt><dd>{view.tag}</dd></div>}
          <div><dt className="label">Anotações</dt><dd className="whitespace-pre-wrap">{view.notes || '—'}</dd></div>
          {!editAnn && view.annotations?.length > 0 && <div><dt className="label">Regiões marcadas</dt><dd><ol className="list-inside list-decimal">{view.annotations.map((a, i) => <li key={i}>{a.label}</li>)}</ol></dd></div>}
        </dl>
      </div>}
    </Modal>
    <Modal open={cmpOpen} onClose={() => setCmpOpen(false)} title="Comparação de fotografias" size="lg">
      {cmp.length === 2 && <PhotoCompare a={photos.find((p) => p.id === cmp[0])!} b={photos.find((p) => p.id === cmp[1])!} />}
    </Modal>
  </div>;
}
