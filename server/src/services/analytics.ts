/**
 * Motor de análise de condição (manutenção preditiva) — versão baseada em regras.
 *
 * Arquitetura: cada `Analyzer` recebe a série temporal de uma variável + limites
 * e devolve `Finding`s. Para incorporar Machine Learning no futuro, basta
 * implementar um novo Analyzer (ex.: chamando um serviço de inferência) e
 * registrá-lo em ANALYZERS — a agregação de condição e alertas não muda.
 *
 * Princípio: nenhuma conclusão é apresentada sem dados suficientes. Quando a
 * série é curta demais, o resultado é marcado como "inconclusivo".
 */
import { db } from '../db/index.js';
import { variableInfo } from './variables.js';

export type Condition = 'normal' | 'atencao' | 'alerta' | 'critico';
export type Severity = Exclude<Condition, 'normal'>;
export const COND_RANK: Record<Condition | 'inconclusivo', number> = { inconclusivo: -1, normal: 0, atencao: 1, alerta: 2, critico: 3 };

export interface Point { t: number; v: number }
export interface Limits { warn_low: number | null; warn_high: number | null; alarm_low: number | null; alarm_high: number | null }
export interface Finding { rule: string; severity: Severity; message: string; evidence?: Record<string, unknown> }
export interface SeriesStats {
  count: number; last: number | null; lastAt: string | null; mean: number | null; std: number | null;
  min: number | null; max: number | null; movingAvg: number | null;
  slopePerDay: number | null; r2: number | null; baselineMean: number | null; recentMean: number | null; zRecent: number | null;
}
export interface Analyzer { id: string; description: string; minPoints: number; analyze(s: Point[], st: SeriesStats, lim: Limits | null, variable: string): Finding[] }

export const MIN_POINTS = 8;          // mínimo para tendência / desvio
export const MA_WINDOW = 5;           // janela da média móvel
const DAY = 86_400_000;

// ---------- estatística ----------
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a: number[]) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

export function linreg(pts: Point[]) {
  const n = pts.length;
  if (n < 2) return { slope: 0, intercept: pts[0]?.v ?? 0, r2: 0 };
  const t0 = pts[0].t;
  const xs = pts.map((p) => (p.t - t0) / DAY), ys = pts.map((p) => p.v);
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  if (sxx === 0) return { slope: 0, intercept: my, r2: 0 };
  const slope = sxy / sxx;
  const r2 = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept: my - slope * mx, r2, t0 };
}

export function movingAverage(pts: Point[], w = MA_WINDOW): (number | null)[] {
  return pts.map((_, i) => (i < w - 1 ? null : mean(pts.slice(i - w + 1, i + 1).map((p) => p.v))));
}

export const TREND_DAYS = 14;
/** Janela da tendência: últimos 14 dias (ou as últimas 30 leituras, se houver poucas no período). */
export function trendWindow(pts: Point[]): Point[] {
  if (!pts.length) return pts;
  const cut = pts[pts.length - 1].t - TREND_DAYS * DAY;
  const w = pts.filter((p) => p.t >= cut);
  return w.length >= MIN_POINTS ? w : pts.slice(-30);
}

export function computeStats(pts: Point[]): SeriesStats {
  const vals = pts.map((p) => p.v);
  const n = vals.length;
  if (!n) return { count: 0, last: null, lastAt: null, mean: null, std: null, min: null, max: null, movingAvg: null, slopePerDay: null, r2: null, baselineMean: null, recentMean: null, zRecent: null };
  const ma = movingAverage(pts);
  const recent = trendWindow(pts);
  const lr = n >= MIN_POINTS ? linreg(recent) : null;
  // baseline = primeiros 60% do histórico; recente = últimos MA_WINDOW pontos
  let baselineMean: number | null = null, recentMean: number | null = null, z: number | null = null;
  if (n >= MIN_POINTS) {
    const base = vals.slice(0, Math.max(3, Math.floor(n * 0.6)));
    const rec = vals.slice(-MA_WINDOW);
    baselineMean = mean(base); recentMean = mean(rec);
    const sd = std(base);
    z = sd > 1e-9 ? (recentMean - baselineMean) / sd : null;
  }
  return {
    count: n, last: vals[n - 1], lastAt: new Date(pts[n - 1].t).toISOString(),
    mean: mean(vals), std: std(vals), min: Math.min(...vals), max: Math.max(...vals),
    movingAvg: ma[n - 1], slopePerDay: lr ? lr.slope : null, r2: lr ? lr.r2 : null,
    baselineMean, recentMean, zRecent: z,
  };
}

