import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, Boxes, CalendarClock, CheckCircle2, CircleDollarSign, Clock, Gauge, LayoutDashboard, Timer, Wrench } from 'lucide-react';
import { useApi, useServerEvents } from '../lib/hooks';
import { fmtMoney, fmtNum, relTime, SEVERITY, WO_STATUS, WO_TYPE } from '../lib/format';
import { Badge, Card, Empty, ErrorBox, PageHeader, Select, Spinner, StatCard, StatusBadge } from '../components/ui';
import { ChartTooltip, MaintenanceCalendar, TYPE_COLOR_INDEX, useChartTheme } from '../components/Charts';

const LEVEL = ['', 'atencao', 'alerta', 'critico'];

export default function Dashboard() {
  const [days, setDays] = useState(180);
  const { data, error, loading, reload } = useApi<any>(`/dashboard?days=${days}`, [days]);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 7);
  const from = new Date(month.getFullYear(), month.getMonth(), -6);
  const cal = useApi<any[]>(`/plans/calendar?from=${from.toISOString()}&to=${to.toISOString()}`, [month]);
  const th = useChartTheme();
  const nav = useNavigate();
  useServerEvents({ analysis: () => reload(), workorders: () => reload() });

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return <Spinner />;
  const k = data.kpis;
  const types = Object.keys(TYPE_COLOR_INDEX);
  const failuresByEq = [...k.perEquipment].filter((e: any) => e.orders > 0).sort((a: any, b: any) => b.failures - a.failures);
  const avail = [...k.perEquipment].sort((a: any, b: any) => a.availability - b.availability);

  return <div className={loading ? 'opacity-70 transition' : ''}>
    <PageHeader title="Painel de controle" icon={<LayoutDashboard />} subtitle="Indicadores calculados a partir dos registros do sistema"
      actions={<Select aria-label="Período" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-auto">
        <option value={30}>Últimos 30 dias</option><option value={90}>Últimos 90 dias</option><option value={180}>Últimos 180 dias</option><option value={365}>Últimos 12 meses</option>
      </Select>} />

    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
      <StatCard label="Equipamentos" value={data.equipment.total} icon={<Boxes className="h-5 w-5" />} onClick={() => nav('/equipamentos')} hint={data.equipment.desativado ? `${data.equipment.desativado} desativado(s)` : 'cadastrados ativos'} />
      <StatCard label="Em operação" value={data.equipment.operacao} tone="green" icon={<Activity className="h-5 w-5" />} onClick={() => nav('/equipamentos?status=operacao')} />
      <StatCard label="Em manutenção" value={data.equipment.manutencao} tone="yellow" icon={<Wrench className="h-5 w-5" />} onClick={() => nav('/equipamentos?status=manutencao')} hint={data.equipment.parado ? `${data.equipment.parado} parado(s)` : undefined} />
      <StatCard label="Com alertas" value={data.equipment.com_alerta} tone={data.alerts.critico ? 'red' : 'orange'} icon={<AlertTriangle className="h-5 w-5" />} onClick={() => nav('/alertas')} hint={`${data.alerts.critico} crítico · ${data.alerts.alerta} alerta · ${data.alerts.atencao} atenção`} />
      <StatCard label="OS abertas" value={data.workOrders.abertas} tone="blue" icon={<Wrench className="h-5 w-5" />} onClick={() => nav('/os')} hint={`${data.workOrders.aguardando_aprovacao} aguard. aprovação · ${data.workOrders.atrasadas} atrasada(s)`} />
      <StatCard label="OS concluídas" value={data.workOrders.concluidas} tone="green" icon={<CheckCircle2 className="h-5 w-5" />} hint={`no período (${days} d)`} />
      <StatCard label="Preventivas pendentes" value={data.preventive.vencidas + data.preventive.proximas} tone={data.preventive.vencidas ? 'red' : 'yellow'} icon={<CalendarClock className="h-5 w-5" />} onClick={() => nav('/preventiva')} hint={`${data.preventive.vencidas} atrasada(s) · ${data.preventive.proximas} próxima(s)`} />
      <StatCard label="Disponibilidade" value={k.availability != null ? `${fmtNum(k.availability, 2)}%` : '—'} tone={k.availability == null ? 'gray' : k.availability >= 98 ? 'green' : k.availability >= 95 ? 'yellow' : 'red'} icon={<Gauge className="h-5 w-5" />} hint="MTBF / (MTBF + MTTR)" />
      <StatCard label="MTBF" value={k.mtbf != null ? `${fmtNum(k.mtbf, 0)} h` : '—'} icon={<Timer className="h-5 w-5" />} hint={k.mtbf != null ? `${k.failures} falha(s) no período` : data.availabilityNote} />
      <StatCard label="MTTR" value={k.mttr != null ? `${fmtNum(k.mttr, 1)} h` : '—'} icon={<Clock className="h-5 w-5" />} hint={`${fmtNum(k.downtime, 1)} h de parada total`} />
      <StatCard label="Custos de manutenção" value={fmtMoney(k.cost)} tone="purple" icon={<CircleDollarSign className="h-5 w-5" />} hint="OS concluídas no período" />
      <StatCard label="Ordens no período" value={k.orders.total} tone="gray" icon={<Wrench className="h-5 w-5" />} hint={`${k.orders.done} concluída(s)`} />
    </div>

    <div className="mt-4 grid gap-4 xl:grid-cols-3">
      <Card title="Ocorrências por período" subtitle="Ordens de serviço abertas por mês e tipo" className="xl:col-span-2">
        <div className="h-72"><ResponsiveContainer>
          <BarChart data={k.months} margin={{ left: -20, right: 8 }} barCategoryGap="25%">
            <CartesianGrid vertical={false} stroke={th.grid} strokeDasharray="3 3" />
            <XAxis dataKey="label" stroke={th.axis} fontSize={11} tickLine={false} />
            <YAxis allowDecimals={false} stroke={th.axis} fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: th.grid, opacity: 0.4 }} />
            <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
            {types.map((t, i) => <Bar key={t} dataKey={t} name={WO_TYPE[t]} stackId="a" fill={th.series[TYPE_COLOR_INDEX[t]]} stroke={th.surface} strokeWidth={1}
              radius={i === types.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer></div>
      </Card>
      <Card title="Distribuição dos tipos de manutenção" subtitle={`${k.orders.total} ordens no período`}>
        <ul className="space-y-3">
          {types.map((t) => {
            const n = k.byType[t] || 0, pct = k.orders.total ? (n / k.orders.total) * 100 : 0;
            return <li key={t}>
              <div className="mb-1 flex justify-between text-sm"><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full" style={{ background: th.series[TYPE_COLOR_INDEX[t]] }} />{WO_TYPE[t]}</span><span className="tabular-nums text-slate-500">{n} · {fmtNum(pct, 0)}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-graphite-900"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: th.series[TYPE_COLOR_INDEX[t]] }} /></div>
            </li>;
          })}
        </ul>
        <p className="mt-4 text-xs text-slate-500">Relação preventiva+preditiva / corretiva: <b>{k.byType.corretiva ? fmtNum(((k.byType.preventiva || 0) + (k.byType.preditiva || 0)) / k.byType.corretiva, 2) : '—'}</b></p>
      </Card>
    </div>

    <div className="mt-4 grid gap-4 xl:grid-cols-3">
      <Card title="Histórico de falhas por equipamento" subtitle="Falhas (OS corretivas concluídas) no período">
        {failuresByEq.length ? <div style={{ height: Math.max(180, failuresByEq.length * 34) }}><ResponsiveContainer>
          <BarChart data={failuresByEq} layout="vertical" margin={{ left: 4, right: 24 }}>
            <XAxis type="number" allowDecimals={false} stroke={th.axis} fontSize={11} hide />
            <YAxis type="category" dataKey="tag" stroke={th.axis} fontSize={11} width={70} tickLine={false} axisLine={false} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: th.grid, opacity: 0.4 }} />
            <Bar dataKey="failures" name="Falhas" fill={th.series[0]} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} label={{ position: 'right', fontSize: 11, fill: th.text }} />
          </BarChart></ResponsiveContainer></div> : <Empty title="Sem ordens no período" />}
      </Card>
      <Card title="Disponibilidade por equipamento" subtitle="Calculada a partir de MTBF e MTTR">
        <ul className="space-y-2.5">
          {avail.map((e: any) => {
            const tone = e.availability >= 99 ? 'bg-green-500' : e.availability >= 97 ? 'bg-amber-500' : 'bg-red-500';
            return <li key={e.id}><Link to={`/equipamentos/${e.id}`} className="block hover:opacity-80">
              <div className="mb-0.5 flex justify-between text-xs"><span className="font-medium">{e.tag}</span><span className="tabular-nums">{fmtNum(e.availability, 2)}% {e.failures ? `· MTTR ${fmtNum(e.mttr, 1)} h` : '· sem falhas'}</span></div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-graphite-900"><div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, e.availability - 90) * 10}%` }} /></div>
            </Link></li>;
          })}
        </ul>
        <p className="mt-3 text-[11px] text-slate-500">Escala da barra: 90% a 100%.</p>
      </Card>
      <Card title="Equipamentos que necessitam de intervenção" actions={<Link to="/alertas" className="text-xs text-brand-600 hover:underline">Ver alertas</Link>}>
        {data.attention.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-700">
          {data.attention.map((a: any) => <li key={a.id} className="py-2"><Link to={`/equipamentos/${a.id}`} className="block">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">{a.tag} <span className="font-normal text-slate-500">· {a.name}</span></span><StatusBadge map={SEVERITY} value={LEVEL[a.level]} /></div>
            <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{a.top_message}{a.alerts > 1 && ` (+${a.alerts - 1})`}</p>
          </Link></li>)}
        </ul> : <Empty icon={<CheckCircle2 className="h-8 w-8 text-green-500" />} title="Nenhum equipamento com alertas ativos" />}
      </Card>
    </div>

    <div className="mt-4 grid gap-4 xl:grid-cols-3">
      <Card title="Calendário de manutenções programadas" className="xl:col-span-2">
        {cal.data ? <MaintenanceCalendar events={cal.data} month={month} onMonth={setMonth} onEvent={(e) => nav(e.kind === 'os' ? `/os/${e.orderId}` : '/preventiva')} /> : <Spinner />}
      </Card>
      <Card title="Ordens de serviço recentes" actions={<Link to="/os" className="text-xs text-brand-600 hover:underline">Todas</Link>}>
        <ul className="divide-y divide-slate-100 dark:divide-slate-700">
          {data.recentWorkOrders.map((w: any) => <li key={w.id} className="py-2"><Link to={`/os/${w.id}`} className="flex items-center justify-between gap-2">
            <div><p className="text-sm font-medium">{w.number} <span className="font-normal text-slate-500">· {w.tag}</span></p><p className="text-xs text-slate-500">{WO_TYPE[w.type]} · {relTime(w.opened_at)}</p></div>
            <StatusBadge map={WO_STATUS} value={w.status} /></Link></li>)}
        </ul>
        <div className="mt-3"><Badge tone="gray">Atualização em tempo real via eventos do servidor</Badge></div>
      </Card>
    </div>
  </div>;
}
