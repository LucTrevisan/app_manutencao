/**
 * Geração de relatórios técnicos em PDF (no navegador).
 * Inclui cabeçalho com identidade da empresa, tabelas, fotografias com legenda/data/TAG,
 * gráficos vetoriais com limites e tendência, rodapé paginado.
 */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api } from './api';
import { CONDITION, DOC_TYPE, FREQ, PHOTO_CATEGORY, PRIORITY, SEVERITY, VARIABLES, WO_STATUS, WO_TYPE, fmtDate, fmtDateTime, fmtMoney, fmtNum } from './format';

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };
const M = 14; // margem (mm)
const W = 210, H = 297;

interface Ctx { doc: Doc; y: number; settings: any; color: [number, number, number]; demo: boolean; title: string; userName: string }

const hex = (h: string): [number, number, number] => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/** Converte qualquer imagem (inclusive SVG) em JPEG dataURL + dimensões, para incorporar no PDF. */
export async function imageToJpeg(src: string, maxW = 1400): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const blob = await (await fetch(src)).blob();
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const iw = img.naturalWidth || 720, ih = img.naturalHeight || 540;
      const s = Math.min(1, maxW / iw);
      const c = document.createElement('canvas'); c.width = Math.round(iw * s); c.height = Math.round(ih * s);
      const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      return { data: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height };
    } finally { URL.revokeObjectURL(url); }
  } catch { return null; }
}

function ensure(ctx: Ctx, need: number) { if (ctx.y + need > H - 18) { ctx.doc.addPage(); ctx.y = 20; } }

function header(ctx: Ctx, subtitle: string) {
  const { doc, settings, color } = ctx;
  doc.setFillColor(...color); doc.rect(0, 0, W, 4, 'F');
  let x = M;
  if (settings.logo_data) { try { doc.addImage(settings.logo_data, M, 9, 22, 14, undefined, 'FAST'); x = M + 26; } catch { /* logo inválido */ } }
  doc.setTextColor(30, 41, 59); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(settings.company_name || 'Empresa', x, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 116, 139);
  doc.text([settings.company_doc, settings.company_address].filter(Boolean).join(' · ') || ' ', x, 19);
  doc.setFontSize(8); doc.text(`Emitido em ${new Date().toLocaleString('pt-BR')}`, W - M, 14, { align: 'right' }); doc.text(`por ${ctx.userName}`, W - M, 19, { align: 'right' });
  doc.setDrawColor(226, 232, 240); doc.line(M, 26, W - M, 26);
  doc.setTextColor(...color); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(ctx.title, M, 36);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(71, 85, 105); doc.text(subtitle, M, 42);
  ctx.y = 48;
  if (ctx.demo) {
    doc.setFillColor(254, 243, 199); doc.roundedRect(M, ctx.y, W - 2 * M, 8, 1.5, 1.5, 'F');
    doc.setTextColor(146, 64, 14); doc.setFontSize(8.5); doc.setFont('helvetica', 'bold');
    doc.text('ATENÇÃO: este relatório contém DADOS DEMONSTRATIVOS FICTÍCIOS.', W / 2, ctx.y + 5.3, { align: 'center' });
    ctx.y += 12;
  }
}

function footer(ctx: Ctx) {
  const { doc, settings } = ctx;
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240); doc.line(M, H - 12, W - M, H - 12);
    doc.setFontSize(7.5); doc.setTextColor(100, 116, 139); doc.setFont('helvetica', 'normal');
    doc.text(settings.report_footer || '', M, H - 7);
    doc.text(`Página ${i} de ${n}`, W - M, H - 7, { align: 'right' });
  }
}

function section(ctx: Ctx, title: string) {
  ensure(ctx, 16);
  ctx.y += 3;
  ctx.doc.setFillColor(...ctx.color); ctx.doc.rect(M, ctx.y - 3.6, 1.6, 5, 'F');
  ctx.doc.setFont('helvetica', 'bold'); ctx.doc.setFontSize(11); ctx.doc.setTextColor(30, 41, 59); ctx.doc.text(title, M + 4, ctx.y);
  ctx.y += 4;
}

