import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, FileText, Printer, Share2 } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { WO_TYPE, fmtDate, fmtDateTime, toInputDate, CONDITION } from '../lib/format';
import { Button, Card, Empty, Field, Input, Notice, PageHeader, Select, Spinner, cx, useToast } from '../components/ui';
import { EquipmentSelect } from '../components/EquipmentSelect';

type Kind = 'inspecao' | 'manutencao' | 'condicao' | 'gerencial' | 'preventiva';
const KINDS: { id: Kind; title: string; desc: string }[] = [
  { id: 'inspecao', title: 'Relatório de inspeção', desc: 'Condições, dados coletados, checklist, anomalias, fotos e recomendações' },
  { id: 'manutencao', title: 'Relatório de manutenção', desc: 'Intervenção, procedimentos, peças, tempos, custos, fotos antes/depois, assinatura' },
  { id: 'condicao', title: 'Condição operacional', desc: 'Indicadores monitorados, gráficos, limites, tendências e alertas' },
  { id: 'gerencial', title: 'Relatório gerencial', desc: 'Quantidade, custos por período, críticos, MTBF, MTTR, disponibilidade' },
  { id: 'preventiva', title: 'Planos preventivos', desc: 'Situação de todos os planos de manutenção' },
];

export default function Reports() {
  const [sp] = useSearchParams();
  const [kind, setKind] = useState<Kind>((sp.get('tipo') as Kind) || 'gerencial');
  const [f, setF] = useState({ equipmentId: '' as number | '', from: toInputDate(new Date(Date.now() - 180 * 86400000)), to: toInputDate(new Date()), sector: '', type: '', days: 30 });
  const [sel, setSel] = useState<number | null>(sp.get('id') ? Number(sp.get('id')) : null);
  const [pdf, setPdf] = useState<{ url: string; blob: Blob; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const meta = useApi<any>('/equipment/meta');
  const insp = useApi<any[]>(kind === 'inspecao' ? `/inspections${qs({ equipmentId: f.equipmentId, from: f.from, to: f.to })}` : null, [kind, f.equipmentId, f.from, f.to]);
  const wos = useApi<any[]>(kind === 'manutencao' ? `/work-orders${qs({ equipmentId: f.equipmentId, from: f.from, to: f.to, type: f.type, sector: f.sector })}` : null, [kind, f.equipmentId, f.from, f.to, f.type, f.sector]);
  const frame = useRef<HTMLIFrameElement>(null);
  const toast = useToast();
  const auto = useRef(!!sp.get('id'));

  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  useEffect(() => { if (auto.current && sel) { auto.current = false; generate(); } }, []); // eslint-disable-line

  const generate = async () => {
    setBusy(true);
    try {
      const m = await import('../lib/pdf');
      let doc, name;
      if (kind === 'inspecao') { if (!sel) throw new Error('Selecione uma inspeção'); doc = await m.inspectionReport(sel); name = `relatorio-inspecao-${sel}`; }
      else if (kind === 'manutencao') { if (!sel) throw new Error('Selecione uma ordem de serviço'); doc = await m.maintenanceReport(sel); name = `relatorio-manutencao-${sel}`; }
      else if (kind === 'condicao') { if (!f.equipmentId) throw new Error('Selecione o equipamento'); doc = await m.conditionReport(f.equipmentId, f.days); name = `relatorio-condicao-${f.equipmentId}`; }
      else if (kind === 'gerencial') { if (f.from > f.to) throw new Error('Período inválido'); doc = await m.managementReport(f); name = `relatorio-gerencial-${f.from}-a-${f.to}`; }
      else { doc = await m.preventiveReport(); name = 'relatorio-planos-preventivos'; }
      const blob = doc.output('blob');
      if (pdf) URL.revokeObjectURL(pdf.url);
      setPdf({ blob, url: URL.createObjectURL(blob), name: `${name}.pdf` });
    } catch (e: any) { toast('error', e.message || 'Falha ao gerar relatório'); } finally { setBusy(false); }
  };
  const download = () => { if (!pdf) return; const a = document.createElement('a'); a.href = pdf.url; a.download = pdf.name; a.click(); };
  const print = () => { try { frame.current?.contentWindow?.focus(); frame.current?.contentWindow?.print(); } catch { window.open(pdf!.url, '_blank'); } };
  const share = async () => {
    if (!pdf) return;
    const file = new File([pdf.blob], pdf.name, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: pdf.name }); } catch { /* cancelado */ } }
    else { download(); toast('info', 'Compartilhamento direto não suportado neste navegador: o PDF foi baixado para envio.'); }
  };
  const needsPick = kind === 'inspecao' || kind === 'manutencao';

  return <div>
    <PageHeader title="Relatórios técnicos" icon={<FileText />} subtitle="Pré-visualize, exporte em PDF, imprima ou compartilhe" />
    <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">{KINDS.map((k) => <button key={k.id} onClick={() => { setKind(k.id); setSel(null); }}
      className={cx('card p-3 text-left transition', kind === k.id ? 'ring-2 ring-brand-500' : 'hover:ring-1 hover:ring-slate-300')}><p className="text-sm font-semibold">{k.title}</p><p className="mt-0.5 text-xs text-slate-500">{k.desc}</p></button>)}</div>
    <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
      <Card title="Filtros">
        <div className="space-y-3">
          {kind !== 'preventiva' && <Field label="Equipamento">{(i) => <EquipmentSelect id={i} value={f.equipmentId} onChange={(v) => { setF({ ...f, equipmentId: v }); setSel(null); }} emptyLabel={kind === 'condicao' ? 'Selecione' : 'Todos'} includeInactive />}</Field>}
          {kind === 'condicao' ? <Field label="Janela de análise">{(i) => <Select id={i} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })}><option value={7}>7 dias</option><option value={30}>30 dias</option><option value={60}>60 dias</option><option value={90}>90 dias</option></Select>}</Field>
            : kind !== 'preventiva' && <div className="grid grid-cols-2 gap-2">
              <Field label="De">{(i) => <Input id={i} type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />}</Field>
              <Field label="Até">{(i) => <Input id={i} type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />}</Field></div>}
          {(kind === 'gerencial' || kind === 'manutencao') && <>
            <Field label="Setor">{(i) => <Select id={i} value={f.sector} onChange={(e) => setF({ ...f, sector: e.target.value })}><option value="">Todos</option>{meta.data?.sectors.map((s: string) => <option key={s}>{s}</option>)}</Select>}</Field>
            <Field label="Tipo de manutenção">{(i) => <Select id={i} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">Todos</option>{Object.entries(WO_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          </>}
          {needsPick && <div><p className="label">{kind === 'inspecao' ? 'Inspeção' : 'Ordem de serviço'}</p>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
              {(kind === 'inspecao' ? insp.data : wos.data) == null ? <Spinner /> : !(kind === 'inspecao' ? insp.data! : wos.data!).length ? <Empty title="Nada no período" /> :
                (kind === 'inspecao' ? insp.data! : wos.data!).map((r: any) => <button key={r.id} onClick={() => setSel(r.id)} className={cx('block w-full border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 dark:border-slate-700', sel === r.id ? 'bg-brand-50 dark:bg-brand-500/15' : 'hover:bg-slate-50 dark:hover:bg-graphite-700')}>
                  {kind === 'inspecao' ? <><b className="font-mono">{r.tag}</b> · {fmtDateTime(r.performed_at)} · {CONDITION[r.condition]?.label}<p className="truncate text-xs text-slate-500">{r.summary}</p></>
                    : <><b className="font-mono">{r.number}</b> · {r.tag} · {fmtDate(r.opened_at)}<p className="truncate text-xs text-slate-500">{r.description}</p></>}
                </button>)}
            </div></div>}
          <Button className="w-full" loading={busy} icon={<Eye className="h-4 w-4" />} onClick={generate}>Gerar pré-visualização</Button>
        </div>
      </Card>
      <Card title="Pré-visualização" actions={pdf && <>
        <Button size="sm" icon={<Download className="h-4 w-4" />} onClick={download}>Baixar PDF</Button>
        <Button size="sm" variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={print}>Imprimir</Button>
        <Button size="sm" variant="secondary" icon={<Share2 className="h-4 w-4" />} onClick={share}>Compartilhar</Button></>}>
        {busy ? <Spinner label="Gerando relatório (incorporando fotografias e gráficos)..." /> : pdf ? <iframe ref={frame} src={pdf.url} title="Pré-visualização do relatório" className="h-[75vh] w-full rounded border border-slate-200 bg-white dark:border-slate-700" />
          : <Empty icon={<FileText className="h-10 w-10" />} title="Selecione o tipo e os filtros e clique em “Gerar pré-visualização”"><Notice tone="gray">A identidade visual (nome, CNPJ, endereço, logotipo, cor e rodapé) é configurada em Configurações.</Notice></Empty>}
        {pdf && <p className="mt-2 text-xs text-slate-500">Em celulares, alguns navegadores não exibem PDF incorporado — use “Baixar PDF”.</p>}
      </Card>
    </div>
  </div>;
}
