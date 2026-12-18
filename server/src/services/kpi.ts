import { db } from '../db/index.js';

/**
 * Indicadores de manutenção.
 * - Falha = OS corretiva concluída marcada como falha (is_failure).
 * - MTTR = Σ horas de parada das falhas / nº de falhas.
 * - MTBF = (tempo calendário do período × nº equipamentos ativos − Σ paradas) / nº de falhas.
 * - Disponibilidade = MTBF / (MTBF + MTTR). Sem falhas no período → não há como estimar MTBF (null).
 */
export interface KpiFilter { from: Date; to: Date; equipmentId?: number; sector?: string; type?: string }

export async function computeKpis(f: KpiFilter) {
  const eqParams: unknown[] = [];
  let eqWhere = "e.status <> 'desativado'";
  if (f.equipmentId) { eqParams.push(f.equipmentId); eqWhere += ` AND e.id = $${eqParams.length}`; }
  if (f.sector) { eqParams.push(f.sector); eqWhere += ` AND e.sector = $${eqParams.length}`; }
  const eqs = await db.many<{ id: number; tag: string; name: string; sector: string }>(
    `SELECT e.id, e.tag, e.name, e.sector FROM equipment e WHERE ${eqWhere} ORDER BY e.tag`, eqParams);
  const ids = eqs.map((e) => e.id);
  const periodH = (f.to.getTime() - f.from.getTime()) / 3_600_000;

  const woParams: unknown[] = [f.from.toISOString(), f.to.toISOString(), ids];
  if (f.type) woParams.push(f.type);
  const wos = ids.length ? await db.many<any>(
    `SELECT w.*, e.tag, e.name AS equipment_name, e.sector FROM work_orders w JOIN equipment e ON e.id = w.equipment_id
     WHERE w.equipment_id = ANY($3::int[]) AND w.opened_at BETWEEN $1 AND $2 ${f.type ? ' AND w.type = $4' : ''}`, woParams) : [];

  const done = wos.filter((w) => w.status === 'concluida');
  const failures = done.filter((w) => w.is_failure);
  const downtime = failures.reduce((s, w) => s + Number(w.downtime_hours || 0), 0);
  const mttr = failures.length ? downtime / failures.length : null;
  const uptime = Math.max(0, periodH * ids.length - downtime);
  const mtbf = failures.length ? uptime / failures.length : null;
  const availability = mtbf != null && mttr != null ? (mtbf / (mtbf + mttr)) * 100 : (ids.length ? 100 : null);
  const cost = done.reduce((s, w) => s + Number(w.total_cost || 0), 0);

  const perEquipment = eqs.map((e) => {
    const fe = failures.filter((w) => w.equipment_id === e.id);
    const dt = fe.reduce((s, w) => s + Number(w.downtime_hours || 0), 0);
    const mt = fe.length ? dt / fe.length : null;
    const mb = fe.length ? (periodH - dt) / fe.length : null;
    return {
      id: e.id, tag: e.tag, name: e.name, sector: e.sector,
      failures: fe.length, downtime: dt, mttr: mt, mtbf: mb,
      availability: mb != null && mt != null ? (mb / (mb + mt)) * 100 : 100,
      cost: done.filter((w) => w.equipment_id === e.id).reduce((s, w) => s + Number(w.total_cost || 0), 0),
      orders: wos.filter((w) => w.equipment_id === e.id).length,
    };
  });

  const byType: Record<string, number> = { corretiva: 0, preventiva: 0, preditiva: 0, inspecao: 0 };
  for (const w of wos) byType[w.type] = (byType[w.type] || 0) + 1;

  // série mensal
  const months: { key: string; label: string; corretiva: number; preventiva: number; preditiva: number; inspecao: number; custo: number; falhas: number }[] = [];
  const cur = new Date(f.from.getFullYear(), f.from.getMonth(), 1);
  while (cur <= f.to) {
    months.push({ key: `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`, label: cur.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }), corretiva: 0, preventiva: 0, preditiva: 0, inspecao: 0, custo: 0, falhas: 0 });
    cur.setMonth(cur.getMonth() + 1);
  }
  const mk = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  for (const w of wos) {
    const m = months.find((x) => x.key === mk(new Date(w.opened_at)));
    if (m) { (m as any)[w.type]++; if (w.is_failure && w.status === 'concluida') m.falhas++; }
  }
  for (const w of done) { const m = months.find((x) => x.key === mk(new Date(w.completed_at || w.opened_at))); if (m) m.custo += Number(w.total_cost || 0); }

  return {
    period: { from: f.from.toISOString(), to: f.to.toISOString(), hours: periodH },
    equipmentCount: ids.length,
    orders: { total: wos.length, done: done.length, open: wos.filter((w) => !['concluida', 'cancelada'].includes(w.status)).length },
    failures: failures.length, downtime, mttr, mtbf, availability, cost,
    byType, months, perEquipment,
  };
}