function kv(ctx: Ctx, rows: [string, any][], cols = 2) {
  const body: string[][] = [];
  for (let i = 0; i < rows.length; i += cols) {
    const r: string[] = [];
    for (let j = 0; j < cols; j++) { const it = rows[i + j]; r.push(it ? it[0] : '', it ? String(it[1] ?? '—') : ''); }
    body.push(r);
  }
  autoTable(ctx.doc, {
    startY: ctx.y, body, theme: 'plain', margin: { left: M, right: M }, styles: { fontSize: 8.5, cellPadding: 1.4, textColor: [30, 41, 59] },
    columnStyles: Object.fromEntries(Array.from({ length: cols }, (_, j) => [j * 2, { fontStyle: 'bold', textColor: [100, 116, 139], cellWidth: 34 }])) as any,
  });
  ctx.y = (ctx.doc.lastAutoTable?.finalY ?? ctx.y) + 3;
}

function paragraph(ctx: Ctx, label: string, text?: string | null) {
  if (!text) return;
  const lines = ctx.doc.setFontSize(9).splitTextToSize(text, W - 2 * M);
  ensure(ctx, 8 + lines.length * 4.2);
  ctx.doc.setFont('helvetica', 'bold'); ctx.doc.setFontSize(8.5); ctx.doc.setTextColor(100, 116, 139); ctx.doc.text(label.toUpperCase(), M, ctx.y + 3);
  ctx.doc.setFont('helvetica', 'normal'); ctx.doc.setFontSize(9); ctx.doc.setTextColor(30, 41, 59); ctx.doc.text(lines, M, ctx.y + 8);
  ctx.y += 9 + lines.length * 4.2;
}

function table(ctx: Ctx, head: string[], body: any[][], opts: any = {}) {
  autoTable(ctx.doc, {
    startY: ctx.y, head: [head], body, margin: { left: M, right: M }, theme: 'grid',
    headStyles: { fillColor: ctx.color, fontSize: 8, cellPadding: 1.6 }, styles: { fontSize: 8, cellPadding: 1.5, textColor: [30, 41, 59], lineColor: [226, 232, 240] },
    alternateRowStyles: { fillColor: [248, 250, 252] }, ...opts,
  });
  ctx.y = (ctx.doc.lastAutoTable?.finalY ?? ctx.y) + 4;
}

/** Fotografias em grade 2 colunas, com marcações desenhadas, legenda, data, TAG e responsável. */
async function photos(ctx: Ctx, list: any[], title = 'Registro fotográfico') {
  if (!list.length) return;
  section(ctx, title);
  const colW = (W - 2 * M - 6) / 2;
  let col = 0, rowH = 0;
  for (const p of list) {
    const img = await imageToJpeg(p.file_path);
    const ih = img ? Math.min(70, (colW * img.h) / img.w) : 40;
    const blockH = ih + 16;
    if (col === 0) { ensure(ctx, blockH); rowH = blockH; }
    const x = M + col * (colW + 6), y = ctx.y;
    const { doc } = ctx;
    if (img) {
      const iw = Math.min(colW, (ih * img.w) / img.h);
      doc.addImage(img.data, 'JPEG', x, y, iw, ih, undefined, 'FAST');
      for (const [i, a] of (p.annotations ?? []).entries()) {
        doc.setDrawColor(...hex(a.color ?? '#ef4444')); doc.setLineWidth(0.6);
        doc.rect(x + a.x * iw, y + a.y * ih, a.w * iw, a.h * ih);
        doc.setFillColor(...hex(a.color ?? '#ef4444')); doc.rect(x + a.x * iw, y + a.y * ih - 3.5, 5, 3.5, 'F');
        doc.setTextColor(255, 255, 255); doc.setFontSize(7); doc.text(String(i + 1), x + a.x * iw + 1.5, y + a.y * ih - 0.9);
      }
      doc.setLineWidth(0.2);
    } else { doc.setDrawColor(203, 213, 225); doc.rect(x, y, colW, ih); doc.setFontSize(8); doc.setTextColor(148, 163, 184); doc.text('Imagem indisponível', x + colW / 2, y + ih / 2, { align: 'center' }); }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(30, 41, 59);
    const cap = `${p.phase && p.phase !== 'geral' ? `[${p.phase.toUpperCase()}] ` : ''}${p.caption || PHOTO_CATEGORY[p.category] || 'Fotografia'}`;
    doc.text(doc.splitTextToSize(cap, colW)[0], x, y + ih + 4);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text(`${p.tag ?? ''} · ${fmtDateTime(p.taken_at)} · ${p.user_name ?? '—'} · ${PHOTO_CATEGORY[p.category] ?? ''}`, x, y + ih + 8);
    const anns = (p.annotations ?? []).map((a: any, i: number) => `${i + 1}. ${a.label}`).join('  ');
    if (anns) doc.text(doc.splitTextToSize(`Marcações: ${anns}`, colW)[0], x, y + ih + 12);
    col++;
    if (col === 2) { col = 0; ctx.y += rowH; }
  }
  if (col === 1) ctx.y += rowH;
}