const fmt = (v: number, d = 2) => Number(v.toFixed(d)).toLocaleString('pt-BR');

// ---------- analisadores (regras) ----------
const thresholdAnalyzer: Analyzer = {
  id: 'limite', description: 'Último valor comparado aos limites de alerta e alarme configurados', minPoints: 1,
  analyze(_s, st, lim, variable) {
    if (!lim || st.last == null) return [];
    const u = variableInfo(variable).unit, v = st.last, out: Finding[] = [];
    const label = variableInfo(variable).label;
    if (lim.alarm_high != null && v >= lim.alarm_high) out.push({ rule: 'limite_alarme', severity: 'critico', message: `${label} em ${fmt(v)} ${u} — acima do limite de alarme (${fmt(lim.alarm_high)} ${u})`, evidence: { valor: v, limite: lim.alarm_high } });
    else if (lim.alarm_low != null && v <= lim.alarm_low) out.push({ rule: 'limite_alarme', severity: 'critico', message: `${label} em ${fmt(v)} ${u} — abaixo do limite de alarme (${fmt(lim.alarm_low)} ${u})`, evidence: { valor: v, limite: lim.alarm_low } });
    else if (lim.warn_high != null && v >= lim.warn_high) out.push({ rule: 'limite_alerta', severity: 'alerta', message: `${label} em ${fmt(v)} ${u} — acima do limite de alerta (${fmt(lim.warn_high)} ${u})`, evidence: { valor: v, limite: lim.warn_high } });
    else if (lim.warn_low != null && v <= lim.warn_low) out.push({ rule: 'limite_alerta', severity: 'alerta', message: `${label} em ${fmt(v)} ${u} — abaixo do limite de alerta (${fmt(lim.warn_low)} ${u})`, evidence: { valor: v, limite: lim.warn_low } });
    return out;
  },
};

const movingAvgAnalyzer: Analyzer = {
  id: 'media_movel', description: `Média móvel de ${MA_WINDOW} leituras fora da faixa de alerta (filtra picos isolados)`, minPoints: MA_WINDOW,
  analyze(_s, st, lim, variable) {
    if (!lim || st.movingAvg == null) return [];
    const { unit: u, label } = variableInfo(variable), m = st.movingAvg;
    if ((lim.warn_high != null && m >= lim.warn_high) || (lim.warn_low != null && m <= lim.warn_low))
      return [{ rule: 'media_movel', severity: 'alerta', message: `Média móvel (${MA_WINDOW} leituras) de ${label} em ${fmt(m)} ${u} permanece fora da faixa de alerta — condição sustentada, não pico isolado`, evidence: { media_movel: m } }];
    return [];
  },
};

const trendAnalyzer: Analyzer = {
  id: 'tendencia', description: 'Regressão linear dos últimos 14 dias; projeta quando o limite será atingido (exige R² ≥ 0,5)', minPoints: MIN_POINTS,
  analyze(_s, st, lim, variable) {
    if (st.slopePerDay == null || st.r2 == null || st.last == null || st.r2 < 0.5 || !lim) return [];
    const { unit: u, label } = variableInfo(variable), slope = st.slopePerDay, out: Finding[] = [];
    const project = (limit: number | null) => {
      if (limit == null) return null;
      const delta = limit - st.last!;
      if (Math.abs(slope) < 1e-9 || Math.sign(delta) !== Math.sign(slope)) return null;
      return delta / slope; // dias
    };
    const up = slope > 0;
    const dAlarm = project(up ? lim.alarm_high : lim.alarm_low);
    const dWarn = project(up ? lim.warn_high : lim.warn_low);
    const dir = up ? 'aumento progressivo' : 'redução progressiva';
    const ev = { inclinacao_por_dia: slope, r2: st.r2 };
    if (dAlarm != null && dAlarm > 0 && dAlarm <= 7)
      out.push({ rule: 'tendencia', severity: 'alerta', message: `${label}: ${dir} de ${fmt(Math.abs(slope), 3)} ${u}/dia (R² ${fmt(st.r2)}). Mantida a tendência, o limite de alarme será atingido em ~${fmt(dAlarm, 1)} dia(s).`, evidence: { ...ev, dias_ate_alarme: dAlarm } });
    else if (dWarn != null && dWarn > 0 && dWarn <= 14)
      out.push({ rule: 'tendencia', severity: 'atencao', message: `${label}: ${dir} de ${fmt(Math.abs(slope), 3)} ${u}/dia (R² ${fmt(st.r2)}). Projeção de atingir o limite de alerta em ~${fmt(dWarn, 1)} dia(s).`, evidence: { ...ev, dias_ate_alerta: dWarn } });
    return out;
  },
};

