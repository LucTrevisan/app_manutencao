import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { Box, CalendarClock, ClipboardCheck, Pencil, Power, Printer, QrCode, Trash2, Wrench } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { CONDITION, EQ_STATUS, FREQ, fmtDate, fmtDateTime, fmtNum, PLAN_STATE, SEVERITY, VARIABLES, WO_STATUS, WO_TYPE, relTime } from '../lib/format';
import { Badge, Button, Card, DefList, Empty, ErrorBox, PageHeader, Select, Spinner, StatusBadge, Table, Tabs, useConfirm, useToast } from '../components/ui';
import { EquipmentMonitor } from '../components/EquipmentMonitor';
import { PhotoGallery, PhotoUploader } from '../components/Photos';
import { DocumentsPanel } from '../components/DocumentsPanel';
import { WorkOrderForm } from '../components/WorkOrderForm';

type Tab = 'geral' | 'monitoramento' | 'historico' | 'fotos' | 'documentos' | 'planos' | 'os';

export function equipmentUrl(id: number) { return `${location.origin}/equipamentos/${id}`; }

export function QrLabel({ eq, size = 180 }: { eq: any; size?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(equipmentUrl(eq.id), { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then(setSrc); }, [eq.id, size]);
  const print = () => {
    const w = window.open('', '_blank', 'width=420,height=520');
    if (!w) return;
    w.document.write(`<html><head><title>Etiqueta ${eq.tag}</title><style>body{font-family:Arial;text-align:center;padding:16px}div{border:2px solid #1e3a5f;border-radius:10px;padding:12px;display:inline-block}h1{margin:4px 0;font-size:26px}p{margin:2px 0;font-size:12px}</style></head>
      <body><div><img src="${src}" width="220"/><h1>${eq.tag}</h1><p>${eq.name.replace(/</g, '&lt;')}</p><p>Patrimônio: ${eq.asset_code}</p></div><script>setTimeout(()=>print(),300)</script></body></html>`);
    w.document.close();
  };
  return <div className="flex flex-col items-center gap-2 text-center">
    {src ? <img src={src} alt={`QR Code do equipamento ${eq.tag}`} width={size} height={size} className="rounded-lg border border-slate-200 bg-white p-1" /> : <div style={{ width: size, height: size }} />}
    <p className="font-mono text-lg font-bold">{eq.tag}</p>
    <p className="max-w-[220px] break-all text-[10px] text-slate-500">{equipmentUrl(eq.id)}</p>
    <Button size="sm" variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={print}>Imprimir etiqueta</Button>
  </div>;
}

export default function EquipmentDetail() {
  const { id } = useParams();
  const eqId = Number(id);
  const { data: eq, error, reload } = useApi<any>(`/equipment/${id}`, [id]);
  const [tab, setTab] = useState<Tab>('geral');
  const [woOpen, setWoOpen] = useState(false);
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const photos = useApi<any[]>(tab === 'fotos' ? `/photos?equipmentId=${id}` : null, [id, tab]);
  const history = useApi<any[]>(tab === 'historico' ? `/equipment/${id}/history` : null, [id, tab]);
  const orders = useApi<any[]>(tab === 'os' ? `/work-orders${qs({ equipmentId: id })}` : null, [id, tab]);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!eq) return <Spinner />;

  const setStatus = async (status: string) => {
    if (status === 'desativado' && !(await confirm({ title: 'Desativar equipamento', message: 'O equipamento deixará de receber medições, OS e alertas. Todo o histórico técnico será preservado e ele poderá ser reativado.', confirmLabel: 'Desativar', danger: true }))) return;
    try { await api.patch(`/equipment/${id}/status`, { status }); toast('success', 'Status atualizado.'); reload(); } catch (e: any) { toast('error', e.message); }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Excluir equipamento', message: 'A exclusão definitiva só é permitida para equipamentos sem histórico técnico. Deseja continuar?', confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.del(`/equipment/${id}`); toast('success', 'Equipamento excluído.'); nav('/equipamentos'); } catch (e: any) { toast('error', e.message); }
  };
  const condition = eq.alerts.length ? ['atencao', 'alerta', 'critico'][Math.max(...eq.alerts.map((a: any) => ['atencao', 'alerta', 'critico'].indexOf(a.severity)))] : 'normal';
  const inactive = eq.status === 'desativado';

  return <div>
    <PageHeader title={`${eq.tag} — ${eq.name}`} icon={<Box />}
      subtitle={<span className="flex flex-wrap items-center gap-2">{eq.category} · {eq.sector ?? 'sem setor'} · {eq.location ?? ''} <StatusBadge map={EQ_STATUS} value={eq.status} />{!inactive && <StatusBadge map={CONDITION} value={condition} />}{eq.is_demo && <Badge tone="yellow">fictício</Badge>}</span>}
      actions={<>
        {!inactive && can('inspection:create') && <Button variant="secondary" icon={<ClipboardCheck className="h-4 w-4" />} onClick={() => nav(`/inspecoes/nova?equipamento=${id}`)}>Inspecionar</Button>}
        {!inactive && can('os:create') && <Button icon={<Wrench className="h-4 w-4" />} onClick={() => setWoOpen(true)}>Abrir OS</Button>}
        <Button variant="secondary" icon={<QrCode className="h-4 w-4" />} onClick={() => nav(`/ra?equipamento=${id}`)}>3D / RA</Button>
        {can('equipment:edit') && <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => nav(`/equipamentos/${id}/editar`)}>Editar</Button>}
      </>} />

    <Tabs value={tab} onChange={setTab} tabs={[
      { id: 'geral', label: 'Visão geral' }, { id: 'monitoramento', label: 'Monitoramento' }, { id: 'historico', label: 'Histórico' },
      { id: 'fotos', label: 'Fotografias', count: eq.counts.photos }, { id: 'documentos', label: 'Documentos', count: eq.counts.documents },
      { id: 'planos', label: 'Planos preventivos', count: eq.plans.length }, { id: 'os', label: 'Ordens de serviço', count: eq.counts.orders },
    ]} />

    {tab === 'geral' && <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card title="Identificação"><DefList cols={3} items={[
          ['Código patrimonial', eq.asset_code], ['TAG industrial', <span className="font-mono">{eq.tag}</span>], ['Categoria', eq.category], ['Fabricante', eq.manufacturer], ['Modelo', eq.model],
          ['Número de série', eq.serial_number], ['Ano de fabricação', eq.manufacture_year], ['Setor', eq.sector], ['Localização', eq.location], ['Responsável técnico', eq.technician_name],
        ]} /></Card>
        <Card title="Informações técnicas"><DefList cols={3} items={[
          ['Potência', eq.power_kw != null ? `${fmtNum(eq.power_kw)} kW` : null], ['Tensão', eq.voltage_v != null ? `${fmtNum(eq.voltage_v)} V` : null], ['Corrente nominal', eq.current_a != null ? `${fmtNum(eq.current_a)} A` : null],
          ['Rotação nominal', eq.rpm != null ? `${fmtNum(eq.rpm, 0)} RPM` : null], ['Temp. normal de operação', eq.temp_normal_c != null ? `${fmtNum(eq.temp_normal_c)} °C` : null], ['Pressão de trabalho', eq.pressure_bar != null ? `${fmtNum(eq.pressure_bar)} bar` : null],
          ['Vibração de referência', eq.vibration_ref_mms != null ? `${fmtNum(eq.vibration_ref_mms)} mm/s` : null], ['Horas de operação', `${fmtNum(eq.operating_hours, 0)} h`], ['Data de instalação', fmtDate(eq.installed_at)],
          ['Vida útil estimada', eq.useful_life_years ? `${eq.useful_life_years} anos` : null],
          ['Vida útil consumida', eq.installed_at && eq.useful_life_years ? `${fmtNum(((Date.now() - new Date(eq.installed_at).getTime()) / (365.25 * 86400000) / eq.useful_life_years) * 100, 0)}%` : null],
        ]} />{eq.notes && <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{eq.notes}</p>}</Card>
        <Card title="Últimas leituras">
          {eq.latest.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{eq.latest.map((m: any) => <div key={m.variable} className="rounded-lg bg-slate-50 p-2 dark:bg-graphite-900">
            <p className="text-xs text-slate-500">{VARIABLES[m.variable]?.label}</p><p className="text-lg font-semibold tabular-nums">{fmtNum(m.value, 2)} <span className="text-xs font-normal">{m.unit}</span></p><p className="text-[10px] text-slate-500">{relTime(m.measured_at)} · {m.source}</p></div>)}</div>
            : <Empty title="Sem medições registradas" />}
        </Card>
      </div>
      <div className="space-y-4">
        <Card title="Identificação por QR Code"><QrLabel eq={eq} /></Card>
        <Card title="Alertas ativos" actions={<Link to={`/alertas?equipmentId=${id}`} className="text-xs text-brand-600 hover:underline">Gerenciar</Link>}>
          {eq.alerts.length ? <ul className="space-y-2">{eq.alerts.map((a: any) => <li key={a.id} className="text-sm"><StatusBadge map={SEVERITY} value={a.severity} /> <span className="text-xs text-slate-500">{a.source}</span><p className="mt-0.5">{a.message}</p></li>)}</ul>
            : <p className="text-sm text-green-700 dark:text-green-400">Nenhum alerta ativo.</p>}
        </Card>
        {(can('equipment:edit') || can('equipment:delete')) && <Card title="Gestão do ativo">
          <div className="space-y-2">
            {can('equipment:edit') && <Select aria-label="Alterar status" value={eq.status} onChange={(e) => setStatus(e.target.value)}>
              {Object.entries(EQ_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}
            {can('equipment:edit') && (inactive ? <Button variant="success" className="w-full" icon={<Power className="h-4 w-4" />} onClick={() => setStatus('operacao')}>Reativar</Button>
              : <Button variant="secondary" className="w-full" icon={<Power className="h-4 w-4" />} onClick={() => setStatus('desativado')}>Desativar (preserva histórico)</Button>)}
            {can('equipment:delete') && <Button variant="ghost" className="w-full text-red-600" icon={<Trash2 className="h-4 w-4" />} onClick={remove}>Excluir definitivamente</Button>}
            <p className="text-xs text-slate-500">Exclusão só é permitida sem histórico (OS, inspeções, medições, fotos).</p>
          </div>
        </Card>}
      </div>
    </div>}

    {tab === 'monitoramento' && <EquipmentMonitor equipmentId={eqId} tag={eq.tag} />}

    {tab === 'historico' && <Card title="Histórico de intervenções e eventos">
      {history.error ? <ErrorBox message={history.error} /> : !history.data ? <Spinner /> : !history.data.length ? <Empty title="Sem eventos" /> :
        <ol className="relative ml-3 border-l-2 border-slate-200 dark:border-slate-700">{history.data.map((h, i) => {
          const color = { os: 'bg-brand-500', os_concluida: 'bg-green-500', inspecao: 'bg-violet-500', alerta: 'bg-amber-500', documento: 'bg-slate-400', auditoria: 'bg-slate-300' }[h.kind as string] ?? 'bg-slate-400';
          const link = h.kind.startsWith('os') ? `/os/${h.id}` : h.kind === 'inspecao' ? `/inspecoes?id=${h.id}` : null;
          const label = { os: 'OS aberta', os_concluida: 'OS concluída', inspecao: 'Inspeção', alerta: 'Alerta', documento: 'Documento', auditoria: 'Alteração cadastral' }[h.kind as string];
          return <li key={i} className="mb-4 ml-5"><span className={`absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full ring-4 ring-white dark:ring-graphite-800 ${color}`} />
            <p className="text-xs text-slate-500">{fmtDateTime(h.at)} · {label}{h.user_name && ` · ${h.user_name}`}</p>
            <p className="font-medium">{link ? <Link to={link} className="hover:underline">{h.title}</Link> : h.title} {h.status && <Badge tone="gray">{WO_STATUS[h.status]?.label ?? CONDITION[h.status]?.label ?? SEVERITY[h.status]?.label ?? h.status}</Badge>}</p>
            {h.detail && <p className="line-clamp-3 text-sm text-slate-600 dark:text-slate-400">{h.kind === 'auditoria' ? formatAudit(h.detail) : h.detail}</p>}
          </li>;
        })}</ol>}
    </Card>}

    {tab === 'fotos' && <Card title="Galeria de evidências fotográficas" actions={!inactive && <PhotoUploader compact equipmentId={eqId} equipmentTag={eq.tag} onUploaded={() => { photos.reload(); reload(); }} />}>
      {!photos.data ? <Spinner /> : <PhotoGallery photos={photos.data} onChange={() => { photos.reload(); reload(); }} />}
    </Card>}

    {tab === 'documentos' && <Card title="Repositório técnico do equipamento"><DocumentsPanel equipmentId={eqId} /></Card>}

    {tab === 'planos' && <Card title="Planos de manutenção preventiva" actions={<Link to={`/preventiva?equipamento=${id}`}><Button size="sm" icon={<CalendarClock className="h-4 w-4" />}>Gerenciar planos</Button></Link>}>
      {!eq.plans.length ? <Empty title="Nenhum plano cadastrado" /> : <Table><thead><tr><th className="th">Plano</th><th className="th">Frequência</th><th className="th">Última execução</th><th className="th">Próximo vencimento</th><th className="th">Situação</th></tr></thead>
        <tbody>{eq.plans.map((p: any) => <tr key={p.id}><td className="td font-medium">{p.title}</td><td className="td">{p.frequency_value} {FREQ[p.frequency_type]}</td>
          <td className="td">{p.frequency_type === 'horas' ? (p.last_done_hours != null ? `${fmtNum(p.last_done_hours, 0)} h` : '—') : fmtDate(p.last_done_at)}</td>
          <td className="td">{p.frequency_type === 'horas' ? `${fmtNum(p.next_due_hours, 0)} h` : fmtDate(p.next_due_at)} {p.remaining != null && <span className="text-xs text-slate-500">({p.remaining >= 0 ? `faltam ${p.remaining}` : `há ${-p.remaining}`} {p.unit})</span>}</td>
          <td className="td"><StatusBadge map={PLAN_STATE} value={p.state} /></td></tr>)}</tbody></Table>}
    </Card>}

    {tab === 'os' && <Card title="Ordens de serviço" actions={!inactive && can('os:create') && <Button size="sm" icon={<Wrench className="h-4 w-4" />} onClick={() => setWoOpen(true)}>Abrir OS</Button>}>
      {!orders.data ? <Spinner /> : !orders.data.length ? <Empty title="Nenhuma OS" /> : <Table><thead><tr><th className="th">Número</th><th className="th">Tipo</th><th className="th">Descrição</th><th className="th">Abertura</th><th className="th">Status</th><th className="th text-right">Custo</th></tr></thead>
        <tbody>{orders.data.map((w) => <tr key={w.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-graphite-700/40" onClick={() => nav(`/os/${w.id}`)}><td className="td font-mono font-medium">{w.number}</td><td className="td">{WO_TYPE[w.type]}</td>
          <td className="td max-w-xs truncate">{w.description}</td><td className="td">{fmtDate(w.opened_at)}</td><td className="td"><StatusBadge map={WO_STATUS} value={w.status} /></td><td className="td text-right tabular-nums">{w.total_cost ? Number(w.total_cost).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—'}</td></tr>)}</tbody></Table>}
    </Card>}

    <WorkOrderForm open={woOpen} onClose={() => setWoOpen(false)} equipmentId={eqId} onSaved={reload} />
  </div>;
}

function formatAudit(detail: string) {
  try {
    const d = JSON.parse(detail);
    if (d && typeof d === 'object') return Object.entries(d).slice(0, 6).map(([k, v]: any) => v && typeof v === 'object' && 'de' in v ? `${k}: ${v.de ?? '—'} → ${v.para ?? '—'}` : `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ');
  } catch { /* texto simples */ }
  return detail;
}