/** Gráfico de linha vetorial com faixas de limite e reta de tendência. */
function lineChart(ctx: Ctx, title: string, unit: string, pts: { t: number; v: number }[], lim: any) {
  const h = 52, w = W - 2 * M;
  ensure(ctx, h + 14);
  const { doc } = ctx;
  const x0 = M + 12, y0 = ctx.y + 6, cw = w - 14, ch = h - 10;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(30, 41, 59); doc.text(`${title} (${unit})`, M, ctx.y + 2);
  if (pts.length < 2) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text('Dados insuficientes para o gráfico.', M, ctx.y + 9); ctx.y += 14; return; }
  const limits = lim ? [lim.warn_low, lim.warn_high, lim.alarm_low, lim.alarm_high].filter((x: any) => x != null) : [];
  let min = Math.min(...pts.map((p) => p.v), ...limits), max = Math.max(...pts.map((p) => p.v), ...limits);
  const pad = (max - min || 1) * 0.08; min -= pad; max += pad;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const X = (t: number) => x0 + ((t - t0) / (t1 - t0 || 1)) * cw, Y = (v: number) => y0 + ch - ((v - min) / (max - min)) * ch;
  doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.15);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(100, 116, 139);
  for (let i = 0; i <= 4; i++) { const v = min + ((max - min) * i) / 4; doc.line(x0, Y(v), x0 + cw, Y(v)); doc.text(fmtNum(v, 1), x0 - 1.5, Y(v) + 1, { align: 'right' }); }
  doc.text(new Date(t0).toLocaleDateString('pt-BR'), x0, y0 + ch + 4); doc.text(new Date(t1).toLocaleDateString('pt-BR'), x0 + cw, y0 + ch + 4, { align: 'right' });
  const hl = (v: number | null, rgb: [number, number, number], dash: boolean, label: string) => {
    if (v == null) return;
    doc.setDrawColor(...rgb); doc.setLineWidth(0.35); if (dash) doc.setLineDashPattern([1.5, 1], 0);
    doc.line(x0, Y(v), x0 + cw, Y(v)); doc.setLineDashPattern([], 0);
    doc.setTextColor(...rgb); doc.text(`${label} ${fmtNum(v, 2)}`, x0 + cw - 1, Y(v) - 0.8, { align: 'right' });
  };
  if (lim) { hl(lim.warn_high, [180, 83, 9], true, 'Alerta'); hl(lim.warn_low, [180, 83, 9], true, 'Alerta'); hl(lim.alarm_high, [220, 38, 38], false, 'Alarme'); hl(lim.alarm_low, [220, 38, 38], false, 'Alarme'); }
  // série
  doc.setDrawColor(37, 125, 224); doc.setLineWidth(0.35);
  const step = Math.max(1, Math.floor(pts.length / 400));
  for (let i = step; i < pts.length; i += step) doc.line(X(pts[i - step].t), Y(pts[i - step].v), X(pts[i].t), Y(pts[i].v));
  // tendência (últimos 14 dias, regressão linear)
  const cut = t1 - 14 * 86400000; const rec = pts.filter((p) => p.t >= cut);
  if (rec.length >= 8) {
    const xs = rec.map((p) => (p.t - rec[0].t) / 86400000), ys = rec.map((p) => p.v);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
    const sl = sxx ? sxy / sxx : 0, ic = my - sl * mx;
    doc.setDrawColor(106, 76, 226); doc.setLineWidth(0.5); doc.setLineDashPattern([2, 1.2], 0);
    doc.line(X(rec[0].t), Y(ic), X(t1), Y(ic + sl * xs[xs.length - 1])); doc.setLineDashPattern([], 0);
  }
  doc.setLineWidth(0.2);
  // legenda
  const ly = y0 + ch + 8; doc.setFontSize(7);
  const leg: [string, [number, number, number]][] = [['Medição', [37, 125, 224]], ['Tendência 14 d', [106, 76, 226]], ['Limite de alerta', [180, 83, 9]], ['Limite de alarme', [220, 38, 38]]];
  let lx = x0; for (const [l, c] of leg) { doc.setFillColor(...c); doc.rect(lx, ly - 2, 4, 1.2, 'F'); doc.setTextColor(71, 85, 105); doc.text(l, lx + 5.5, ly - 0.8); lx += 32; }
  ctx.y += h + 10;
}

