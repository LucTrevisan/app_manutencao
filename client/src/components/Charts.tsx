import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend, ReferenceArea } from 'recharts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { fmtNum } from '../lib/format';
import { cx } from './ui';

/** Paleta categórica validada (ordem fixa) + cores de status reservadas para limites. */
const LIGHT = { series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'], grid: '#e2e8f0', axis: '#64748b', text: '#334155', surface: '#ffffff', warn: '#b45309', alarm: '#dc2626' };
const DARK = { series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'], grid: '#334155', axis: '#94a3b8', text: '#cbd5e1', surface: '#1f262f', warn: '#f59e0b', alarm: '#f87171' };

export function useChartTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return dark ? DARK : LIGHT;
}

/** Cores fixas por tipo de manutenção (a cor segue a entidade, nunca a posição). */
export const TYPE_COLOR_INDEX: Record<string, number> = { corretiva: 0, preventiva: 1, preditiva: 2, inspecao: 3 };

export function ChartTooltip({ active, payload, label, labelFormatter, unit }: any) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-600 dark:bg-graphite-800">
    <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">{labelFormatter ? labelFormatter(label) : label}</p>
    {payload.filter((p: any) => p.value != null).map((p: any) => <p key={p.dataKey} className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
      <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}: <b className="tabular-nums text-slate-900 dark:text-white">{typeof p.value === 'number' ? fmtNum(p.value, 2) : p.value}{unit ? ` ${unit}` : ''}</b></p>)}
  </div>;
}

interface SeriesPoint { t: number; value: number; ma: number | null; trend: number | null }
interface Limits { warn_low: number | null; warn_high: number | null; alarm_low: number | null; alarm_high: number | null }

