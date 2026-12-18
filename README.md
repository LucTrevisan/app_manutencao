# Plataforma Inteligente de Gestão da Manutenção Industrial

CMMS web com monitoramento preditivo (IoT/MQTT), inspeções com fotos, ordens de serviço, preventivas, relatórios em PDF e visualização 3D / Realidade Aumentada.

> **Dados demonstrativos fictícios.** Equipamentos, medições, OS, fotos e documentos da base inicial são fictícios e estão identificados como tal na interface e nos relatórios. As fotos de demonstração são ilustrações vetoriais marcadas como "IMAGEM ILUSTRATIVA FICTÍCIA".

## Requisitos

- Node.js 20 ou superior (testado no 22)
- Nenhum banco precisa ser instalado: por padrão o servidor usa PostgreSQL embarcado (PGlite). Para usar um PostgreSQL próprio, defina `DATABASE_URL`.

## Como executar

```bash
npm install

# Desenvolvimento: API em http://localhost:3001 e interface em http://localhost:5173
npm run dev

# Produção: compila a interface e a API passa a servir tudo em http://localhost:3001
npm run build
npm start
```

Na primeira execução o banco é criado e populado automaticamente. Para recriar a base de demonstração, com o servidor parado:

```bash
npm run seed
```

Para simular um ESP32 enviando telemetria por MQTT:

```bash
npm run simulate:esp32
```

### Usuários de demonstração

Todos usam a senha **`Demo@2026`**:

| E-mail | Perfil |
|---|---|
| admin@cmms.demo | Administrador |
| gestor@cmms.demo | Gestor |
| engenheiro@cmms.demo | Engenheiro |
| tecnico@cmms.demo | Técnico |
| inspetor@cmms.demo | Inspetor |
| visualizador@cmms.demo | Visualizador (somente leitura) |

A matriz de permissões por perfil pode ser consultada em *Usuários e perfis*.

## Publicação na internet (Render)

O GitHub Pages não serve para este sistema: ele só hospeda arquivos estáticos e a aplicação precisa do servidor Node (API, login, banco, uploads). O repositório inclui um blueprint do Render ([render.yaml](render.yaml)):

1. Crie uma conta em https://render.com e conecte sua conta do GitHub.
2. Clique em **New → Blueprint** e escolha este repositório. O Render lê o `render.yaml`.
3. Os campos `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD` e `DATABASE_URL` são opcionais e podem ficar em branco.
4. Clique em **Apply**. O build leva alguns minutos, e o endereço `https://app-manutencao-xxxx.onrender.com` aparece no painel.

Observações sobre o plano gratuito:
- O serviço hiberna após cerca de 15 minutos sem acesso, e o primeiro acesso seguinte demora perto de 1 minuto.
- O disco é temporário: sem `DATABASE_URL`, os dados voltam à base demonstrativa a cada implantação ou reinício. Para guardar os dados, crie um PostgreSQL (no Render: **New → Postgres**) e cole a *Internal Database URL* em `DATABASE_URL`. As fotos e os documentos enviados também ficam no disco do serviço; para mantê-los, é preciso um disco persistente (plano pago).
- O Render só expõe a porta HTTP, por isso o broker MQTT embarcado fica desligado. Os dispositivos enviam por `POST /api/iot/ingest/{TAG}`, usando a `DEVICE_KEY` gerada pelo Render (aba *Environment*), ou por um broker MQTT externo configurado em `MQTT_URL`.
- Com HTTPS, a câmera e a realidade aumentada funcionam no celular.

Depois de publicar, desative o GitHub Pages em **Settings → Pages**: ele só mostra este README.

## Configuração (`server/.env`)

Copie `server/.env.example` para `server/.env` e ajuste:

