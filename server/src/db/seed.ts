/**
 * Dados demonstrativos — TODOS FICTÍCIOS (fabricantes, números de série, pessoas e valores).
 * Cada equipamento ilustra um cenário diferente do motor de análise:
 *   MOT-101  aumento progressivo de temperatura (tendência)
 *   BCE-201  vibração acima do limite de alarme (crítico)
 *   CMP-301  alteração de corrente elétrica (desvio do histórico)
 *   RED-401  condição normal, preventiva por horas vencida
 *   VNT-501  condição normal
 *   EST-601  poucos dados → análise inconclusiva
 *   BCE-202  variação anormal de pressão (instabilidade)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { db, initDb } from './index.js';
import { applyDefaultLimits } from '../routes/equipment.js';
import { analyzeEquipment, syncPredictiveAlerts } from '../services/analytics.js';
import { computeNextDue, refreshPreventiveAlerts } from '../services/preventive.js';
import { variableInfo } from '../services/variables.js';

const DAY = 86_400_000;
// PRNG determinístico (mulberry32) para dados reprodutíveis
let seedState = 20261217;
const rand = () => { seedState |= 0; seedState = (seedState + 0x6d2b79f5) | 0; let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const r2 = (v: number) => Math.round(v * 100) / 100;
const daysAgo = (d: number, h = 9) => { const x = new Date(Date.now() - d * DAY); x.setHours(h, 0, 0, 0); return x; };

export const DEMO_PASSWORD = 'Demo@2026';
const USERS = [
  ['Ana Administradora (fictícia)', 'admin@cmms.demo', 'admin'],
  ['Gustavo Gestor (fictício)', 'gestor@cmms.demo', 'gestor'],
  ['Elisa Engenheira (fictícia)', 'engenheiro@cmms.demo', 'engenheiro'],
  ['Tiago Técnico (fictício)', 'tecnico@cmms.demo', 'tecnico'],
  ['Igor Inspetor (fictício)', 'inspetor@cmms.demo', 'inspetor'],
  ['Vera Visualizadora (fictícia)', 'visualizador@cmms.demo', 'visualizador'],
] as const;

const EQUIPMENT = [
  { asset_code: 'PAT-000101', tag: 'MOT-101', name: 'Motor elétrico trifásico — acionamento moinho', category: 'Motor elétrico', manufacturer: 'Motores Alfa (fictício)', model: 'MA-W250 IR3', serial_number: 'DEMO-MA-2019-0441', manufacture_year: 2019, location: 'Galpão A — Linha 1', sector: 'Moagem', power_kw: 75, voltage_v: 380, current_a: 138, rpm: 1780, temp_normal_c: 70, pressure_bar: null, vibration_ref_mms: 1.8, operating_hours: 28450, installed_at: '2019-08-12', useful_life_years: 20, model_kind: 'motor' },
  { asset_code: 'PAT-000201', tag: 'BCE-201', name: 'Bomba centrífuga — água de processo', category: 'Bomba centrífuga', manufacturer: 'Hidrotec Bombas (fictício)', model: 'HT 80-250', serial_number: 'DEMO-HT-2020-1187', manufacture_year: 2020, location: 'Casa de bombas — B1', sector: 'Utilidades', power_kw: 30, voltage_v: 380, current_a: 56, rpm: 3550, temp_normal_c: 60, pressure_bar: 6.0, vibration_ref_mms: 2.5, operating_hours: 21300, installed_at: '2020-03-02', useful_life_years: 15, model_kind: 'bomba' },
  { asset_code: 'PAT-000301', tag: 'CMP-301', name: 'Compressor de ar parafuso — rede principal', category: 'Compressor de ar', manufacturer: 'AeroComp (fictício)', model: 'AC-55 VSD', serial_number: 'DEMO-AC-2018-0093', manufacture_year: 2018, location: 'Sala de compressores', sector: 'Utilidades', power_kw: 55, voltage_v: 380, current_a: 102, rpm: 2950, temp_normal_c: 82, pressure_bar: 8.5, vibration_ref_mms: 3.0, operating_hours: 39870, installed_at: '2018-11-20', useful_life_years: 18, model_kind: 'compressor' },
  { asset_code: 'PAT-000401', tag: 'RED-401', name: 'Redutor de velocidade — transportador helicoidal', category: 'Redutor', manufacturer: 'Transmax (fictício)', model: 'TX-K87 i=14,6', serial_number: 'DEMO-TX-2021-2210', manufacture_year: 2021, location: 'Galpão B — Linha 3', sector: 'Expedição', power_kw: 11, voltage_v: null, current_a: null, rpm: 120, temp_normal_c: 65, pressure_bar: null, vibration_ref_mms: 2.0, operating_hours: 15210, installed_at: '2021-05-17', useful_life_years: 20, model_kind: 'redutor' },
  { asset_code: 'PAT-000501', tag: 'VNT-501', name: 'Ventilador industrial — exaustão da cabine', category: 'Ventilador industrial', manufacturer: 'VentiMax (fictício)', model: 'VM-CA 630', serial_number: 'DEMO-VM-2022-0310', manufacture_year: 2022, location: 'Cabine de pintura', sector: 'Acabamento', power_kw: 15, voltage_v: 380, current_a: 28, rpm: 1180, temp_normal_c: 50, pressure_bar: null, vibration_ref_mms: 2.2, operating_hours: 9820, installed_at: '2022-02-08', useful_life_years: 15, model_kind: 'ventilador' },
  { asset_code: 'PAT-000601', tag: 'EST-601', name: 'Esteira transportadora — embalagem', category: 'Esteira transportadora', manufacturer: 'ConveyPro (fictício)', model: 'CP-1200 roletes', serial_number: 'DEMO-CP-2024-0057', manufacture_year: 2024, location: 'Galpão B — Embalagem', sector: 'Expedição', power_kw: 7.5, voltage_v: 380, current_a: 14, rpm: 1740, temp_normal_c: 55, pressure_bar: null, vibration_ref_mms: 2.0, operating_hours: 3120, installed_at: '2024-06-03', useful_life_years: 12, model_kind: 'esteira' },
  { asset_code: 'PAT-000202', tag: 'BCE-202', name: 'Bomba centrífuga — recalque torre de resfriamento', category: 'Bomba centrífuga', manufacturer: 'Hidrotec Bombas (fictício)', model: 'HT 65-200', serial_number: 'DEMO-HT-2021-1502', manufacture_year: 2021, location: 'Torre de resfriamento', sector: 'Utilidades', power_kw: 18.5, voltage_v: 380, current_a: 35, rpm: 3540, temp_normal_c: 55, pressure_bar: 4.5, vibration_ref_mms: 2.3, operating_hours: 17640, installed_at: '2021-01-25', useful_life_years: 15, model_kind: 'bomba' },
];

type Gen = (t: number /* 0..1 */, i: number) => number;
/** Perfis de medição por equipamento (60 dias, a cada 4 h). */
const PROFILES: Record<string, Record<string, Gen>> = {
  'MOT-101': {
    temperatura: (t) => 66 + (t > 0.55 ? (t - 0.55) * 30 : 0) + gauss() * 0.7, // sobe ~13 °C no último terço
    vibracao: () => 1.9 + gauss() * 0.12,
    corrente: () => 121 + gauss() * 2.2,
    tensao: () => 380 + gauss() * 2.5,
  },
  'BCE-201': {
    vibracao: (t) => 2.4 + (t > 0.8 ? (t - 0.8) * 22 : 0) + gauss() * 0.15, // degradação de rolamento → acima de 6,25
    temperatura: () => 57 + gauss() * 0.9,
    corrente: () => 47 + gauss() * 1.1,
    pressao: () => 6.0 + gauss() * 0.08,
  },
  'CMP-301': {
    corrente: (t) => 88 + (t > 0.85 ? 12 : 0) + gauss() * 1.3, // degrau de corrente (desvio)
    temperatura: () => 83 + gauss() * 1.0,
    pressao: () => 8.4 + gauss() * 0.1,
    vibracao: () => 3.0 + gauss() * 0.15,
    umidade: () => 44 + gauss() * 2,
  },
  'RED-401': {
    temperatura: () => 63 + gauss() * 0.9,
    vibracao: () => 2.0 + gauss() * 0.12,
  },
  'VNT-501': {
    vibracao: () => 2.2 + gauss() * 0.13,
    corrente: () => 24 + gauss() * 0.6,
    rotacao: () => 1180 + gauss() * 4,
    temperatura: () => 46 + gauss() * 0.8,
  },
  'BCE-202': {
    pressao: (t) => 4.5 + gauss() * (t > 0.88 ? 0.55 : 0.06), // oscilação — cavitação suspeita
    vibracao: () => 2.3 + gauss() * 0.12,
    corrente: () => 30 + gauss() * 0.7,
  },
};