async function base(title: string, demo: boolean) {
  const settings = await api.get('/settings');
  const user = JSON.parse(localStorage.getItem('cmms_user') || '{}');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }) as Doc;
  doc.setProperties({ title, creator: 'Manutenção Inteligente — CMMS' });
  return { doc, y: 20, settings, color: hex(settings.primary_color || '#1e3a5f'), demo, title, userName: user.name ?? '—' } as Ctx;
}

function signatureBlock(ctx: Ctx, name?: string | null, sig?: string | null, when?: string | null, role = 'Responsável técnico') {
  ensure(ctx, 34);
  ctx.y += 4;
  if (sig) { try { ctx.doc.addImage(sig, 'PNG', M, ctx.y, 50, 16); } catch { /* */ } }
  ctx.doc.setDrawColor(100, 116, 139); ctx.doc.line(M, ctx.y + 18, M + 70, ctx.y + 18);
  ctx.doc.setFontSize(8.5); ctx.doc.setTextColor(30, 41, 59); ctx.doc.setFont('helvetica', 'bold'); ctx.doc.text(name || '_______________________', M, ctx.y + 22);
  ctx.doc.setFont('helvetica', 'normal'); ctx.doc.setTextColor(100, 116, 139); ctx.doc.text(`${role}${when ? ' · ' + fmtDateTime(when) : ''}`, M, ctx.y + 26);
  ctx.y += 30;
}

// ------------------------------------------------------------------ relatórios

