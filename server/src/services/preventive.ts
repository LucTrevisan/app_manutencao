import { db } from '../db/index.js';

const DAY = 86_400_000;
export function addInterval(from: Date, type: string, value: number): Date {
  const d = new Date(from);
  if (type === 'dias') d.setTime(d.getTime() + value * DAY);
  else if (type === 'semanas') d.setTime(d.getTime() + value * 7 * DAY);
  else if (type === 'meses') d.setMonth(d.getMonth() + value);
  return d;
}

/** Calcula próximo vencimento por calendário ou por horas de operação. */
export function computeNextDue(plan: { frequency_type: string; frequency_value: number; last_done_at: Date | string | null; last_done_hours: number | null; created_at?: Date | string }, currentHours: number) {
  if (plan.frequency_type === 'horas') {
    const base = plan.last_done_hours ?? currentHours;
    return { next_due_at: null as Date | null, next_due_hours: Number(base) + plan.frequency_value };
  }
  const base = plan.last_done_at ? new Date(plan.last_done_at) : new Date(plan.created_at ?? Date.now());
  return { next_due_at: addInterval(base, plan.frequency_type, plan.frequency_value), next_due_hours: null as number | null };
}

export type PlanState = 'em_dia' | 'proxima' | 'vencida';
/** Próxima = faltam ≤ 7 dias ou ≤ 10% do intervalo em horas. */
export function planState(p: { frequency_type: string; frequency_value: number; next_due_at: Date | string | null; next_due_hours: number | null }, hours: number): { state: PlanState; remaining: number | null; unit: 'dias' | 'h' } {
  if (p.frequency_type === 'horas') {
    if (p.next_due_hours == null) return { state: 'em_dia', remaining: null, unit: 'h' };
    const rem = Number(p.next_due_hours) - Number(hours);
    return { state: rem < 0 ? 'vencida' : rem <= Math.max(24, p.frequency_value * 0.1) ? 'proxima' : 'em_dia', remaining: Math.round(rem), unit: 'h' };
  }
  if (!p.next_due_at) return { state: 'em_dia', remaining: null, unit: 'dias' };
  const rem = (new Date(p.next_due_at).getTime() - Date.now()) / DAY;
  return { state: rem < 0 ? 'vencida' : rem <= 7 ? 'proxima' : 'em_dia', remaining: Math.floor(rem), unit: 'dias' };
}

/** Varre planos e equipamentos e mantém alertas preventivos/inspeção atualizados. */
export async function refreshPreventiveAlerts() {
  const plans = await db.many<any>(`SELECT p.*, e.operating_hours, e.name AS equipment_name, e.tag FROM maintenance_plans p
    JOIN equipment e ON e.id=p.equipment_id WHERE p.active AND e.status<>'desativado'`);
  const active = await db.many<{ id: number; dedupe_key: string; severity: string; message: string }>(
    "SELECT id, dedupe_key, severity, message FROM alerts WHERE (dedupe_key LIKE 'prev:%' OR dedupe_key LIKE 'insp:%') AND status<>'resolvido'");
  const want = new Map<string, { equipment_id: number; source: string; severity: string; rule: string; message: string }>();
  for (const p of plans) {
    const st = planState(p, p.operating_hours);
    const isComponent = /substitui|troca/i.test(p.title);
    if (st.state === 'vencida')
      want.set(`prev:${p.id}`, { equipment_id: p.equipment_id, source: 'preventiva', severity: 'alerta', rule: isComponent ? 'substituicao_componente' : 'preventiva_atrasada',
        message: `${isComponent ? 'Substituição de componente' : 'Manutenção preventiva'} atrasada: "${p.title}" (${p.tag}) — vencida há ${Math.abs(st.remaining ?? 0)} ${st.unit}` });
    else if (st.state === 'proxima')
      want.set(`prev:${p.id}`, { equipment_id: p.equipment_id, source: 'preventiva', severity: 'atencao', rule: isComponent ? 'substituicao_componente' : 'preventiva_proxima',
        message: `${isComponent ? 'Substituição de componente' : 'Preventiva'} próxima do vencimento: "${p.title}" (${p.tag}) — faltam ${st.remaining} ${st.unit}` });
  }
  // Inspeção pendente: equipamento ativo sem inspeção nos últimos 30 dias
  const noInsp = await db.many<{ id: number; tag: string; last: Date | null }>(`SELECT e.id, e.tag, MAX(i.performed_at) AS last FROM equipment e
    LEFT JOIN inspections i ON i.equipment_id=e.id WHERE e.status<>'desativado' GROUP BY e.id, e.tag
    HAVING MAX(i.performed_at) IS NULL OR MAX(i.performed_at) < now() - interval '30 days'`);
  for (const e of noInsp)
    want.set(`insp:${e.id}`, { equipment_id: e.id, source: 'inspecao', severity: 'atencao', rule: 'inspecao_pendente',
      message: `Inspeção pendente: ${e.tag} ${e.last ? 'sem inspeção desde ' + new Date(e.last).toLocaleDateString('pt-BR') : 'nunca inspecionado'}` });

  for (const [key, a] of want) {
    const ex = active.find((x) => x.dedupe_key === key);
    if (!ex) await db.many('INSERT INTO alerts (equipment_id, source, severity, rule, message, dedupe_key) VALUES ($1,$2,$3,$4,$5,$6)', [a.equipment_id, a.source, a.severity, a.rule, a.message, key]);
    else if (ex.severity !== a.severity || ex.message !== a.message) await db.many('UPDATE alerts SET severity=$1, message=$2, updated_at=now() WHERE id=$3', [a.severity, a.message, ex.id]);
  }
  for (const ex of active) if (!want.has(ex.dedupe_key))
    await db.many("UPDATE alerts SET status='resolvido', resolved_at=now(), updated_at=now() WHERE id=$1", [ex.id]);
}