| Variável | Uso |
|---|---|
| `PORT` | Porta da API (padrão 3001) |
| `JWT_SECRET` | Segredo dos tokens. **Troque em produção.** |
| `JWT_EXPIRES_IN` | Validade da sessão (ex.: `12h`) |
| `DATABASE_URL` | PostgreSQL externo. Se vazio, usa o PGlite em `DATA_DIR` |
| `DATA_DIR`, `UPLOAD_DIR` | Pastas do banco embarcado e dos arquivos enviados |
| `MQTT_EMBEDDED` | `true` sobe um broker MQTT embarcado (TCP `MQTT_PORT`, WebSocket `MQTT_WS_PORT`) |
| `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD` | Broker MQTT externo (ex.: `mqtt://broker:1883`) |
| `MQTT_TOPIC_PREFIX` | Prefixo dos tópicos (padrão `cmms`) |
| `CORS_ORIGIN` | Origem permitida em produção |
| `DEVICE_KEY` | Chave dos dispositivos para ingestão HTTP. **Troque em produção.** |

## Módulos

- **Dashboard:** disponibilidade, MTBF, MTTR, custos, OS abertas e concluídas, preventivas pendentes, gráficos de ocorrências e falhas, distribuição por tipo de manutenção, equipamentos que exigem intervenção e calendário.
- **Equipamentos:** cadastro completo (identificação, dados técnicos e documentação), etiqueta com QR Code, histórico unificado e abas de monitoramento, fotos, documentos, planos e OS. Um equipamento com histórico não pode ser excluído, apenas desativado, para preservar a rastreabilidade.
- **Inspeções:** fotos pela câmera do dispositivo ou por upload, com data, hora, técnico e TAG gravados na imagem. Permitem marcar regiões com problema, comparar antes e depois e montar uma galeria por equipamento.
- **Preventiva:** planos por dias, semanas, meses ou horas de operação, com checklist, materiais, ferramentas e critérios de aceitação. Alertas automáticos de vencimento próximo, plano vencido e inspeção pendente; geração de OS a partir do plano.
- **Monitoramento preditivo:** cobre temperatura, vibração, corrente, tensão, rotação, pressão, umidade e horas. Dados entram por lançamento manual, importação CSV, MQTT ou HTTP, e os limites são configuráveis por equipamento.
- **Ordens de serviço:** fluxo Aberta → Aguardando aprovação → Em execução → Aguardando peças → Concluída/Cancelada. A conclusão exige assinatura digital ou confirmação do responsável; peças, horas e custos alimentam os indicadores.
- **Relatórios PDF:** inspeção, manutenção, condição operacional, gerencial e preventivas, com logotipo e dados da empresa (em *Configurações*), fotos com legenda, data e TAG, prévia, impressão e compartilhamento.
- **QR Code · 3D · RA:** identificação por QR ou TAG, modelo 3D com dados sobrepostos, destaque de componentes, vista explodida, procedimentos passo a passo e importação de GLB/GLTF.
- **Documentos:** manuais, desenhos, normas e laudos vinculados a equipamentos e OS.
- **Auditoria:** registro de quem alterou o quê e quando.
- **Offline / PWA:** o app é instalável. Sem conexão, lançamentos, inspeções e fotos ficam em fila no dispositivo e são sincronizados quando a rede volta.

## Análise preditiva: o que ela faz e o que não faz

A análise é **baseada em regras**, não em inteligência artificial. Ela aplica:

1. **Limites:** atenção e alarme, superior e inferior.
2. **Média móvel:** janela de 5 leituras.
3. **Tendência:** regressão linear dos últimos 14 dias. Só é considerada com R² ≥ 0,5, e então projeta quando a variável atingirá os limites.
4. **Desvio do histórico:** z-score das leituras recentes em relação à linha de base.
5. **Instabilidade:** aumento da variabilidade.

Com menos de **8 medições** de uma variável, o resultado é declarado **inconclusivo**: nenhuma tendência ou previsão é apresentada.