const deviationAnalyzer: Analyzer = {
  id: 'desvio_historico', description: 'Média recente comparada ao comportamento histórico (z-score ≥ 2)', minPoints: MIN_POINTS,
  analyze(_s, st, _lim, variable) {
    if (st.zRecent == null || st.baselineMean == null || st.recentMean == null) return [];
    const { unit: u, label } = variableInfo(variable), z = st.zRecent;
    if (Math.abs(z) >= 3) return [{ rule: 'desvio_historico', severity: 'alerta', message: `${label}: média recente ${fmt(st.recentMean)} ${u} desvia ${fmt(Math.abs(z), 1)}σ do histórico (${fmt(st.baselineMean)} ${u})`, evidence: { z } }];
    if (Math.abs(z) >= 2) return [{ rule: 'desvio_historico', severity: 'atencao', message: `${label}: média recente ${fmt(st.recentMean)} ${u} desvia ${fmt(Math.abs(z), 1)}σ do histórico (${fmt(st.baselineMean)} ${u})`, evidence: { z } }];
    return [];
  },
};

const variabilityAnalyzer: Analyzer = {
  id: 'variacao_anormal', description: 'Amplitude de variação recente muito maior que a histórica (instabilidade)', minPoints: 12,
  analyze(s, _st, _lim, variable) {
    if (s.length < 12) return [];
    const vals = s.map((p) => p.v);
    const base = vals.slice(0, Math.floor(vals.length * 0.6)), rec = vals.slice(-6);
    const sb = std(base), sr = std(rec);
    if (sb > 1e-9 && sr / sb >= 3) {
      const { label } = variableInfo(variable);
      return [{ rule: 'variacao_anormal', severity: 'atencao', message: `${label}: oscilação recente ${fmt(sr / sb, 1)}× maior que a habitual — possível instabilidade`, evidence: { razao_desvio: sr / sb } }];
    }
    return [];
  },
};

export const ANALYZERS: Analyzer[] = [thresholdAnalyzer, movingAvgAnalyzer, trendAnalyzer, deviationAnalyzer, variabilityAnalyzer];

export interface VariableAnalysis {
  variable: string; label: string; unit: string; limits: Limits | null; stats: SeriesStats;
  condition: Condition | 'inconclusivo'; conclusive: boolean; findings: Finding[]; notes: string[];
}

export function analyzeSeries(variable: string, pts: Point[], lim: Limits | null): VariableAnalysis {
  const info = variableInfo(variable);
  const st = computeStats(pts);
  const findings = ANALYZERS.filter((a) => pts.length >= a.minPoints).flatMap((a) => a.analyze(pts, st, lim, variable));
  const notes: string[] = [];
  const conclusive = pts.length >= MIN_POINTS;
  if (!pts.length) notes.push('Sem medições registradas.');
  else if (!conclusive) notes.push(`Apenas ${pts.length} medição(ões): mínimo de ${MIN_POINTS} necessário para análise de tendência e desvio. Análise inconclusiva.`);
  if (!lim) notes.push('Limites de operação não configurados: avaliação por limite indisponível.');
  if (conclusive && st.r2 != null && st.r2 < 0.5) notes.push(`Sem tendência estatisticamente consistente (R² ${fmt(st.r2)}).`);
  let condition: Condition | 'inconclusivo' = findings.reduce<Condition>((acc, f) => (COND_RANK[f.severity] > COND_RANK[acc] ? f.severity : acc), 'normal');
  // Sem achados e sem base suficiente → não afirmar "normal"
  if (condition === 'normal' && !conclusive) condition = 'inconclusivo';
  return { variable, label: info.label, unit: info.unit, limits: lim, stats: st, condition, conclusive, findings, notes };
}