/** Série histórica com média móvel, tendência e faixas de limite. */
export function TimeSeriesChart({ points, limits, unit, height = 300, showMa = true, showTrend = true }: { points: SeriesPoint[]; limits?: Limits | null; unit: string; height?: number; showMa?: boolean; showTrend?: boolean }) {
  const th = useChartTheme();
  const domain = useMemo(() => {
    const vals = points.map((p) => p.value);
    const lims = limits ? [limits.warn_low, limits.warn_high, limits.alarm_low, limits.alarm_high].filter((x): x is number => x != null) : [];
    const all = [...vals, ...lims];
    if (!all.length) return [0, 1];
    const min = Math.min(...all), max = Math.max(...all), pad = (max - min || 1) * 0.08;
    return [Math.floor((min - pad) * 100) / 100, Math.ceil((max + pad) * 100) / 100];
  }, [points, limits]);
  const span = points.length ? points[points.length - 1].t - points[0].t : 0;
  const tickFmt = (t: number) => new Date(t).toLocaleString('pt-BR', span > 3 * 86400000 ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  const lbl = (text: string, color: string) => ({ value: text, position: 'insideTopRight' as const, fill: color, fontSize: 10 });
  return <div style={{ height }} role="img" aria-label={`Gráfico histórico em ${unit} com ${points.length} medições`}>
    <ResponsiveContainer>
      <LineChart data={points} margin={{ top: 10, right: 16, bottom: 0, left: -8 }}>
        <CartesianGrid stroke={th.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={tickFmt} stroke={th.axis} fontSize={11} tickLine={false} />
        <YAxis domain={domain} stroke={th.axis} fontSize={11} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => fmtNum(v, 1)} />
        {limits?.alarm_high != null && <ReferenceArea y1={limits.alarm_high} y2={domain[1]} fill={th.alarm} fillOpacity={0.07} />}
        {limits?.alarm_low != null && <ReferenceArea y1={domain[0]} y2={limits.alarm_low} fill={th.alarm} fillOpacity={0.07} />}
        {limits?.warn_high != null && <ReferenceLine y={limits.warn_high} stroke={th.warn} strokeDasharray="6 4" label={lbl(`Alerta ${fmtNum(limits.warn_high, 2)}`, th.warn)} />}
        {limits?.warn_low != null && <ReferenceLine y={limits.warn_low} stroke={th.warn} strokeDasharray="6 4" label={lbl(`Alerta ${fmtNum(limits.warn_low, 2)}`, th.warn)} />}
        {limits?.alarm_high != null && <ReferenceLine y={limits.alarm_high} stroke={th.alarm} label={lbl(`Alarme ${fmtNum(limits.alarm_high, 2)}`, th.alarm)} />}
        {limits?.alarm_low != null && <ReferenceLine y={limits.alarm_low} stroke={th.alarm} label={lbl(`Alarme ${fmtNum(limits.alarm_low, 2)}`, th.alarm)} />}
        <Tooltip content={<ChartTooltip unit={unit} labelFormatter={(t: number) => new Date(t).toLocaleString('pt-BR')} />} />
        <Legend wrapperStyle={{ fontSize: 12, color: th.text }} iconType="plainline" />
        <Line type="monotone" dataKey="value" name="Medição" stroke={th.series[0]} strokeWidth={1.5} dot={points.length < 40 ? { r: 3 } : false} isAnimationActive={false} />
        {showMa && <Line type="monotone" dataKey="ma" name="Média móvel (5)" stroke={th.series[1]} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />}
        {showTrend && <Line type="linear" dataKey="trend" name="Tendência (14 d)" stroke={th.series[6]} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />}
      </LineChart>
    </ResponsiveContainer>
  </div>;
}

/** Calendário mensal de manutenções programadas. */
export function MaintenanceCalendar({ events, month, onMonth, onEvent }: { events: any[]; month: Date; onMonth: (d: Date) => void; onEvent?: (e: any) => void }) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const byDay = new Map<string, any[]>();
  for (const e of events) { const k = key(new Date(e.date)); byDay.set(k, [...(byDay.get(k) ?? []), e]); }
  const today = key(new Date());
  const tone = (e: any) => e.kind === 'os' ? 'bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200'
    : e.state === 'vencida' ? 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200' : e.state === 'proxima' ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' : 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
  return <div>
    <div className="mb-2 flex items-center justify-between">
      <button className="rounded p-1 hover:bg-slate-100 dark:hover:bg-graphite-700" onClick={() => onMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft className="h-5 w-5" /></button>
      <p className="font-semibold capitalize">{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</p>
      <button className="rounded p-1 hover:bg-slate-100 dark:hover:bg-graphite-700" onClick={() => onMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight className="h-5 w-5" /></button>
    </div>
    <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 text-xs dark:border-slate-700 dark:bg-slate-700">
      {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <div key={d} className="bg-slate-50 py-1 text-center font-semibold text-slate-500 dark:bg-graphite-900">{d}</div>)}
      {days.map((d) => {
        const evs = byDay.get(key(d)) ?? [];
        return <div key={key(d)} className={cx('min-h-[68px] bg-white p-1 dark:bg-graphite-800', d.getMonth() !== month.getMonth() && 'opacity-40')}>
          <p className={cx('mb-0.5 text-right text-[11px]', key(d) === today && 'font-bold text-brand-600')}>{d.getDate()}</p>
          {evs.slice(0, 3).map((e, i) => <button key={i} onClick={() => onEvent?.(e)} title={`${e.tag} — ${e.title}${e.estimated ? ' (data estimada por horas de operação)' : ''}`}
            className={cx('mb-0.5 block w-full truncate rounded px-1 text-left text-[10px] leading-4', tone(e))}>{e.estimated && '≈ '}{e.tag}</button>)}
          {evs.length > 3 && <p className="text-[10px] text-slate-500">+{evs.length - 3}</p>}
        </div>;
      })}
    </div>
    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
      <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-green-200" />Plano em dia</span>
      <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-amber-200" />Próximo do vencimento</span>
      <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-red-200" />Atrasado</span>
      <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-brand-200" />OS com data prevista</span>
      <span>≈ data estimada (planos por horas)</span>
    </div>
  </div>;
}