A arquitetura está pronta para modelos de aprendizado de máquina. Basta implementar a interface `Analyzer` em `server/src/services/analytics.ts` e registrá-la em `ANALYZERS`; a agregação de condição e alertas não muda.

## Integração IoT / ESP32

O ESP32 pode enviar dados de duas formas.

**MQTT**, pelo broker embarcado na porta 1883 ou por um broker externo:

- `cmms/{TAG}/telemetry` com JSON: `{"temperatura":61.2,"vibracao":2.1,"corrente":18.4,"ts":"2026-12-17T10:00:00Z"}` (`ts` é opcional)
- `cmms/{TAG}/{variavel}` com valor numérico: `61.2`

**HTTP:**

- `POST /api/iot/ingest/{TAG}`, com cabeçalho `X-Device-Key: <DEVICE_KEY>` e o mesmo JSON no corpo.

Há um firmware de exemplo em [docs/esp32/esp32_telemetria.ino](docs/esp32/esp32_telemetria.ino). As funções de leitura são placeholders e devem ser substituídas pelos seus sensores.

### Importação CSV

Dois formatos são aceitos, com separador `;` ou `,` e datas no formato brasileiro ou ISO:

- Largo: `data;temperatura;vibracao;corrente`
- Longo: `data;variavel;valor`

Linhas inválidas são relatadas individualmente.

## Realidade Aumentada: limitações

- **RA** (WebXR `immersive-ar`) exige **HTTPS** e funciona principalmente no **Chrome para Android** com ARCore. O suporte no iPhone/Safari é limitado ou inexistente. Quando a RA não está disponível, a tela mostra a visualização 3D interativa, com o mesmo conteúdo.
- **Câmera** para fotos e leitura de QR também exige HTTPS no celular. `localhost` funciona apenas no próprio computador. Para testar no celular, publique atrás de HTTPS (proxy reverso com certificado ou um túnel, como Cloudflare Tunnel ou ngrok).
- **Modelos 3D:** os modelos padrão são **ilustrativos**, gerados por código (motor, bomba, compressor, redutor, ventilador, esteira). Para um modelo fiel, importe o GLB/GLTF do fabricante na própria tela 3D.

## Arquitetura

```
client/   React 19 + TypeScript + Vite + Tailwind 4 (PWA)
          Recharts · jsPDF · Babylon.js (3D/WebXR) · idb-keyval (fila offline)
server/   Node.js + Express 5 + TypeScript (tsx) · Zod · JWT · multer
          PostgreSQL (pg) ou PGlite embarcado · MQTT (Aedes + mqtt.js) · SSE para atualizações em tempo real
docs/     Firmware de exemplo ESP32
```

- API REST em `/api/*`.
- Arquivos enviados em `/uploads/*`, servidos com política de segurança restritiva.
- Eventos em tempo real em `/api/events` (SSE).
- Alertas de preventiva recalculados a cada 15 minutos.

## Testes

O GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) roda, a cada push e pull request, a verificação de tipos, o build, um smoke test da API e os testes ponta a ponta. Capturas de tela e PDFs gerados ficam disponíveis como artefato da execução.

Para rodar os testes ponta a ponta localmente, com o servidor no ar sobre uma base recém-criada (`npm run seed`):

```bash
npx playwright install chromium   # apenas na primeira vez
npm run test:e2e                  # ou E2E_CHANNEL=msedge / chrome para usar o navegador instalado
```

Os testes cobrem os fluxos principais sobre a build de produção:

- cadastro de equipamento;
- foto pela câmera com marcação de região;
- inspeção;
- lançamento de medições e detecção de anomalia;
- análise inconclusiva com poucos dados e detecção de tendência;
- OS concluída com assinatura;
- plano preventivo e geração de OS;
- histórico;
- relatórios PDF com imagens;
- consulta por TAG/QR;
- 3D com procedimentos;
- restrição do perfil Visualizador;
- layout mobile e tema escuro.