export async function inspectionReport(id: number) {
  const i = await api.get(`/inspections/${id}`);
  const eq = await api.get(`/equipment/${i.equipment_id}`);
  const ctx = await base('Relatório de Inspeção Técnica', !!i.is_demo || !!eq.is_demo);
  header(ctx, `${eq.tag} — ${eq.name}`);
  section(ctx, 'Identificação do equipamento');
  kv(ctx, [['TAG', eq.tag], ['Patrimônio', eq.asset_code], ['Equipamento', eq.name], ['Categoria', eq.category], ['Fabricante / modelo', `${eq.manufacturer ?? '—'} ${eq.model ?? ''}`], ['Nº de série', eq.serial_number], ['Setor', eq.sector], ['Localização', eq.location]]);
  section(ctx, 'Dados da inspeção');
  kv(ctx, [['Data da inspeção', fmtDateTime(i.performed_at)], ['Responsável', i.inspector_name], ['Condição encontrada', CONDITION[i.condition]?.label], ['Nº de fotografias', i.photos.length]]);
  paragraph(ctx, 'Condições encontradas', i.summary);
  paragraph(ctx, 'Anomalias identificadas', i.findings);
  if (i.checklist.length) { section(ctx, 'Checklist'); table(ctx, ['Item verificado', 'Resultado', 'Observação'], i.checklist.map((c: any) => [c.item, c.status === 'ok' ? 'Conforme' : c.status === 'nok' ? 'NÃO CONFORME' : 'N/A', c.note ?? '']),
    { didParseCell: (d: any) => { if (d.section === 'body' && d.column.index === 1 && d.cell.raw === 'NÃO CONFORME') { d.cell.styles.textColor = [220, 38, 38]; d.cell.styles.fontStyle = 'bold'; } } }); }
  if (i.readings.length) { section(ctx, 'Dados coletados'); table(ctx, ['Variável', 'Valor', 'Unidade'], i.readings.map((r: any) => [VARIABLES[r.variable]?.label ?? r.variable, fmtNum(r.value, 2), VARIABLES[r.variable]?.unit ?? ''])); }
  section(ctx, 'Recomendações');
  paragraph(ctx, 'Recomendações', i.recommendations || 'Sem recomendações registradas.');
  await photos(ctx, i.photos.map((p: any) => ({ ...p, tag: eq.tag })));
  signatureBlock(ctx, i.inspector_name, null, i.performed_at, 'Inspetor responsável');
  footer(ctx);
  return ctx.doc;
}

export async function maintenanceReport(id: number) {
  const w = await api.get(`/work-orders/${id}`);
  const eq = await api.get(`/equipment/${w.equipment_id}`);
  const ctx = await base('Relatório de Manutenção', !!w.is_demo || !!eq.is_demo);
  header(ctx, `${w.number} · ${eq.tag} — ${eq.name}`);
  section(ctx, 'Dados do equipamento');
  kv(ctx, [['TAG', eq.tag], ['Patrimônio', eq.asset_code], ['Equipamento', eq.name], ['Fabricante / modelo', `${eq.manufacturer ?? '—'} ${eq.model ?? ''}`], ['Setor', eq.sector], ['Localização', eq.location], ['Potência', eq.power_kw ? `${eq.power_kw} kW` : '—'], ['Horas de operação', `${fmtNum(eq.operating_hours, 0)} h`]]);
  section(ctx, 'Ordem de serviço');
  kv(ctx, [['Número', w.number], ['Status', WO_STATUS[w.status]?.label], ['Tipo de manutenção', WO_TYPE[w.type]], ['Prioridade', PRIORITY[w.priority]?.label], ['Abertura', fmtDateTime(w.opened_at)], ['Data prevista', fmtDateTime(w.due_at)],
    ['Início', fmtDateTime(w.started_at)], ['Conclusão', fmtDateTime(w.completed_at)], ['Técnico responsável', w.assigned_name], ['Aprovada por', w.approved_by_name]]);
  paragraph(ctx, 'Descrição da intervenção / problema', w.description);
  paragraph(ctx, 'Diagnóstico', w.diagnosis);
  paragraph(ctx, 'Procedimentos realizados', w.procedures);
  if (w.checklist.length) { section(ctx, 'Checklist executado'); table(ctx, ['Atividade', 'Situação'], w.checklist.map((c: any) => [c.item, c.done ? 'Executado' : 'Pendente'])); }
  section(ctx, 'Peças substituídas');
  if (w.parts.length) table(ctx, ['Peça', 'Código', 'Qtd', 'Custo unit.', 'Total'], w.parts.map((p: any) => [p.name, p.code ?? '', fmtNum(p.qty, 2), fmtMoney(p.unit_cost), fmtMoney(p.qty * p.unit_cost)]));
  else paragraph(ctx, 'Peças', 'Nenhuma peça substituída.');
  section(ctx, 'Tempo de execução e custos');
  kv(ctx, [['Tempo de execução', w.labor_hours != null ? `${fmtNum(w.labor_hours, 2)} h` : '—'], ['Tempo de parada', w.downtime_hours != null ? `${fmtNum(w.downtime_hours, 2)} h` : '—'], ['Mão de obra', fmtMoney(w.labor_cost)], ['Peças', fmtMoney(w.parts_cost)], ['Custo total', fmtMoney(w.total_cost)], ['Registrada como falha', w.is_failure ? 'Sim' : 'Não']]);
  paragraph(ctx, 'Observações técnicas', w.notes);
  const linked = w.documents.filter((d: any) => d.work_order_id === w.id);
  if (linked.length) { section(ctx, 'Documentos relacionados'); table(ctx, ['Documento', 'Tipo'], linked.map((d: any) => [d.title, DOC_TYPE[d.doc_type] ?? d.doc_type])); }
  const ph = w.photos.map((p: any) => ({ ...p, tag: eq.tag }));
  await photos(ctx, ph.filter((p: any) => p.phase === 'antes'), 'Fotografias — antes da intervenção');
  await photos(ctx, ph.filter((p: any) => p.phase === 'depois'), 'Fotografias — depois da intervenção');
  await photos(ctx, ph.filter((p: any) => p.phase === 'geral'), 'Outras fotografias');
  section(ctx, 'Responsável técnico');
  signatureBlock(ctx, w.signed_by_name ?? w.assigned_name, w.signature_data, w.signed_at, w.signature_data ? 'Assinatura digital' : w.signed_at ? 'Confirmação do responsável' : 'Responsável técnico');
  footer(ctx);
  return ctx.doc;
}