// ---------- imagens ilustrativas (SVG) ----------
function demoSvg(title: string, kind: string, issue: string, accent: string) {
  const shapes: Record<string, string> = {
    motor: '<rect x="170" y="190" width="380" height="200" rx="30" fill="#5b6b7d"/><g fill="#465464">' + Array.from({ length: 12 }, (_, i) => `<rect x="${190 + i * 30}" y="180" width="14" height="220" rx="4"/>`).join('') + '</g><rect x="550" y="265" width="110" height="50" fill="#8a97a6"/><rect x="250" y="390" width="220" height="40" fill="#3b4652"/><rect x="300" y="140" width="110" height="55" rx="6" fill="#6f7f90"/>',
    bomba: '<circle cx="330" cy="290" r="130" fill="#5b6b7d"/><circle cx="330" cy="290" r="60" fill="#465464"/><rect x="300" y="110" width="60" height="70" fill="#7b8a9a"/><rect x="455" y="260" width="200" height="60" fill="#8a97a6"/><rect x="200" y="410" width="260" height="30" fill="#3b4652"/>',
    compressor: '<rect x="150" y="150" width="440" height="270" rx="16" fill="#5b6b7d"/><rect x="190" y="190" width="170" height="110" rx="8" fill="#2f3a46"/><circle cx="470" cy="290" r="70" fill="#465464"/><g stroke="#8a97a6" stroke-width="6">' + Array.from({ length: 6 }, (_, i) => `<line x1="420" y1="${245 + i * 18}" x2="520" y2="${245 + i * 18}"/>`).join('') + '</g>',
    painel: '<rect x="190" y="110" width="340" height="360" rx="8" fill="#6f7f90"/><rect x="215" y="135" width="290" height="310" fill="#2f3a46"/><g fill="#9fb0c0">' + Array.from({ length: 4 }, (_, r) => Array.from({ length: 6 }, (_, c) => `<rect x="${232 + c * 45}" y="${155 + r * 70}" width="30" height="50" rx="3"/>`).join('')).join('') + '</g>',
    redutor: '<rect x="200" y="170" width="300" height="230" rx="18" fill="#5b6b7d"/><circle cx="290" cy="260" r="55" fill="#465464"/><circle cx="420" cy="320" r="40" fill="#465464"/><rect x="500" y="300" width="140" height="40" fill="#8a97a6"/><rect x="80" y="240" width="120" height="40" fill="#8a97a6"/>',
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="540" viewBox="0 0 720 540">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfd6de"/><stop offset="1" stop-color="#9aa6b2"/></linearGradient></defs>
<rect width="720" height="540" fill="url(#bg)"/><rect y="440" width="720" height="100" fill="#7d8894"/>
${shapes[kind] ?? shapes.motor}
<circle cx="${kind === 'bomba' ? 330 : 360}" cy="${kind === 'painel' ? 300 : 260}" r="46" fill="none" stroke="${accent}" stroke-width="6" stroke-dasharray="10 6"/>
<rect x="0" y="0" width="720" height="44" fill="#1e2a38" opacity="0.85"/>
<text x="16" y="29" font-family="Arial, sans-serif" font-size="18" fill="#fff" font-weight="bold">${title}</text>
<rect x="0" y="496" width="720" height="44" fill="#000" opacity="0.55"/>
<text x="16" y="524" font-family="Arial, sans-serif" font-size="16" fill="#ffd34d">IMAGEM ILUSTRATIVA FICTÍCIA — ${issue}</text>
</svg>`;
}

/** PDF mínimo válido (uma página, Helvetica, WinAnsi) para documentos demonstrativos. */
function demoPdf(title: string, lines: string[]) {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const body = [`BT /F1 18 Tf 50 790 Td (${esc(title)}) Tj ET`, 'BT /F1 10 Tf 50 770 Td (DOCUMENTO FICTICIO - DADOS DEMONSTRATIVOS) Tj ET',
    ...lines.map((l, i) => `BT /F1 11 Tf 50 ${740 - i * 18} Td (${esc(l)}) Tj ET`)].join('\n');
  const content = Buffer.from(body, 'latin1');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content.toString('latin1')}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

export async function seed() {
  console.log('[seed] criando dados demonstrativos (fictícios)...');
  const photoDir = path.join(config.uploadDir, 'photos'), docDir = path.join(config.uploadDir, 'documents');
  fs.mkdirSync(photoDir, { recursive: true }); fs.mkdirSync(docDir, { recursive: true });

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users: Record<string, number> = {};
  for (const [name, email, role] of USERS) {
    const u = await db.one<{ id: number }>('INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id', [name, email, hash, role]);
    users[role] = u!.id;
  }
  await db.many(`INSERT INTO settings (key, value) VALUES ('company', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify({
    company_name: 'Indústria Demonstrativa Ltda. (fictícia)', company_doc: 'CNPJ 00.000.000/0001-00 (fictício)', company_address: 'Distrito Industrial, Quadra 0 — Cidade Exemplo/UF',
    report_footer: 'Documento gerado pela Plataforma de Gestão Inteligente da Manutenção — dados demonstrativos', logo_data: null, primary_color: '#1e3a5f' })]);

  const eqIds: Record<string, number> = {};
  for (const e of EQUIPMENT) {
    const row = await db.one<any>(`INSERT INTO equipment (asset_code, tag, name, category, manufacturer, model, serial_number, manufacture_year, location, sector, technician_id,
      power_kw, voltage_v, current_a, rpm, temp_normal_c, pressure_bar, vibration_ref_mms, operating_hours, installed_at, useful_life_years, model_kind, notes, is_demo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,true) RETURNING *`,
      [e.asset_code, e.tag, e.name, e.category, e.manufacturer, e.model, e.serial_number, e.manufacture_year, e.location, e.sector, users.tecnico,
        e.power_kw, e.voltage_v, e.current_a, e.rpm, e.temp_normal_c, e.pressure_bar, e.vibration_ref_mms, e.operating_hours, e.installed_at, e.useful_life_years, e.model_kind,
        'Equipamento FICTÍCIO cadastrado para demonstração da plataforma.']);
    eqIds[e.tag] = row.id;
    await applyDefaultLimits(row);
  }
  // umidade do compressor (sala) e pressão diferencial
  await db.many(`INSERT INTO sensor_limits (equipment_id, variable, unit, warn_low, warn_high, alarm_low, alarm_high) VALUES ($1,'umidade','%',NULL,60,NULL,75) ON CONFLICT DO NOTHING`, [eqIds['CMP-301']]);

  // ---------- medições: 60 dias, a cada 4 h ----------
  const N = 60 * 6;
  for (const [tag, vars] of Object.entries(PROFILES)) {
    const ids: number[] = [], vs: string[] = [], vals: number[] = [], units: string[] = [], times: string[] = [];
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const when = new Date(Date.now() - (N - 1 - i) * 4 * 3_600_000 - 30 * 60_000);
      for (const [v, gen] of Object.entries(vars)) { ids.push(eqIds[tag]); vs.push(v); vals.push(r2(gen(t, i))); units.push(variableInfo(v).unit); times.push(when.toISOString()); }
    }
    await db.many(`INSERT INTO measurements (equipment_id, variable, value, unit, measured_at, source, is_demo)
      SELECT *, 'csv', true FROM UNNEST($1::int[], $2::text[], $3::float8[], $4::text[], $5::timestamptz[])`, [ids, vs, vals, units, times]);
  }
  // EST-601: somente 4 leituras manuais → análise inconclusiva
  for (let i = 0; i < 4; i++) await db.many(`INSERT INTO measurements (equipment_id, variable, value, unit, measured_at, source, user_id, is_demo) VALUES ($1,'corrente',$2,'A',$3,'manual',$4,true)`,
    [eqIds['EST-601'], r2(10.5 + gauss() * 0.4), daysAgo(12 - i * 3).toISOString(), users.inspetor]);

  // ---------- planos preventivos ----------
  const plans = [
    { tag: 'MOT-101', title: 'Relubrificação dos rolamentos', ft: 'horas', fv: 2000, lastH: 26500, cl: ['Limpar graxeiras', 'Aplicar graxa especificada (quantidade conforme placa)', 'Verificar temperatura após 30 min', 'Registrar quantidade aplicada'], min: 45, mat: 'Graxa à base de lítio NLGI 2 — 60 g', tools: 'Engraxadeira, panos, termômetro infravermelho', crit: 'Temperatura do mancal ≤ 75 °C após relubrificação' },
    { tag: 'MOT-101', title: 'Inspeção termográfica e medição de isolamento', ft: 'meses', fv: 6, last: 160, cl: ['Termografia do painel e caixa de ligação', 'Megômetro 1000 V (≥ 100 MΩ)', 'Reaperto de conexões'], min: 90, mat: '—', tools: 'Câmera termográfica, megômetro, torquímetro', crit: 'Isolamento ≥ 100 MΩ; ΔT conexões ≤ 10 °C' },
    { tag: 'BCE-201', title: 'Verificação de selo mecânico e alinhamento', ft: 'meses', fv: 3, last: 85, cl: ['Inspecionar vazamento no selo', 'Verificar alinhamento a laser', 'Medir vibração nos mancais'], min: 120, mat: 'Kit de calços', tools: 'Alinhador a laser, analisador de vibração', crit: 'Desalinhamento ≤ 0,05 mm; sem vazamento visível' },
    { tag: 'CMP-301', title: 'Troca de elemento filtrante de ar e óleo', ft: 'horas', fv: 4000, lastH: 36500, cl: ['Despressurizar e bloquear (LOTO)', 'Substituir filtro de ar', 'Substituir filtro de óleo', 'Verificar nível de óleo'], min: 60, mat: 'Filtro de ar AC-55, filtro de óleo AC-55', tools: 'Chave de filtro, bandeja coletora', crit: 'Diferencial de pressão do filtro normalizado' },
    { tag: 'CMP-301', title: 'Drenagem e inspeção do separador de condensado', ft: 'semanas', fv: 1, last: 5, cl: ['Drenar condensado', 'Testar purgador automático'], min: 15, mat: '—', tools: '—', crit: 'Purgador atuando corretamente' },
    { tag: 'RED-401', title: 'Substituição do óleo lubrificante', ft: 'horas', fv: 5000, lastH: 10000, cl: ['Drenar óleo usado a quente', 'Limpar bujão magnético', 'Abastecer óleo ISO VG 220', 'Verificar respiro'], min: 60, mat: 'Óleo ISO VG 220 — 12 L', tools: 'Bandeja, funil, chave do bujão', crit: 'Nível correto no visor; sem vazamentos' },
    { tag: 'VNT-501', title: 'Limpeza do rotor e verificação de balanceamento', ft: 'meses', fv: 2, last: 52, cl: ['Bloquear (LOTO)', 'Limpar pás do rotor', 'Verificar fixação', 'Medir vibração'], min: 90, mat: 'Desengraxante', tools: 'Escova, analisador de vibração', crit: 'Vibração ≤ 2,8 mm/s' },
    { tag: 'EST-601', title: 'Ajuste de tensionamento e alinhamento da correia', ft: 'semanas', fv: 2, last: 9, cl: ['Verificar tensão da correia', 'Alinhar tambores', 'Inspecionar roletes'], min: 40, mat: '—', tools: 'Tensiômetro, chave', crit: 'Correia centralizada sem desgaste lateral' },
    { tag: 'BCE-202', title: 'Inspeção de sucção e limpeza do filtro Y', ft: 'meses', fv: 1, last: 40, cl: ['Isolar bomba', 'Limpar filtro Y da sucção', 'Verificar NPSH disponível'], min: 50, mat: 'Junta do filtro', tools: 'Chaves, manômetro', crit: 'Pressão de sucção estável' },
  ];
  const planIds: Record<string, number> = {};
  for (const p of plans) {
    const eq = EQUIPMENT.find((e) => e.tag === p.tag)!;
    const lastAt = p.last != null ? daysAgo(p.last) : null;
    const nd = computeNextDue({ frequency_type: p.ft, frequency_value: p.fv, last_done_at: lastAt, last_done_hours: p.lastH ?? null }, eq.operating_hours);
    const r = await db.one<any>(`INSERT INTO maintenance_plans (equipment_id, title, procedure, frequency_type, frequency_value, checklist, responsible_id, estimated_minutes, materials, tools, approval_criteria, last_done_at, last_done_hours, next_due_at, next_due_hours, is_demo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,true) RETURNING id`,
      [eqIds[p.tag], p.title, `Procedimento demonstrativo: seguir checklist, normas de segurança (NR-10/NR-12) e registrar evidências fotográficas.`, p.ft, p.fv, JSON.stringify(p.cl), users.tecnico, p.min, p.mat, p.tools, p.crit,
        lastAt?.toISOString() ?? null, p.lastH ?? null, nd.next_due_at?.toISOString() ?? null, nd.next_due_hours]);
    planIds[`${p.tag}:${p.title}`] = r!.id;
  }

  // ---------- ordens de serviço (12 meses de histórico) ----------
  let seq = 0;
  const year = new Date().getFullYear();
  const insertWo = async (o: any) => {
    seq++;
    const number = `OS-${year}-${String(seq).padStart(4, '0')}`;
    const partsCost = (o.parts ?? []).reduce((s: number, p: any) => s + p.qty * p.unit_cost, 0);
    const done = o.status === 'concluida';
    const r = await db.one<any>(`INSERT INTO work_orders (number, equipment_id, plan_id, type, description, priority, status, is_failure, assigned_to, opened_by, opened_at, due_at, started_at, completed_at,
      diagnosis, procedures, parts, checklist, labor_hours, downtime_hours, labor_cost, parts_cost, total_cost, notes, approved_by, approved_at, signed_by_name, signed_at, is_demo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,true) RETURNING id`,
      [number, eqIds[o.tag], o.plan ? planIds[o.plan] : null, o.type, o.desc, o.priority, o.status, o.failure ?? false, users.tecnico, o.openedBy ?? users.engenheiro,
        daysAgo(o.ago).toISOString(), o.due != null ? daysAgo(-o.due, 17).toISOString() : null,
        ['em_execucao', 'aguardando_pecas', 'concluida'].includes(o.status) ? daysAgo(o.ago, 10).toISOString() : null,
        done ? new Date(daysAgo(o.ago, 10).getTime() + (o.labor ?? 2) * 3_600_000 + (o.down ?? 0) * 1_800_000).toISOString() : null,
        o.diag ?? null, o.proc ?? null, JSON.stringify(o.parts ?? []), JSON.stringify(o.checklist ?? []), done ? o.labor ?? 2 : null, done ? o.down ?? 0 : null,
        done ? (o.labor ?? 2) * 95 : 0, done ? partsCost : 0, done ? (o.labor ?? 2) * 95 + partsCost : 0, o.notes ?? null,
        o.status !== 'aguardando_aprovacao' ? users.gestor : null, o.status !== 'aguardando_aprovacao' ? daysAgo(o.ago, 9).toISOString() : null,
        done ? 'Tiago Técnico (fictício)' : null, done ? daysAgo(o.ago, 14).toISOString() : null]);
    return r!.id as number;
  };
  const C = 'concluida';
  const wos = [
    { tag: 'MOT-101', type: 'corretiva', failure: true, ago: 320, status: C, priority: 'alta', desc: 'Motor desarmando por sobrecorrente na partida', diag: 'Contator K1 com contatos desgastados', proc: 'Substituição do contator e reaperto de bornes', parts: [{ name: 'Contator tripolar 150 A', qty: 1, unit_cost: 1890 }], labor: 3, down: 4 },
    { tag: 'BCE-201', type: 'corretiva', failure: true, ago: 290, status: C, priority: 'urgente', desc: 'Vazamento intenso pelo selo mecânico', diag: 'Selo mecânico com faces danificadas por operação a seco', proc: 'Troca do selo mecânico; instalação de pressostato de proteção', parts: [{ name: 'Selo mecânico 35 mm', qty: 1, unit_cost: 2450 }, { name: 'Junta do corpo', qty: 1, unit_cost: 120 }], labor: 6, down: 8 },
    { tag: 'CMP-301', type: 'corretiva', failure: true, ago: 250, status: C, priority: 'alta', desc: 'Alta temperatura de descarga — compressor em alarme', diag: 'Radiador de óleo obstruído', proc: 'Limpeza do radiador com ar e desengraxante', parts: [], labor: 4, down: 5 },
    { tag: 'VNT-501', type: 'corretiva', failure: true, ago: 210, status: C, priority: 'media', desc: 'Ruído anormal no ventilador', diag: 'Desbalanceamento por acúmulo de tinta no rotor', proc: 'Limpeza e balanceamento dinâmico em campo', parts: [], labor: 5, down: 6 },
    { tag: 'MOT-101', type: 'preventiva', ago: 180, status: C, priority: 'media', desc: 'Preventiva: Inspeção termográfica e medição de isolamento', plan: 'MOT-101:Inspeção termográfica e medição de isolamento', diag: 'Sem anomalias', proc: 'Termografia sem pontos quentes; isolamento 850 MΩ', labor: 1.5, checklist: [{ item: 'Termografia', done: true }, { item: 'Megômetro', done: true }] },
    { tag: 'BCE-202', type: 'corretiva', failure: true, ago: 160, status: C, priority: 'alta', desc: 'Bomba sem pressão de recalque', diag: 'Filtro Y da sucção obstruído', proc: 'Limpeza do filtro e substituição da junta', parts: [{ name: 'Junta filtro Y DN80', qty: 1, unit_cost: 85 }], labor: 2, down: 3 },
    { tag: 'CMP-301', type: 'preventiva', ago: 140, status: C, priority: 'media', desc: 'Preventiva: troca de filtros ar/óleo', plan: 'CMP-301:Troca de elemento filtrante de ar e óleo', diag: 'Filtros saturados conforme esperado', proc: 'Substituição dos elementos', parts: [{ name: 'Filtro de ar AC-55', qty: 1, unit_cost: 640 }, { name: 'Filtro de óleo AC-55', qty: 1, unit_cost: 380 }], labor: 1 },
    { tag: 'RED-401', type: 'corretiva', failure: true, ago: 120, status: C, priority: 'media', desc: 'Vazamento de óleo pelo retentor do eixo de saída', diag: 'Retentor ressecado', proc: 'Substituição do retentor e complemento de óleo', parts: [{ name: 'Retentor 70x90x10', qty: 1, unit_cost: 95 }, { name: 'Óleo ISO VG 220 (L)', qty: 3, unit_cost: 48 }], labor: 3, down: 4 },
    { tag: 'BCE-201', type: 'preventiva', ago: 85, status: C, priority: 'media', desc: 'Preventiva: selo mecânico e alinhamento', plan: 'BCE-201:Verificação de selo mecânico e alinhamento', diag: 'Desalinhamento angular 0,08 mm', proc: 'Realinhamento a laser — residual 0,02 mm', labor: 2.5 },
    { tag: 'MOT-101', type: 'corretiva', failure: true, ago: 70, status: C, priority: 'alta', desc: 'Atuação do relé térmico durante pico de carga', diag: 'Ventilação obstruída por pó na tampa defletora', proc: 'Limpeza da carcaça e da tampa defletora', labor: 2, down: 2.5 },
    { tag: 'EST-601', type: 'corretiva', failure: true, ago: 45, status: C, priority: 'media', desc: 'Correia desalinhada causando parada da linha', diag: 'Rolete de retorno travado', proc: 'Substituição do rolete e alinhamento', parts: [{ name: 'Rolete de retorno 89 mm', qty: 2, unit_cost: 160 }], labor: 2, down: 2 },
    { tag: 'CMP-301', type: 'preditiva', ago: 30, status: C, priority: 'media', desc: 'Análise de óleo e vibração programada', diag: 'Óleo dentro dos parâmetros; vibração estável', proc: 'Coleta de amostra e medição em 4 pontos', labor: 1.5 },
    { tag: 'VNT-501', type: 'inspecao', ago: 20, status: C, priority: 'baixa', desc: 'Inspeção de rotina — exaustão cabine', diag: 'Sem anomalias', proc: 'Inspeção visual e medição de vibração', labor: 0.5 },
    { tag: 'BCE-201', type: 'preditiva', ago: 6, status: 'em_execucao', priority: 'urgente', desc: 'Vibração elevada no mancal lado acoplado — investigar rolamento', diag: 'Espectro com picos em frequência de defeito de pista externa (BPFO)' },
    { tag: 'MOT-101', type: 'preditiva', ago: 4, status: 'aberta', priority: 'alta', desc: 'Tendência de aumento de temperatura do mancal — verificar lubrificação', due: 3 },
    { tag: 'CMP-301', type: 'corretiva', ago: 3, status: 'aguardando_pecas', priority: 'media', desc: 'Purgador automático de condensado não atua', diag: 'Solenoide queimada', notes: 'Aguardando solenoide 24 Vcc (pedido de compra fictício nº 0000)', due: 7 },
    { tag: 'BCE-202', type: 'corretiva', ago: 1, status: 'aguardando_aprovacao', priority: 'alta', desc: 'Oscilação de pressão no recalque — suspeita de cavitação', openedBy: users.inspetor, due: 5 },
    { tag: 'RED-401', type: 'preventiva', ago: 2, status: 'aberta', priority: 'media', desc: 'Preventiva: Substituição do óleo lubrificante', plan: 'RED-401:Substituição do óleo lubrificante', due: 2,
      checklist: ['Drenar óleo usado a quente', 'Limpar bujão magnético', 'Abastecer óleo ISO VG 220', 'Verificar respiro'].map((item) => ({ item, done: false })) },
  ];
  const woIds: number[] = [];
  for (const o of wos) woIds.push(await insertWo(o));
  await db.many(`UPDATE equipment SET status='manutencao' WHERE id IN (SELECT equipment_id FROM work_orders WHERE status IN ('em_execucao','aguardando_pecas'))`);

  // ---------- inspeções + fotos ilustrativas ----------
  const photoFile = (name: string, svg: string) => { fs.writeFileSync(path.join(photoDir, name), svg); return `/uploads/photos/${name}`; };
  const insps = [
    { tag: 'BCE-201', ago: 40, cond: 'normal', sum: 'Bomba operando sem ruídos anormais, selo sem vazamento.', rec: 'Manter rotina.', kind: 'bomba', issue: 'CONDIÇÃO NORMAL', cat: 'condicao_operacao', color: '#22c55e', readings: [] as any[] },
    { tag: 'BCE-201', ago: 5, cond: 'critico', sum: 'Vibração elevada e ruído metálico no mancal lado acoplado.', find: 'Vibração global 7,1 mm/s no mancal LA; temperatura 61 °C.', rec: 'Programar troca de rolamentos com urgência. Abrir OS preditiva.', kind: 'bomba', issue: 'DESGASTE NO MANCAL', cat: 'desgaste', color: '#ef4444' },
    { tag: 'MOT-101', ago: 25, cond: 'normal', sum: 'Motor limpo, ventilação desobstruída.', rec: 'Manter rotina.', kind: 'motor', issue: 'CONDIÇÃO NORMAL', cat: 'condicao_operacao', color: '#22c55e' },
    { tag: 'MOT-101', ago: 3, cond: 'atencao', sum: 'Carcaça com temperatura acima do habitual.', find: 'Termômetro IR: 78 °C na tampa traseira (habitual ~66 °C).', rec: 'Verificar lubrificação dos rolamentos e carga do moinho.', kind: 'motor', issue: 'AQUECIMENTO NA TAMPA TRASEIRA', cat: 'condicao_operacao', color: '#f59e0b' },
    { tag: 'CMP-301', ago: 10, cond: 'atencao', sum: 'Ponto de corrosão na base e conexão do separador.', find: 'Corrosão superficial na base metálica, sem perda de espessura aparente.', rec: 'Tratamento anticorrosivo na próxima parada.', kind: 'compressor', issue: 'CORROSÃO NA BASE', cat: 'corrosao', color: '#f59e0b' },
    { tag: 'CMP-301', ago: 10, cond: 'atencao', sum: 'Painel elétrico do compressor com poeira acumulada.', find: 'Filtros da ventilação do painel saturados.', rec: 'Limpeza e troca dos filtros do painel.', kind: 'painel', issue: 'PAINEL ELÉTRICO — POEIRA', cat: 'painel_eletrico', color: '#f59e0b' },
    { tag: 'BCE-202', ago: 2, cond: 'alerta', sum: 'Ruído de cavitação e gotejamento na flange de sucção.', find: 'Manômetro oscilando entre 3,6 e 5,4 bar. Gotejamento na flange.', rec: 'Verificar nível do reservatório e filtro de sucção. Substituir junta da flange.', kind: 'bomba', issue: 'VAZAMENTO NA FLANGE DE SUCÇÃO', cat: 'vazamento', color: '#ef4444' },
    { tag: 'RED-401', ago: 15, cond: 'normal', sum: 'Redutor sem vazamentos e com nível correto de óleo.', rec: 'Executar troca de óleo programada (horímetro).', kind: 'redutor', issue: 'CONDIÇÃO NORMAL', cat: 'condicao_operacao', color: '#22c55e' },
    { tag: 'VNT-501', ago: 20, cond: 'normal', sum: 'Rotor limpo, fixações íntegras.', rec: 'Manter rotina.', kind: 'motor', issue: 'CONDIÇÃO NORMAL', cat: 'condicao_operacao', color: '#22c55e' },
  ];
  let pn = 0;
  for (const i of insps) {
    const checklist = [
      { item: 'Ruído e vibração dentro do habitual', status: i.cond === 'normal' ? 'ok' : 'nok' },
      { item: 'Ausência de vazamentos', status: i.cat === 'vazamento' ? 'nok' : 'ok' },
      { item: 'Fixações e proteções íntegras', status: 'ok' },
      { item: 'Limpeza e ventilação', status: i.cat === 'painel_eletrico' ? 'nok' : 'ok' },
      { item: 'Sinalização de segurança', status: 'ok' },
    ];
    const ins = await db.one<any>(`INSERT INTO inspections (equipment_id, inspector_id, performed_at, condition, summary, findings, recommendations, checklist, readings, is_demo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'[]',true) RETURNING id`,
      [eqIds[i.tag], users.inspetor, daysAgo(i.ago, 10).toISOString(), i.cond, i.sum, i.find ?? null, i.rec, JSON.stringify(checklist)]);
    pn++;
    const file = photoFile(`demo-${pn}-${i.tag.toLowerCase()}.svg`, demoSvg(`${i.tag} — ${EQUIPMENT.find((e) => e.tag === i.tag)!.name}`, i.kind, i.issue, i.color));
    const ann = i.cond === 'normal' ? [] : [{ x: 0.40, y: 0.36, w: 0.16, h: 0.2, label: i.issue.toLowerCase(), color: i.color }];
    await db.many(`INSERT INTO photos (equipment_id, inspection_id, category, file_path, mime, caption, notes, annotations, taken_at, user_id, is_demo)
      VALUES ($1,$2,$3,$4,'image/svg+xml',$5,$6,$7,$8,$9,true)`,
      [eqIds[i.tag], ins!.id, i.cat, file, i.issue.charAt(0) + i.issue.slice(1).toLowerCase(), i.find ?? i.sum, JSON.stringify(ann), daysAgo(i.ago, 10).toISOString(), users.inspetor]);
  }
  // fotos antes/depois de OS concluída (selo BCE-201)
  const sealWo = woIds[1];
  await db.many(`INSERT INTO photos (equipment_id, work_order_id, phase, category, file_path, mime, caption, taken_at, user_id, is_demo) VALUES
    ($1,$2,'antes','vazamento',$3,'image/svg+xml','Vazamento no selo mecânico (antes)',$5,$6,true),
    ($1,$2,'depois','condicao_operacao',$4,'image/svg+xml','Selo substituído, sem vazamento (depois)',$5,$6,true)`,
    [eqIds['BCE-201'], sealWo, photoFile('demo-os-antes.svg', demoSvg('BCE-201 — antes da intervenção', 'bomba', 'VAZAMENTO NO SELO', '#ef4444')),
      photoFile('demo-os-depois.svg', demoSvg('BCE-201 — após a intervenção', 'bomba', 'SELO SUBSTITUÍDO', '#22c55e')), daysAgo(290, 11).toISOString(), users.tecnico]);

  // ---------- documentos ----------
  for (const e of EQUIPMENT) {
    const name = `demo-manual-${e.tag.toLowerCase()}.pdf`;
    fs.writeFileSync(path.join(docDir, name), demoPdf(`Manual tecnico - ${e.tag}`, [
      `Equipamento: ${e.category} - Modelo ${e.model}`, `Fabricante: ${e.manufacturer}`, `Potencia: ${e.power_kw} kW   Rotacao: ${e.rpm} RPM`,
      'Instrucoes gerais de seguranca: bloquear e etiquetar (LOTO) antes de intervir.', 'Lubrificacao: conforme plano preventivo cadastrado na plataforma.',
      'Este manual e um arquivo de demonstracao gerado automaticamente.']));
    await db.many(`INSERT INTO documents (equipment_id, title, doc_type, file_path, original_name, mime, size, uploaded_by) VALUES ($1,$2,'manual',$3,$4,'application/pdf',$5,$6)`,
      [eqIds[e.tag], `Manual técnico ${e.tag} (fictício)`, `/uploads/documents/${name}`, name, fs.statSync(path.join(docDir, name)).size, users.engenheiro]);
  }
  const nr = 'demo-norma-seguranca.pdf';
  fs.writeFileSync(path.join(docDir, nr), demoPdf('Procedimento geral de bloqueio e etiquetagem (LOTO)', ['1. Comunicar a operacao.', '2. Desligar o equipamento.', '3. Isolar fontes de energia.', '4. Aplicar cadeado e etiqueta individuais.', '5. Testar ausencia de energia.', '6. Executar a intervencao.', '7. Remover dispositivos e liberar.']));
  await db.many(`INSERT INTO documents (title, doc_type, file_path, original_name, mime, size, uploaded_by) VALUES ('Procedimento LOTO — norma interna (fictícia)','norma',$1,$2,'application/pdf',$3,$4)`,
    [`/uploads/documents/${nr}`, nr, fs.statSync(path.join(docDir, nr)).size, users.engenheiro]);

  // ---------- análise inicial e alertas ----------
  for (const id of Object.values(eqIds)) await syncPredictiveAlerts(await analyzeEquipment(id));
  await refreshPreventiveAlerts();
  await db.many(`INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, details) VALUES (NULL,'sistema','carga_inicial','sistema',NULL,$1)`,
    [JSON.stringify({ observacao: 'Dados demonstrativos fictícios carregados' })]);
  console.log(`[seed] concluído. Usuários de demonstração: admin|gestor|engenheiro|tecnico|inspetor|visualizador @cmms.demo — senha ${DEMO_PASSWORD}`);
}

export async function seedIfEmpty() {
  const r = await db.one<{ n: number }>('SELECT COUNT(*)::int AS n FROM users');
  if (r!.n === 0) await seed();
}

// Execução direta: npm run seed  (recria o banco — pare o servidor antes se usar PGlite)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (async () => {
    await initDb();
    if (process.argv.includes('--reset')) {
      console.log('[seed] limpando dados existentes...');
      await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      await db.close();
      await initDb();
    }
    await seedIfEmpty();
    await db.close();
    process.exit(0);
  })().catch((e) => { console.error(e); process.exit(1); });
}
