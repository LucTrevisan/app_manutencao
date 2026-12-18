/*
 * Testes ponta a ponta dos fluxos principais (critérios de aceitação).
 * Requer o servidor rodando com a base demonstrativa recém-criada (npm run seed).
 *   E2E_BASE_URL  (padrão http://localhost:3001)
 *   E2E_CHANNEL   canal do navegador, ex.: msedge ou chrome (padrão: Chromium do Playwright)
 *   E2E_SHOTS     pasta das capturas de tela (padrão e2e/artifacts)
 */
const { chromium } = require('playwright');
const path = require('path');
const SHOTS = process.env.E2E_SHOTS || path.join(__dirname, 'artifacts');
require('fs').mkdirSync(SHOTS, { recursive: true });
const B = process.env.E2E_BASE_URL || 'http://localhost:3001';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`); };

(async () => {
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined, headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera'], locale: process.env.E2E_LOCALE || undefined, timezoneId: process.env.E2E_TZ || undefined });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: false });
  const step = async (name, fn) => { try { await fn(); } catch (e) { ok(name, false, '→ ' + e.message.split('\n')[0]); await shot('ERR-' + name.replace(/\W+/g, '_')); } };

  await step('login', async () => {
    await page.goto(B + '/login');
    await page.getByRole('button', { name: 'Administrador' }).click();
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForSelector('text=Painel de controle', { timeout: 15000 });
    await page.waitForSelector('text=MTBF');
    await page.waitForTimeout(1500);
    await shot('01-dashboard');
    ok('12 dashboard indicadores', await page.isVisible('text=Disponibilidade'));
  });

  await step('1 cadastrar equipamento', async () => {
    await page.goto(B + '/equipamentos/novo');
    await page.getByLabel('Código patrimonial').fill('PAT-E2E-01');
    await page.getByLabel('TAG industrial').fill('MOT-E2E');
    await page.getByLabel('Nome do equipamento').fill('Motor de teste E2E');
    await page.getByLabel('Categoria').fill('Motor elétrico');
    await page.getByLabel('Potência (kW)').fill('15');
    await page.getByLabel('Tensão (V)').fill('380');
    await page.getByLabel('Corrente nominal (A)').fill('28');
    await page.getByLabel('Temperatura normal de operação (°C)').fill('60');
    await page.getByLabel('Vibração de referência (mm/s)').fill('1.8');
    await page.getByRole('button', { name: 'Salvar' }).first().click();
    await page.waitForURL(/\/equipamentos\/\d+$/, { timeout: 10000 });
    await page.waitForSelector('text=MOT-E2E');
    ok('1 cadastrar equipamento', true, page.url());
    await shot('02-equipamento');
  });
  const eqUrl = page.url();
  const eqId = eqUrl.split('/').pop();

  await step('2 fotografar com câmera', async () => {
    await page.getByRole('tab', { name: /Fotografias/ }).click();
    await page.getByRole('button', { name: 'Fotografar' }).click();
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: 'Capturar foto' }).click();
    await page.waitForSelector('text=Registrar evidência fotográfica');
    // marca uma região
    const img = page.locator('[role=dialog] img[alt="Fotografia"]');
    const bb = await img.boundingBox();
    await page.mouse.move(bb.x + bb.width * 0.3, bb.y + bb.height * 0.3); await page.mouse.down();
    await page.mouse.move(bb.x + bb.width * 0.55, bb.y + bb.height * 0.6, { steps: 5 }); await page.mouse.up();
    await page.getByLabel('Descrição da região').fill('Trinca na carcaça');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    await page.getByLabel('Categoria').selectOption('componente_danificado');
    await page.getByLabel('Descrição da imagem').fill('Componente danificado (teste)');
    await shot('03-foto-anotada');
    await page.getByRole('button', { name: 'Salvar fotografia' }).click();
    await page.waitForSelector('text=Componente danificado (teste)', { timeout: 10000 });
    ok('2 fotografar com câmera', true);
  });

  await step('3 inspeção técnica', async () => {
    await page.goto(B + `/inspecoes/nova?equipamento=${eqId}`);
    await page.waitForSelector('text=Nova inspeção técnica');
    await page.getByRole('radio', { name: /Não conforme/ }).nth(2).click();
    await page.getByLabel('Observação').fill('Gotejamento de óleo no mancal');
    await page.getByLabel('Temperatura (°C)').fill('64,5');
    await page.getByLabel('Vibração (mm/s)').fill('2.2');
    await page.getByRole('button', { name: 'Fotografar' }).click();
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Capturar foto' }).click();
    await page.getByLabel('Descrição da imagem').fill('Vazamento no mancal');
    await page.getByLabel('Categoria').selectOption('vazamento');
    await page.getByRole('button', { name: 'Salvar fotografia' }).click();
    await page.waitForSelector('text=Vazamento no mancal');
    await page.getByRole('radio', { name: 'Alerta' }).click();
    await page.getByLabel(/Condições encontradas/).fill('Vazamento de óleo no mancal LA, vibração levemente elevada.');
    await page.getByLabel('Recomendações').fill('Substituir retentor e monitorar vibração.');
    await page.getByRole('button', { name: 'Registrar inspeção' }).first().click();
    await page.waitForSelector('text=Inspeção registrada', { timeout: 10000 });
    await shot('04-inspecao');
    ok('3 inspeção técnica', true);
  });

  await step('4 registrar variáveis', async () => {
    await page.goto(eqUrl);
    await page.getByRole('tab', { name: 'Monitoramento' }).click();
    await page.getByRole('button', { name: 'Registrar medição' }).click();
    await page.getByLabel('Temperatura (°C)').fill('85');
    await page.getByLabel('Corrente elétrica (A)').fill('27');
    await page.getByRole('button', { name: 'Registrar', exact: true }).click();
    await page.waitForSelector('text=medição(ões) registrada(s)', { timeout: 10000 });
    await page.waitForTimeout(1500);
    ok('4 registrar variáveis', true);
  });

  await step('8 regras de análise (anomalia)', async () => {
    await page.reload(); await page.getByRole('tab', { name: 'Monitoramento' }).click();
    await page.waitForSelector('text=Avaliação da variável');
    const txt = await page.textContent('main');
    ok('8 anomalia detectada no novo equipamento (temperatura 85 > alarme 78)', /acima do limite de alarme/.test(txt));
    ok('8 inconclusivo com poucos dados', /inconclusiva|insuficientes/i.test(txt));
    await page.goto(B + '/monitoramento?equipamento=1');
    await page.waitForSelector('text=Avaliação da variável');
    await page.waitForTimeout(1500);
    const t2 = await page.textContent('main');
    ok('8 tendência MOT-101', /aumento progressivo/.test(t2));
    await shot('05-monitoramento');
  });

  let woUrl;
  await step('5 criar OS e concluir com assinatura', async () => {
    await page.goto(eqUrl);
    await page.getByRole('button', { name: 'Abrir OS' }).first().click();
    await page.getByLabel(/Descrição do problema/).fill('Substituir retentor do mancal LA com vazamento.');
    await page.getByLabel('Prioridade').selectOption('alta');
    await page.getByRole('button', { name: 'Abrir OS' }).last().click();
    await page.waitForURL(/\/os\/\d+/, { timeout: 10000 });
    woUrl = page.url();
    await page.getByRole('button', { name: 'Iniciar execução' }).click();
    await page.waitForSelector('text=Status: Em execução');
    await page.getByRole('button', { name: 'Finalizar OS' }).click();
    await page.getByLabel('Diagnóstico').fill('Retentor ressecado');
    await page.getByLabel('Procedimentos executados').fill('Substituição do retentor e limpeza do mancal.');
    await page.getByRole('button', { name: 'Adicionar peça' }).click();
    await page.getByLabel('Peça', { exact: true }).fill('Retentor 45x62x8');
    await page.getByLabel('Custo unitário').fill('38.5');
    await page.getByLabel('Tempo de execução (h)').fill('1.5');
    await page.getByLabel(/Tempo de parada/).fill('2');
    await page.getByLabel(/Custo de mão de obra/).fill('142.5');
    await page.locator('canvas[aria-label="Área de assinatura"]').scrollIntoViewIfNeeded();
    const c = await page.locator('canvas[aria-label="Área de assinatura"]').boundingBox();
    await page.mouse.move(c.x + 30, c.y + 100); await page.mouse.down();
    for (let i = 0; i < 12; i++) await page.mouse.move(c.x + 30 + i * 20, c.y + 100 + Math.sin(i) * 30);
    await page.mouse.up();
    await page.getByText('Declaro que os serviços').click();
    await shot('06-concluir-os');
    await page.getByRole('button', { name: 'Concluir OS' }).click();
    await page.waitForSelector('img[alt=Assinatura]', { timeout: 15000 });
    const t = await page.textContent('main');
    ok('5 criar OS e concluir com assinatura', /R\$\s?181,00/.test(t) && (await page.isVisible('img[alt=Assinatura]')), '(status concluída + assinatura + total R$ 181,00)');
    await shot('07-os-concluida');
  });

  await step('6 programar preventiva', async () => {
    await page.goto(B + `/preventiva?equipamento=${eqId}`);
    await page.getByRole('button', { name: 'Novo plano' }).click();
    await page.getByLabel('Título').fill('Inspeção mensal E2E');
    await page.getByLabel('A cada').fill('1');
    await page.getByLabel('Unidade').selectOption('meses');
    await page.getByLabel('Nova atividade').fill('Verificar ruído');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByRole('button', { name: 'Salvar plano' }).click();
    await page.waitForSelector('text=Inspeção mensal E2E');
    await page.getByRole('button', { name: 'Gerar OS' }).first().click();
    await page.waitForURL(/\/os\/\d+/);
    await page.waitForSelector('text=Checklist de atividades', { timeout: 10000 }); ok('6 programar preventiva + gerar OS', true);
  });

  await step('7 histórico', async () => {
    await page.goto(eqUrl);
    await page.getByRole('tab', { name: 'Histórico' }).click();
    await page.waitForSelector('text=OS concluída');
    const t = await page.textContent('main');
    ok('7 histórico de intervenções', /Inspeção/.test(t) && /OS concluída/.test(t));
    await shot('08-historico');
  });

  await step('9 relatório PDF com fotos', async () => {
    const id = woUrl.split('/').pop();
    await page.goto(B + `/relatorios?tipo=manutencao&id=${id}`);
    await page.waitForSelector('iframe[title="Pré-visualização do relatório"]', { timeout: 30000 });
    ok('9a relatório manutenção', true);
    for (const k of ['Relatório gerencial', 'Condição operacional']) {
      await page.getByRole('button', { name: new RegExp(k) }).first().click();
      if (k === 'Condição operacional') await page.getByLabel('Equipamento').selectOption('1');
      await page.getByRole('button', { name: 'Gerar pré-visualização' }).click();
      await page.waitForSelector('iframe[title="Pré-visualização do relatório"]', { timeout: 30000 });
      await page.waitForTimeout(800);
    }
    // relatório de inspeção com fotos: gerar via módulo e medir tamanho
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar PDF' }).click();
    const d = await dl; const p = await d.path(); const sz = require('fs').statSync(p).size;
    ok('9b download PDF', sz > 10000, `${sz} bytes`);
    await shot('09-relatorio');
  });

  await step('9c inspeção PDF com foto', async () => {
    await page.goto(B + '/relatorios?tipo=inspecao');
    await page.getByRole('button', { name: /BCE-202/ }).first().click();
    await page.getByRole('button', { name: 'Gerar pré-visualização' }).click();
    await page.waitForSelector('iframe[title="Pré-visualização do relatório"]', { timeout: 30000 });
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar PDF' }).click();
    const d = await dl; const p = await d.path(); const buf = require('fs').readFileSync(p);
    require('fs').copyFileSync(p, path.join(SHOTS, 'inspecao.pdf'));
    ok('9c PDF inspeção contém imagem', buf.includes(Buffer.from('/Subtype /Image')), `${buf.length} bytes`);
  });

  await step('10/11 QR + 3D', async () => {
    await page.goto(B + '/ra');
    await page.getByLabel('TAG ou código').fill('BCE-201');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await page.waitForURL(/equipamento=\d+/);
    await page.waitForSelector('text=Modelo 3D ilustrativo gerado', { timeout: 30000 });
    await page.waitForTimeout(2500);
    ok('10 consulta por TAG/QR', true);
    await shot('10-3d');
    const cv = await page.locator('canvas[aria-label^="Modelo 3D"]').boundingBox();
    await page.mouse.click(cv.x + cv.width / 2, cv.y + cv.height * 0.55);
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Vista explodida' }).click();
    await page.getByRole('button', { name: 'Iniciar passo a passo' }).click();
    await page.getByRole('button', { name: 'Próximo' }).click();
    await page.waitForTimeout(1500);
    await shot('11-3d-explodida');
    ok('11 visualização 3D com passos', await page.isVisible('text=Passo 2'));
  });

  await step('10b QR scanner camera', async () => {
    await page.goto(B + '/ra');
    await page.waitForTimeout(2000);
    ok('10b leitor QR abre câmera', await page.isVisible('video'));
  });

  await step('permissões visualizador', async () => {
    await ctx.clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.goto(B + '/login');
    await page.getByRole('button', { name: 'Visualizador' }).click();
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForSelector('text=Painel de controle');
    await page.goto(B + '/equipamentos');
    await page.waitForSelector('text=MOT-101');
    ok('visualizador sem botão Novo equipamento', !(await page.isVisible('text=Novo equipamento')));
  });

  await step('mobile + tema escuro', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(B + '/');
    await page.getByRole('button', { name: 'Tema escuro' }).click();
    await page.waitForTimeout(1500);
    await shot('12-mobile-dark');
    ok('mobile/dark', true);
  });

  console.log(results.join('\n'));
  console.log('\nERROS DE CONSOLE/PÁGINA:\n' + ([...new Set(errors)].join('\n') || '(nenhum)'));
  await browser.close();
  const failed = results.filter((r) => r.startsWith('FAIL')).length;
  const expected = 19;
  if (failed || errors.length || results.length < expected) {
    if (process.env.GITHUB_ACTIONS) {
      // Anotações aparecem no resumo da execução no GitHub
      const esc = (t) => String(t).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
      for (const r of results.filter((x) => x.startsWith('FAIL'))) console.log('::error title=E2E::' + esc(r));
      for (const e of [...new Set(errors)].slice(0, 20)) console.log('::error title=E2E console::' + esc(e));
    }
    console.error(`\nE2E FALHOU: ${failed} falha(s), ${errors.length} erro(s) de console, ${results.length}/${expected} verificações executadas.`);
    process.exit(1);
  }
  console.log(`\nE2E OK: ${results.length} verificações.`);
})().catch((e) => { console.error(e); process.exit(1); });