export async function conditionReport(equipmentId: number, days: number) {
  const eq = await api.get(`/equipment/${equipmentId}`);
  const r = await api.get(`/reports/condition/${equipmentId}?days=${days}`);
  const ctx = await base('Relatório de Condição Operacional', !!eq.is_demo);
  header(ctx, `${eq.tag} — ${eq.name} · últimos ${days} dias`);
  section(ctx, 'Avaliação da condição do equipamento');
  kv(ctx, [['Condição geral', CONDITION[r.analysis.condition]?.label], ['Data da análise', fmtDateTime(r.analysis.analyzedAt)], ['Método', r.analysis.method], ['Status', eq.status]], 2);
  paragraph(ctx, 'Nota metodológica', 'Avaliação baseada em regras determinísticas (limites configurados, média móvel de 5 leituras, regressão linear dos últimos 14 dias com R² ≥ 0,5 e desvio em relação ao histórico). Não se trata de previsão por inteligência artificial. Variáveis com menos de 8 medições são classificadas como inconclusivas.');
  section(ctx, 'Indicadores monitorados');
  table(ctx, ['Variável', 'Última', 'Média', 'Mín.', 'Máx.', 'Méd. móvel', 'Tend./dia', 'R²', 'Condição'], r.analysis.variables.map((v: any) => [
    `${v.label} (${v.unit})`, fmtNum(v.stats.last, 2), fmtNum(v.stats.mean, 2), fmtNum(v.stats.min, 2), fmtNum(v.stats.max, 2), fmtNum(v.stats.movingAvg, 2), fmtNum(v.stats.slopePerDay, 3), fmtNum(v.stats.r2, 2), CONDITION[v.condition]?.label]),
    { didParseCell: (d: any) => { if (d.section === 'body' && d.column.index === 8) { const c = { Crítico: [220, 38, 38], Alerta: [234, 88, 12], Atenção: [180, 83, 9], Normal: [22, 163, 74] }[d.cell.raw as string]; if (c) { d.cell.styles.textColor = c; d.cell.styles.fontStyle = 'bold'; } } } });
  section(ctx, 'Limites de operação');
  table(ctx, ['Variável', 'Alarme mín.', 'Alerta mín.', 'Alerta máx.', 'Alarme máx.'], r.analysis.variables.filter((v: any) => v.limits).map((v: any) => [`${v.label} (${v.unit})`, fmtNum(v.limits.alarm_low, 2), fmtNum(v.limits.warn_low, 2), fmtNum(v.limits.warn_high, 2), fmtNum(v.limits.alarm_high, 2)]));
  section(ctx, 'Gráficos históricos e tendências');
  for (const v of r.analysis.variables.filter((x: any) => x.stats.count > 0)) {
    const pts = r.series.filter((s: any) => s.variable === v.variable).map((s: any) => ({ t: new Date(s.measured_at).getTime(), v: s.value }));
    lineChart(ctx, v.label, v.unit, pts, v.limits);
  }
  section(ctx, 'Achados e tendências identificadas');
  const findings = r.analysis.variables.flatMap((v: any) => [...v.findings.map((f: any) => [v.label, SEVERITY[f.severity]?.label, f.message]), ...v.notes.map((n: string) => [v.label, 'Observação', n])]);
  if (findings.length) table(ctx, ['Variável', 'Classificação', 'Descrição'], findings, { columnStyles: { 2: { cellWidth: 120 } } });
  else paragraph(ctx, 'Achados', 'Nenhuma regra violada no período.');
  section(ctx, 'Alertas identificados no período');
  if (r.alerts.length) table(ctx, ['Data', 'Severidade', 'Origem', 'Mensagem', 'Status'], r.alerts.map((a: any) => [fmtDateTime(a.created_at), SEVERITY[a.severity]?.label, a.source, a.message, a.status]), { columnStyles: { 3: { cellWidth: 90 } } });
  else paragraph(ctx, 'Alertas', 'Nenhum alerta no período.');
  footer(ctx);
  return ctx.doc;
}