export interface EquipmentAnalysis { equipmentId: number; condition: Condition | 'inconclusivo'; variables: VariableAnalysis[]; analyzedAt: string; method: string }

export async function analyzeEquipment(equipmentId: number, sinceDays = 90): Promise<EquipmentAnalysis> {
  const since = new Date(Date.now() - sinceDays * DAY).toISOString();
  const rows = await db.many<{ variable: string; value: number; measured_at: Date }>(
    'SELECT variable, value, measured_at FROM measurements WHERE equipment_id=$1 AND measured_at >= $2 ORDER BY measured_at, id', [equipmentId, since]);
  const limits = await db.many<Limits & { variable: string }>('SELECT * FROM sensor_limits WHERE equipment_id=$1', [equipmentId]);
  const byVar = new Map<string, Point[]>();
  for (const r of rows) {
    if (!byVar.has(r.variable)) byVar.set(r.variable, []);
    byVar.get(r.variable)!.push({ t: new Date(r.measured_at).getTime(), v: r.value });
  }
  for (const l of limits) if (!byVar.has(l.variable)) byVar.set(l.variable, []);
  const variables = [...byVar.entries()].map(([v, pts]) => analyzeSeries(v, pts, limits.find((l) => l.variable === v) ?? null));
  const ranked = variables.filter((v) => v.condition !== 'inconclusivo');
  const condition = ranked.length
    ? ranked.reduce<Condition>((acc, v) => (COND_RANK[v.condition] > COND_RANK[acc] ? (v.condition as Condition) : acc), 'normal')
    : 'inconclusivo';
  return { equipmentId, condition, variables, analyzedAt: new Date().toISOString(), method: 'regras: limites, média móvel, regressão linear, z-score, variabilidade' };
}

/** Sincroniza alertas preditivos com o resultado da análise (cria, atualiza ou resolve). */
export async function syncPredictiveAlerts(analysis: EquipmentAnalysis) {
  const active = await db.many<{ id: number; dedupe_key: string; severity: string; message: string }>(
    "SELECT id, dedupe_key, severity, message FROM alerts WHERE equipment_id=$1 AND source='preditiva' AND status<>'resolvido'", [analysis.equipmentId]);
  const seen = new Set<string>();
  const created: number[] = [];
  for (const va of analysis.variables) {
    // Um alerta por variável/regra, mantendo a severidade mais alta
    const byRule = new Map<string, Finding>();
    for (const f of va.findings) { const prev = byRule.get(f.rule); if (!prev || COND_RANK[f.severity] > COND_RANK[prev.severity]) byRule.set(f.rule, f); }
    for (const f of byRule.values()) {
      const key = `pred:${analysis.equipmentId}:${va.variable}:${f.rule}`;
      seen.add(key);
      const ex = active.find((a) => a.dedupe_key === key);
      if (ex) {
        if (ex.severity !== f.severity || ex.message !== f.message)
          await db.many('UPDATE alerts SET severity=$1, message=$2, updated_at=now() WHERE id=$3', [f.severity, f.message, ex.id]);
      } else {
        const r = await db.one<{ id: number }>(
          "INSERT INTO alerts (equipment_id, source, severity, rule, variable, message, dedupe_key) VALUES ($1,'preditiva',$2,$3,$4,$5,$6) RETURNING id",
          [analysis.equipmentId, f.severity, f.rule, va.variable, f.message, key]);
        created.push(r!.id);
      }
    }
  }
  for (const a of active) if (!seen.has(a.dedupe_key))
    await db.many("UPDATE alerts SET status='resolvido', resolved_at=now(), updated_at=now() WHERE id=$1", [a.id]);
  return created;
}