export async function managementReport(f: { from: string; to: string; sector?: string; equipmentId?: number | ''; type?: string }) {
  const r = await api.get(`/reports/management?from=${f.from}&to=${f.to}${f.sector ? `&sector=${encodeURIComponent(f.sector)}` : ''}${f.equipmentId ? `&equipmentId=${f.equipmentId}` : ''}${f.type ? `&type=${f.type}` : ''}`);
  const k = r.kpis;
  const ctx = await base('Relatório Gerencial de Manutenção', true);
  ctx.demo = (await api.get('/equipment')).some((e: any) => e.is_demo);
  header(ctx, `Período: ${fmtDate(f.from)} a ${fmtDate(f.to)}${f.sector ? ` · Setor: ${f.sector}` : ''}${f.type ? ` · Tipo: ${WO_TYPE[f.type]}` : ''}`);
  section(ctx, 'Indicadores de desempenho');
  const cards: [string, string][] = [['Disponibilidade', k.availability != null ? `${fmtNum(k.availability, 2)}%` : '—'], ['MTBF', k.mtbf != null ? `${fmtNum(k.mtbf, 0)} h` : 'n/d'], ['MTTR', k.mttr != null ? `${fmtNum(k.mttr, 1)} h` : 'n/d'],
    ['Manutenções', String(k.orders.total)], ['Concluídas', String(k.orders.done)], ['Custo total', fmtMoney(k.cost)]];
  ensure(ctx, 22);
  const cw = (W - 2 * M - 10) / 6;
  cards.forEach(([l, v], i) => {
    const x = M + i * (cw + 2);
    ctx.doc.setFillColor(241, 245, 249); ctx.doc.roundedRect(x, ctx.y, cw, 18, 1.5, 1.5, 'F');
    ctx.doc.setFontSize(7); ctx.doc.setTextColor(100, 116, 139); ctx.doc.setFont('helvetica', 'normal'); ctx.doc.text(l.toUpperCase(), x + 2, ctx.y + 5);
    ctx.doc.setFontSize(11); ctx.doc.setTextColor(...ctx.color); ctx.doc.setFont('helvetica', 'bold'); ctx.doc.text(v, x + 2, ctx.y + 13);
  });
  ctx.y += 22;
  paragraph(ctx, 'Definições', `Falha = OS corretiva concluída registrada como falha (${k.failures} no período; ${fmtNum(k.downtime, 1)} h de parada). MTTR = horas de parada / nº de falhas. MTBF = (horas do período × nº de equipamentos − paradas) / nº de falhas. Disponibilidade = MTBF / (MTBF + MTTR).${k.failures ? '' : ' Sem falhas registradas no período: MTBF e MTTR não estimáveis.'}`);
  section(ctx, 'Quantidade de manutenções e custos por período');
  table(ctx, ['Mês', 'Corretiva', 'Preventiva', 'Preditiva', 'Inspeção', 'Falhas', 'Custo'], k.months.map((m: any) => [m.label, m.corretiva, m.preventiva, m.preditiva, m.inspecao, m.falhas, fmtMoney(m.custo)]),
    { foot: [['Total', k.byType.corretiva, k.byType.preventiva, k.byType.preditiva, k.byType.inspecao, k.failures, fmtMoney(k.cost)]], footStyles: { fillColor: [226, 232, 240], textColor: [30, 41, 59], fontStyle: 'bold' } });
  // barras de custo mensal
  const maxC = Math.max(1, ...k.months.map((m: any) => m.custo));
  ensure(ctx, 46);
  ctx.doc.setFontSize(8.5); ctx.doc.setFont('helvetica', 'bold'); ctx.doc.setTextColor(30, 41, 59); ctx.doc.text('Custo de manutenção por mês (R$)', M, ctx.y + 2);
  const bw = (W - 2 * M) / k.months.length;
  k.months.forEach((m: any, i: number) => {
    const bh = (m.custo / maxC) * 30, x = M + i * bw + bw * 0.2, yb = ctx.y + 36;
    ctx.doc.setFillColor(37, 125, 224); if (bh > 0) ctx.doc.rect(x, yb - bh, bw * 0.6, bh, 'F');
    ctx.doc.setFontSize(6.5); ctx.doc.setFont('helvetica', 'normal'); ctx.doc.setTextColor(71, 85, 105);
    ctx.doc.text(m.label, x + bw * 0.3, yb + 3.5, { align: 'center' }); if (m.custo) ctx.doc.text(fmtNum(m.custo, 0), x + bw * 0.3, yb - bh - 1, { align: 'center' });
  });
  ctx.y += 44;
  section(ctx, 'Indicadores por equipamento');
  table(ctx, ['TAG', 'Equipamento', 'Setor', 'OS', 'Falhas', 'Parada (h)', 'MTBF (h)', 'MTTR (h)', 'Disp. %', 'Custo'], k.perEquipment.map((e: any) => [e.tag, e.name, e.sector ?? '', e.orders, e.failures, fmtNum(e.downtime, 1), e.mtbf != null ? fmtNum(e.mtbf, 0) : 'n/d', e.mttr != null ? fmtNum(e.mttr, 1) : 'n/d', fmtNum(e.availability, 2), fmtMoney(e.cost)]),
    { styles: { fontSize: 7, cellPadding: 1.2 }, columnStyles: { 1: { cellWidth: 42 } } });
  section(ctx, 'Equipamentos críticos (alertas ativos de alerta/crítico)');
  if (r.critical.length) table(ctx, ['TAG', 'Equipamento', 'Severidade', 'Mensagem'], r.critical.map((c: any) => [c.tag, c.name, SEVERITY[c.severity]?.label, c.message]), { columnStyles: { 3: { cellWidth: 95 } } });
  else paragraph(ctx, 'Críticos', 'Nenhum equipamento com alertas de severidade alerta/crítico.');
  footer(ctx);
  return ctx.doc;
}

export async function preventiveReport() {
  const plans = await api.get('/plans');
  const ctx = await base('Relatório de Planos Preventivos', plans.some((p: any) => p.is_demo));
  header(ctx, `${plans.length} plano(s) cadastrado(s)`);
  table(ctx, ['TAG', 'Plano', 'Periodicidade', 'Próximo', 'Situação', 'Responsável'], plans.map((p: any) => [p.tag, p.title, `${p.frequency_value} ${FREQ[p.frequency_type]}`,
    p.frequency_type === 'horas' ? `${fmtNum(p.next_due_hours, 0)} h` : fmtDate(p.next_due_at), { em_dia: 'Em dia', proxima: 'Próxima', vencida: 'ATRASADA' }[p.state as string], p.responsible_name ?? '']));
  footer(ctx);
  return ctx.doc;
}
