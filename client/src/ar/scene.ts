/**
 * Cena 3D / RA (Babylon.js + WebXR).
 * Estrutura (conforme boas práticas de WebXR):
 *  A) engine, cena, câmera, luzes e ambiente → render loop iniciado imediatamente
 *  B) modelo (procedural por tipo de equipamento ou GLB/GLTF importado) — try/catch próprio
 *  C) WebXR immersive-ar (hit-test + DOM overlay) — try/catch próprio, falha não afeta o 3D
 */
import {
  AbstractMesh, ArcRotateCamera, Animation, Color3, Color4, CubicEase, DirectionalLight, EasingFunction, Engine, HemisphericLight, HighlightLayer,
  ImportMeshAsync, Mesh, MeshBuilder, PBRMaterial, PointerEventTypes, Quaternion, Scene, StandardMaterial, TransformNode, Vector3,
  WebXRDefaultExperience, WebXRFeatureName, WebXRHitTest, WebXRState,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { AdvancedDynamicTexture, Control, Rectangle, StackPanel, TextBlock } from '@babylonjs/gui';

export interface PartInfo { id: string; label: string; description: string; inspection?: string; explode: Vector3 }
export interface Step { text: string; part?: string; explode?: boolean; detach?: string }
export interface Reading { label: string; value: string; tone: 'normal' | 'atencao' | 'alerta' | 'critico' | 'inconclusivo' }
export interface OverlayData { tag: string; name: string; condition: string; tone: Reading['tone']; readings: Reading[]; alerts: string[] }

const TONE_COLOR: Record<string, Color3> = { normal: Color3.FromHexString('#22c55e'), atencao: Color3.FromHexString('#f59e0b'), alerta: Color3.FromHexString('#f97316'), critico: Color3.FromHexString('#ef4444'), inconclusivo: Color3.FromHexString('#94a3b8') };
const TONE_HEX: Record<string, string> = { normal: '#22c55e', atencao: '#f59e0b', alerta: '#f97316', critico: '#ef4444', inconclusivo: '#94a3b8' };

export class EquipmentScene {
  engine: Engine; scene: Scene; camera: ArcRotateCamera; root: TransformNode;
  parts = new Map<string, { mesh: AbstractMesh; info: PartInfo; base: Vector3 }>();
  highlight: HighlightLayer; xr: WebXRDefaultExperience | null = null;
  private panelMesh: Mesh | null = null; private panelTex: AdvancedDynamicTexture | null = null;
  private markers: Mesh[] = []; private exploded = false; private pulse: string[] = [];
  onPick: (p: PartInfo | null) => void = () => undefined;
  onStatus: (s: string) => void = () => undefined;

  constructor(public canvas: HTMLCanvasElement) {
    // ---- A: base da cena (render loop inicia já) ----
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.86, 0.89, 0.93, 1);
    this.camera = new ArcRotateCamera('cam', -Math.PI / 3, Math.PI / 2.6, 4, new Vector3(0, 0.5, 0), this.scene);
    this.camera.attachControl(canvas, true);
    this.camera.wheelDeltaPercentage = 0.01; this.camera.pinchDeltaPercentage = 0.01; this.camera.lowerRadiusLimit = 0.5; this.camera.upperRadiusLimit = 20;
    new HemisphericLight('hemi', new Vector3(0, 1, 0), this.scene).intensity = 0.7;
    const dl = new DirectionalLight('dir', new Vector3(-0.5, -1, -0.6), this.scene); dl.intensity = 1.6;
    // IBL: sem ambiente, materiais PBR metálicos ficam pretos
    this.scene.createDefaultEnvironment({ createSkybox: false, createGround: true, groundSize: 8, groundColor: new Color3(0.75, 0.78, 0.82) });
    this.highlight = new HighlightLayer('hl', this.scene);
    this.root = new TransformNode('root', this.scene);
    this.engine.runRenderLoop(() => this.scene.render());
    const onResize = () => this.engine.resize();
    window.addEventListener('resize', onResize);
    this.scene.onDisposeObservable.add(() => window.removeEventListener('resize', onResize));
    this.scene.onPointerObservable.add((pi) => {
      if (pi.type !== PointerEventTypes.POINTERTAP) return;
      const m = pi.pickInfo?.pickedMesh;
      const part = m ? this.findPart(m) : null;
      this.select(part?.info.id ?? null);
      this.onPick(part?.info ?? null);
    });
    let t = 0;
    this.scene.onBeforeRenderObservable.add(() => {
      t += this.engine.getDeltaTime() / 1000;
      this.markers.forEach((mk, i) => mk.scaling.setAll(1 + 0.25 * Math.sin(t * 4 + i)));
      const k = 0.5 + 0.5 * Math.sin(t * 5);
      this.highlight.blurHorizontalSize = this.highlight.blurVerticalSize = this.pulse.length ? 0.6 + k : 0.6;
    });
  }

  private findPart(m: AbstractMesh) {
    let n: any = m;
    while (n) { if (n.metadata?.partId) return this.parts.get(n.metadata.partId) ?? null; n = n.parent; }
    return null;
  }

  dispose() { try { this.xr?.baseExperience.exitXRAsync(); } catch { /* */ } this.engine.stopRenderLoop(); this.scene.dispose(); this.engine.dispose(); }

  // ---------- B: modelos ----------
  private clearModel() {
    this.root.getChildMeshes().forEach((m) => m.dispose(false, true));
    this.root.getChildTransformNodes().forEach((n) => n.dispose());
    this.parts.clear(); this.markers.forEach((m) => m.dispose()); this.markers = []; this.highlight.removeAllMeshes(); this.pulse = []; this.exploded = false;
    this.root.position.setAll(0); this.root.scaling.setAll(1); this.root.rotationQuaternion = null; this.root.rotation.setAll(0);
  }

  private mat(name: string, hex: string, metallic = 0.4, roughness = 0.5) {
    const m = new PBRMaterial(name, this.scene); m.albedoColor = Color3.FromHexString(hex); m.metallic = metallic; m.roughness = roughness; return m;
  }

  private addPart(mesh: Mesh, info: PartInfo, material: PBRMaterial) {
    mesh.material = material; mesh.parent = this.root; mesh.metadata = { partId: info.id };
    this.parts.set(info.id, { mesh, info, base: mesh.position.clone() });
    return mesh;
  }

  /** Modelos paramétricos simplificados (ilustrativos) com componentes nomeados. */
  buildProcedural(kind: string) {
    this.clearModel();
    const S = this.scene, B = MeshBuilder;
    const body = this.mat('body', '#2f5d93', 0.3, 0.45), steel = this.mat('steel', '#9aa5b1', 0.85, 0.3), dark = this.mat('dark', '#334155', 0.2, 0.7);
    const yellow = this.mat('yellow', '#eab308', 0.1, 0.6), base = this.mat('base', '#475569', 0.3, 0.6), copper = this.mat('cu', '#b87333', 0.8, 0.35);
    const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const P = (id: string, label: string, description: string, explode: Vector3, inspection?: string): PartInfo => ({ id, label, description, explode, inspection });
    const cylX = (name: string, d: number, h: number, pos: Vector3, tess = 32) => { const m = B.CreateCylinder(name, { diameter: d, height: h, tessellation: tess }, S); m.rotation.z = Math.PI / 2; m.position = pos; return m; };

    const motor = (x0: number, scale = 1, prefix = '') => {
      const g = (n: string) => prefix + n;
      const L = 1.2 * scale, D = 0.7 * scale, y = 0.55 * scale;
      const housing = cylX(g('carcaca'), D, L, V(x0, y, 0));
      for (let i = 0; i < 10; i++) { const fin = B.CreateBox(g('aleta' + i), { width: 0.02 * scale, height: L * 0.9, depth: D * 1.12 }, S); fin.parent = housing; fin.rotation.y = (i / 10) * Math.PI; fin.material = body; }
      this.addPart(housing, P(g('carcaca'), 'Carcaça do motor', 'Carcaça aletada em ferro fundido — dissipação térmica. Verificar limpeza das aletas e temperatura.', V(0, 0.5, 0), 'Termografia da carcaça'), body);
      this.addPart(cylX(g('tampa_d'), D * 0.95, 0.08 * scale, V(x0 + L / 2 + 0.04 * scale, y, 0)), P(g('tampa_d'), 'Tampa dianteira (LA)', 'Aloja o rolamento do lado acoplado.', V(0.5, 0, 0)), dark);
      this.addPart(cylX(g('tampa_t'), D * 0.95, 0.08 * scale, V(x0 - L / 2 - 0.04 * scale, y, 0)), P(g('tampa_t'), 'Tampa traseira (LOA)', 'Aloja o rolamento do lado oposto ao acoplamento.', V(-0.5, 0, 0)), dark);
      const rlA = B.CreateTorus(g('rol_la'), { diameter: 0.28 * scale, thickness: 0.07 * scale, tessellation: 32 }, S); rlA.rotation.z = Math.PI / 2; rlA.position = V(x0 + L / 2 + 0.1 * scale, y, 0);
      this.addPart(rlA, P(g('rol_la'), 'Rolamento lado acoplado', 'Rolamento de esferas 6314 (ilustrativo). Ponto de medição de vibração e temperatura.', V(0.9, 0.2, 0), 'Vibração / temperatura LA'), steel);
      const rlB = B.CreateTorus(g('rol_loa'), { diameter: 0.25 * scale, thickness: 0.06 * scale, tessellation: 32 }, S); rlB.rotation.z = Math.PI / 2; rlB.position = V(x0 - L / 2 - 0.1 * scale, y, 0);
      this.addPart(rlB, P(g('rol_loa'), 'Rolamento lado oposto', 'Relubrificar conforme plano preventivo. Ponto de medição.', V(-0.9, 0.2, 0), 'Vibração / temperatura LOA'), steel);
      this.addPart(cylX(g('eixo'), 0.12 * scale, L + 0.7 * scale, V(x0 + 0.15 * scale, y, 0), 24), P(g('eixo'), 'Eixo', 'Eixo do rotor — verificar empeno e desgaste na chaveta.', V(0, -0.4, 0)), steel);
      this.addPart(cylX(g('ventoinha'), D * 0.8, 0.06 * scale, V(x0 - L / 2 - 0.22 * scale, y, 0), 8), P(g('ventoinha'), 'Ventilador de refrigeração', 'Ventoinha externa. Verificar trincas e acúmulo de sujeira.', V(-1.3, 0, 0)), dark);
      this.addPart(cylX(g('defletora'), D * 1.02, 0.3 * scale, V(x0 - L / 2 - 0.25 * scale, y, 0)), P(g('defletora'), 'Tampa defletora', 'Direciona o ar sobre as aletas. Remover para acessar a ventoinha.', V(-1.8, 0, 0)), body);
      const cx = B.CreateBox(g('caixa'), { width: 0.3 * scale, height: 0.18 * scale, depth: 0.3 * scale }, S); cx.position = V(x0, y + D / 2 + 0.08 * scale, 0);
      this.addPart(cx, P(g('caixa'), 'Caixa de ligação', 'Bornes de alimentação 380 V. Verificar aperto e aquecimento (termografia).', V(0, 0.9, 0), 'Termografia das conexões'), body);
      this.addPart(B.CreateBox(g('pes'), { width: L * 0.9, height: 0.1 * scale, depth: D * 1.1 }, S), P(g('pes'), 'Pés / fixação', 'Verificar chumbadores e pé manco.', V(0, -0.5, 0)), base).position = V(x0, y - D / 2 - 0.02 * scale, 0);
    };

    switch (kind) {
      case 'bomba': {
        motor(-0.9, 0.8, 'm_');
        this.addPart(cylX('acoplamento', 0.3, 0.2, V(-0.05, 0.44, 0)), P('acoplamento', 'Acoplamento', 'Acoplamento elástico. Verificar alinhamento e elemento elástico.', V(0, 0.6, 0.6), 'Alinhamento'), yellow);
        this.addPart(B.CreateBox('mancal', { width: 0.45, height: 0.32, depth: 0.32 }, S), P('mancal', 'Cavalete de mancal', 'Rolamentos da bomba. Principal ponto de vibração.', V(0, 0.6, 0), 'Vibração / temperatura do mancal'), dark).position = V(0.35, 0.44, 0);
        this.addPart(cylX('selo', 0.26, 0.1, V(0.65, 0.44, 0)), P('selo', 'Selo mecânico', 'Vedação do eixo. Verificar vazamentos — nunca operar a seco.', V(0.3, 0.8, 0), 'Vazamento no selo'), copper);
        const vol = B.CreateCylinder('voluta', { diameter: 0.9, height: 0.36, tessellation: 40 }, S); vol.rotation.z = Math.PI / 2; vol.position = V(0.95, 0.55, 0);
        this.addPart(vol, P('voluta', 'Carcaça (voluta)', 'Corpo da bomba. Verificar corrosão, erosão e pressão de recalque.', V(0.8, 0, 0), 'Pressão / corrosão'), body);
        this.addPart(cylX('rotor', 0.62, 0.08, V(1.0, 0.55, 0), 12), P('rotor', 'Rotor', 'Rotor fechado. Desgaste por cavitação reduz pressão e aumenta vibração.', V(1.4, 0.5, 0)), steel);
        const suc = cylX('succao', 0.3, 0.4, V(1.35, 0.55, 0)); this.addPart(suc, P('succao', 'Flange de sucção', 'Entrada axial. Verificar filtro e vedação da junta.', V(1.2, 0, 0), 'Vedação da flange'), steel);
        const rec = B.CreateCylinder('recalque', { diameter: 0.24, height: 0.45 }, S); rec.position = V(0.95, 1.15, 0);
        this.addPart(rec, P('recalque', 'Flange de recalque', 'Saída radial. Ponto de medição de pressão.', V(0, 0.8, 0), 'Pressão de recalque'), steel);
        this.addPart(B.CreateBox('base', { width: 2.9, height: 0.08, depth: 0.9 }, S), P('base', 'Base metálica', 'Base comum motor-bomba.', V(0, -0.4, 0)), base).position = V(0, 0.04, 0);
        break;
      }
      case 'compressor': {
        this.addPart(B.CreateBox('gabinete', { width: 2, height: 1.5, depth: 1 }, S), P('gabinete', 'Gabinete acústico', 'Painéis removíveis para acesso.', V(0, 0, 1.4)), this.mat('gab', '#cbd5e1', 0.1, 0.6)).position = V(0, 0.85, 0);
        (this.parts.get('gabinete')!.mesh.material as PBRMaterial).alpha = 0.25;
        motor(-0.45, 0.7, 'm_');
        this.parts.forEach((p) => { if (p.info.id.startsWith('m_')) p.mesh.position.y += 0.15; p.base.copyFrom(p.mesh.position); });
        const el = B.CreateCylinder('elemento', { diameter: 0.5, height: 0.6 }, S); el.rotation.z = Math.PI / 2; el.position = V(0.55, 0.6, 0);
        this.addPart(el, P('elemento', 'Elemento compressor (parafuso)', 'Par de rotores helicoidais. Temperatura de descarga crítica.', V(0.6, 0.4, 0), 'Temperatura de descarga'), steel);
        const sep = B.CreateCylinder('separador', { diameter: 0.4, height: 0.9 }, S); sep.position = V(0.6, 1.0, -0.25);
        this.addPart(sep, P('separador', 'Separador ar/óleo', 'Reservatório separador. Verificar diferencial de pressão.', V(0.5, 0.8, -0.5), 'Pressão interna'), body);
        this.addPart(B.CreateBox('radiador', { width: 0.08, height: 0.9, depth: 0.8 }, S), P('radiador', 'Radiador de óleo', 'Trocador ar-óleo. Obstrução eleva a temperatura.', V(0.9, 0, 0), 'Limpeza do radiador'), dark).position = V(0.95, 0.85, 0);
        this.addPart(cylX('filtro_ar', 0.3, 0.35, V(-0.2, 1.35, 0.2)), P('filtro_ar', 'Filtro de ar', 'Substituir conforme horímetro.', V(0, 0.8, 0.4)), yellow);
        this.addPart(B.CreateCylinder('filtro_oleo', { diameter: 0.18, height: 0.3 }, S), P('filtro_oleo', 'Filtro de óleo', 'Substituir conforme horímetro.', V(0.3, 0.5, 0.6)), yellow).position = V(0.3, 1.2, 0.3);
        this.addPart(B.CreateBox('painel', { width: 0.5, height: 0.6, depth: 0.12 }, S), P('painel', 'Painel elétrico / controlador', 'Inversor e controlador. Verificar filtros de ventilação.', V(0, 0, 1)), dark).position = V(-0.6, 1.1, 0.5);
        this.addPart(B.CreateBox('base', { width: 2.1, height: 0.1, depth: 1.05 }, S), P('base', 'Base', 'Base com amortecedores.', V(0, -0.4, 0)), base).position = V(0, 0.05, 0);
        break;
      }
      case 'redutor': {
        this.addPart(B.CreateBox('carcaca_red', { width: 1, height: 0.9, depth: 0.7 }, S), P('carcaca_red', 'Carcaça do redutor', 'Carcaça em ferro fundido com óleo ISO VG 220.', V(0, 0, 1)), body).position = V(0, 0.55, 0);
        (this.parts.get('carcaca_red')!.mesh.material as PBRMaterial).alpha = 0.35;
        this.addPart(cylX('eixo_entrada', 0.12, 0.8, V(-0.7, 0.75, 0)), P('eixo_entrada', 'Eixo de entrada', 'Alta rotação — retentor sujeito a vazamento.', V(-0.6, 0, 0), 'Vazamento retentor de entrada'), steel);
        this.addPart(cylX('eixo_saida', 0.2, 0.9, V(0.75, 0.4, 0)), P('eixo_saida', 'Eixo de saída', 'Baixa rotação / alto torque.', V(0.6, 0, 0), 'Vazamento retentor de saída'), steel);
        this.addPart(cylX('pinhao', 0.3, 0.15, V(-0.1, 0.75, 0), 24), P('pinhao', 'Pinhão', 'Engrenagem helicoidal de entrada.', V(0, 0.5, 0.6)), copper);
        this.addPart(cylX('coroa', 0.6, 0.15, V(0.1, 0.4, 0), 40), P('coroa', 'Coroa', 'Engrenagem de saída. Verificar desgaste dos dentes.', V(0, -0.2, 0.7)), copper);
        this.addPart(B.CreateCylinder('respiro', { diameter: 0.08, height: 0.15 }, S), P('respiro', 'Respiro', 'Manter desobstruído.', V(0, 0.5, 0)), yellow).position = V(0.2, 1.07, 0);
        this.addPart(B.CreateSphere('bujao', { diameter: 0.08 }, S), P('bujao', 'Bujão de dreno magnético', 'Ponto de drenagem do óleo; inspecionar partículas.', V(0, -0.3, 0.4), 'Partículas no bujão'), steel).position = V(0, 0.12, 0.36);
        break;
      }
      case 'ventilador': {
        const vol = B.CreateCylinder('carcaca_vent', { diameter: 1.5, height: 0.5, tessellation: 48 }, S); vol.position = V(0.3, 0.9, 0); vol.rotation.x = Math.PI / 2;
        this.addPart(vol, P('carcaca_vent', 'Carcaça espiral', 'Voluta do ventilador.', V(0, 0, 1)), body);
        (vol.material as PBRMaterial).alpha = 0.4;
        const rotor = new Mesh('rotor', S);
        for (let i = 0; i < 8; i++) { const b = B.CreateBox('pa' + i, { width: 0.05, height: 0.55, depth: 0.35 }, S); b.parent = rotor; b.rotation.z = (i / 8) * Math.PI * 2; b.position = V(Math.sin((i / 8) * Math.PI * 2) * -0.28, Math.cos((i / 8) * Math.PI * 2) * 0.28, 0); b.material = steel; b.metadata = { partId: 'rotor' }; }
        rotor.position = V(0.3, 0.9, 0);
        this.addPart(rotor, P('rotor', 'Rotor (pás)', 'Acúmulo de material nas pás causa desbalanceamento.', V(0, 0, 1.6), 'Balanceamento / limpeza'), steel);
        this.scene.onBeforeRenderObservable.add(() => { rotor.rotation.z += 0.08; });
        motor(-0.9, 0.6, 'm_');
        this.parts.forEach((p) => { if (p.info.id.startsWith('m_')) { p.mesh.position.y += 0.55; p.base.copyFrom(p.mesh.position); } });
        this.addPart(B.CreateBox('base', { width: 2.4, height: 0.1, depth: 0.9 }, S), P('base', 'Base com amortecedores', 'Verificar amortecedores de vibração.', V(0, -0.4, 0)), base).position = V(-0.2, 0.05, 0);
        break;
      }
      case 'esteira': {
        this.addPart(B.CreateBox('estrutura', { width: 3, height: 0.1, depth: 0.9 }, S), P('estrutura', 'Estrutura', 'Longarinas laterais.', V(0, -0.4, 0)), base).position = V(0, 0.6, 0);
        this.addPart(B.CreateBox('correia', { width: 3.1, height: 0.03, depth: 0.7 }, S), P('correia', 'Correia transportadora', 'Verificar alinhamento, tensão e desgaste das bordas.', V(0, 0.5, 0), 'Alinhamento da correia'), dark).position = V(0, 0.72, 0);
        const tamb = (id: string, x: number, label: string) => { const t = B.CreateCylinder(id, { diameter: 0.22, height: 0.75 }, S); t.rotation.x = Math.PI / 2; t.position = V(x, 0.62, 0); this.addPart(t, P(id, label, 'Verificar revestimento e rolamentos.', V(x > 0 ? 0.6 : -0.6, 0, 0), 'Rolamentos do tambor'), steel); };
        tamb('tambor_acion', 1.55, 'Tambor de acionamento'); tamb('tambor_retorno', -1.55, 'Tambor de retorno');
        for (let i = 0; i < 5; i++) { const r = B.CreateCylinder('rolete' + i, { diameter: 0.1, height: 0.7 }, S); r.rotation.x = Math.PI / 2; r.position = V(-1 + i * 0.5, 0.45, 0); this.addPart(r, P('rolete' + i, `Rolete de retorno ${i + 1}`, 'Rolete travado desalinha a correia.', V(0, -0.3, 0), i === 2 ? 'Giro livre dos roletes' : undefined), steel); }
        motor(1.75, 0.45, 'm_');
        this.parts.forEach((p) => { if (p.info.id.startsWith('m_')) { p.mesh.position.z += 0.7; p.base.copyFrom(p.mesh.position); } });
        for (const x of [-1.4, 1.4]) for (const z of [-0.4, 0.4]) { const l = B.CreateBox('perna', { width: 0.06, height: 0.6, depth: 0.06 }, S); l.position = V(x, 0.3, z); l.parent = this.root; l.material = base; }
        break;
      }
      case 'motor': motor(0, 1); break;
      default: {
        this.addPart(B.CreateBox('equipamento', { width: 1.2, height: 0.9, depth: 0.8 }, S), P('equipamento', 'Equipamento', 'Modelo genérico. Importe um arquivo GLB/GLTF do equipamento real em Documentos (tipo "Modelo 3D").', V(0, 0, 0)), body).position = V(0, 0.45, 0);
      }
    }
    this.frame();
    this.onStatus('Modelo 3D ilustrativo gerado (paramétrico).');
  }

  /** Importa GLB/GLTF; peças nomeadas no arquivo tornam-se componentes identificáveis. */
  async loadGlb(url: string, ext: '.glb' | '.gltf' = '.glb') {
    this.clearModel();
    this.onStatus('Carregando modelo 3D...');
    const res = await ImportMeshAsync(url, this.scene, { pluginExtension: ext });
    const modelRoot = new TransformNode('glbroot', this.scene); modelRoot.parent = this.root;
    res.meshes.filter((m) => !m.parent).forEach((m) => { m.parent = modelRoot; });
    const meshes = res.meshes.filter((m) => m.getTotalVertices() > 0);
    const { min, max } = Mesh.MinMax(meshes);
    const size = max.subtract(min), largest = Math.max(size.x, size.y, size.z) || 1;
    const s = 1.8 / largest;
    modelRoot.scaling.scaleInPlace(s);
    const center = min.add(max).scale(0.5);
    modelRoot.position = new Vector3(-center.x * s, -min.y * s, -center.z * s);
    meshes.forEach((m, i) => {
      const id = `glb_${i}`;
      const dir = m.getBoundingInfo().boundingBox.centerWorld.subtract(new Vector3(0, 0.9, 0));
      const info: PartInfo = { id, label: m.name || `Componente ${i + 1}`, description: 'Componente importado do modelo GLB/GLTF.', explode: dir.lengthSquared() > 1e-6 ? dir.normalize().scale(0.6) : new Vector3(0, 0.4, 0) };
      m.metadata = { ...(m.metadata ?? {}), partId: id };
      this.parts.set(id, { mesh: m, info, base: m.position.clone() });
    });
    this.frame();
    this.onStatus(`Modelo importado: ${meshes.length} componente(s).`);
  }

  private frame() {
    const meshes = this.root.getChildMeshes().filter((m) => m.getTotalVertices() > 0);
    if (!meshes.length) return;
    this.root.computeWorldMatrix(true); meshes.forEach((m) => m.computeWorldMatrix(true));
    const { min, max } = Mesh.MinMax(meshes);
    const size = max.subtract(min), largest = Math.max(size.x, size.y, size.z);
    this.camera.setTarget(new Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2));
    this.camera.radius = largest * 2.2;
  }

  // ---------- interação ----------
  select(id: string | null, color = Color3.FromHexString('#38bdf8')) {
    this.parts.forEach((p) => { if (!this.pulse.includes(p.info.id) && p.mesh instanceof Mesh) this.highlight.removeMesh(p.mesh); });
    if (!id) return;
    const p = this.parts.get(id);
    if (p) { this.addHl(p.mesh, color); }
  }
  private addHl(m: AbstractMesh, c: Color3) {
    if (m instanceof Mesh && m.getTotalVertices() > 0) { this.highlight.removeMesh(m); this.highlight.addMesh(m, c); }
    m.getChildMeshes().forEach((ch) => { if (ch instanceof Mesh && ch.getTotalVertices() > 0) { this.highlight.removeMesh(ch); this.highlight.addMesh(ch, c); } });
  }

  /** Destaca componentes que necessitam de manutenção (derivado dos alertas por variável). */
  markComponents(list: { partHint: string; tone: Reading['tone'] }[]) {
    this.pulse = [];
    for (const { partHint, tone } of list) for (const [id, p] of this.parts) if (id.replace(/^m_/, '').startsWith(partHint)) { this.addHl(p.mesh, TONE_COLOR[tone]); this.pulse.push(id); }
  }

  /** Pontos de inspeção: esferas pulsantes com rótulo. */
  showInspectionPoints(show: boolean) {
    this.markers.forEach((m) => m.dispose()); this.markers = [];
    if (!show) return;
    const mat = new StandardMaterial('mk', this.scene); mat.emissiveColor = Color3.FromHexString('#facc15'); mat.disableLighting = true;
    for (const p of this.parts.values()) {
      if (!p.info.inspection) continue;
      const c = p.mesh.getBoundingInfo().boundingBox.centerWorld;
      const ext = p.mesh.getBoundingInfo().boundingBox.extendSizeWorld;
      const mk = MeshBuilder.CreateSphere('mk_' + p.info.id, { diameter: 0.07 }, this.scene); mk.material = mat; mk.position = c.add(new Vector3(0, ext.y + 0.08, 0)); mk.metadata = { partId: p.info.id };
      mk.renderingGroupId = 1;
      const plane = MeshBuilder.CreatePlane('lbl_' + p.info.id, { width: 0.6, height: 0.12 }, this.scene); plane.parent = mk; plane.position.y = 0.1; plane.billboardMode = Mesh.BILLBOARDMODE_ALL; plane.isPickable = false;
      const t = AdvancedDynamicTexture.CreateForMesh(plane, 600, 120);
      const r = new Rectangle(); r.background = 'rgba(15,31,52,0.85)'; r.cornerRadius = 20; r.thickness = 0; t.addControl(r);
      const tb = new TextBlock(); tb.text = `◉ ${p.info.inspection}`; tb.color = '#facc15'; tb.fontSize = 44; r.addControl(tb);
      this.markers.push(mk);
    }
  }

  private animateTo(mesh: AbstractMesh, target: Vector3, ms = 600) {
    const ease = new CubicEase(); ease.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
    Animation.CreateAndStartAnimation('mv', mesh, 'position', 60, Math.round((ms / 1000) * 60), mesh.position.clone(), target, Animation.ANIMATIONLOOPMODE_CONSTANT, ease);
  }

  /** Vista explodida (sequência de desmontagem/montagem). */
  setExploded(on: boolean) {
    this.exploded = on;
    for (const p of this.parts.values()) {
      const parentScale = (p.mesh.parent as TransformNode)?.scaling?.x || 1;
      this.animateTo(p.mesh, on ? p.base.add(p.info.explode.scale(0.6 / parentScale)) : p.base.clone(), 900);
    }
  }
  get isExploded() { return this.exploded; }

  /** Executa um passo do procedimento: foca e destaca o componente e, se indicado, desloca-o (desmontagem). */
  runStep(step: Step) {
    if (step.explode !== undefined) this.setExploded(step.explode);
    this.parts.forEach((p) => { if (p.mesh.position.subtract(p.base).length() > 1e-3 && !this.exploded && p.info.id !== step.detach) this.animateTo(p.mesh, p.base.clone(), 500); });
    if (step.detach) { const p = this.parts.get(step.detach); if (p) this.animateTo(p.mesh, p.base.add(p.info.explode.scale(0.5)), 800); }
    if (step.part) {
      this.select(step.part, Color3.FromHexString('#38bdf8'));
      const p = this.parts.get(step.part);
      if (p) {
        const c = p.mesh.getBoundingInfo().boundingBox.centerWorld;
        Animation.CreateAndStartAnimation('ct', this.camera, 'target', 60, 40, this.camera.target.clone(), c, Animation.ANIMATIONLOOPMODE_CONSTANT);
      }
    } else this.select(null);
  }

  // ---------- painel de dados sobreposto (in-scene: funciona também dentro do headset/RA) ----------
  setOverlay(d: OverlayData | null) {
    this.panelMesh?.dispose(); this.panelTex?.dispose(); this.panelMesh = null; this.panelTex = null;
    if (!d) return;
    const meshes = this.root.getChildMeshes().filter((m) => m.getTotalVertices() > 0);
    const top = meshes.length ? Mesh.MinMax(meshes).max.y : 1;
    const plane = MeshBuilder.CreatePlane('panel', { width: 1.1, height: 0.62 + 0.09 * d.readings.length + 0.07 * Math.min(2, d.alerts.length) }, this.scene);
    plane.position = new Vector3(this.camera.target.x, top + 0.55, this.camera.target.z);
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL; plane.isPickable = false;
    const h = 1024 * (plane.getBoundingInfo().boundingBox.extendSize.y / 0.55);
    const tex = AdvancedDynamicTexture.CreateForMesh(plane, 1024, Math.round(h));
    const bg = new Rectangle(); bg.background = 'rgba(15,31,52,0.88)'; bg.cornerRadius = 30; bg.thickness = 6; bg.color = TONE_HEX[d.tone]; tex.addControl(bg);
    const st = new StackPanel(); st.paddingTop = '24px'; st.paddingLeft = '36px'; st.paddingRight = '36px'; st.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT; bg.addControl(st);
    const line = (text: string, size: number, color = '#ffffff', bold = false, hgt = size * 1.45) => { const t = new TextBlock(); t.text = text; t.fontSize = size; t.color = color; t.height = `${hgt}px`; t.fontWeight = bold ? 'bold' : 'normal'; t.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT; t.textWrapping = true; st.addControl(t); };
    line(d.tag, 78, '#ffffff', true); line(d.name, 40, '#cbd5e1');
    line(`● Condição: ${d.condition}`, 50, TONE_HEX[d.tone], true, 80);
    for (const r of d.readings) line(`${r.label}: ${r.value}`, 46, TONE_HEX[r.tone] === TONE_HEX.normal ? '#e2e8f0' : TONE_HEX[r.tone]);
    for (const a of d.alerts.slice(0, 2)) line(`⚠ ${a.length > 60 ? a.slice(0, 58) + '…' : a}`, 34, '#fca5a5', false, 60);
    this.panelMesh = plane; this.panelTex = tex;
  }

  // ---------- C: WebXR (RA) ----------
  static async arSupported() {
    try { return !!(navigator as any).xr && (await (navigator as any).xr.isSessionSupported('immersive-ar')); } catch { return false; }
  }

  async enterAR(overlayRoot: HTMLElement) {
    try {
      if (!this.xr) {
        this.xr = await this.scene.createDefaultXRExperienceAsync({ uiOptions: { sessionMode: 'immersive-ar', referenceSpaceType: 'local-floor' }, optionalFeatures: true, disableTeleportation: true, disableDefaultUI: true });
        const fm = this.xr.baseExperience.featuresManager;
        try { fm.enableFeature(WebXRFeatureName.DOM_OVERLAY, 'latest', { element: overlayRoot }, true, false); } catch { /* opcional */ }
        const hit = fm.enableFeature(WebXRFeatureName.HIT_TEST, 'latest') as WebXRHitTest;
        const reticle = MeshBuilder.CreateTorus('reticle', { diameter: 0.25, thickness: 0.02, tessellation: 32 }, this.scene);
        const rm = new StandardMaterial('rm', this.scene); rm.emissiveColor = Color3.FromHexString('#22c55e'); rm.disableLighting = true; reticle.material = rm; reticle.isVisible = false; reticle.rotationQuaternion = new Quaternion();
        let placed = false;
        hit.onHitTestResultObservable.add((res) => {
          if (placed) return;
          if (res.length) { reticle.isVisible = true; res[0].transformationMatrix.decompose(undefined, reticle.rotationQuaternion!, reticle.position); }
          else reticle.isVisible = false;
        });
        this.xr.baseExperience.onStateChangedObservable.add((s) => {
          if (s === WebXRState.IN_XR) { placed = false; this.root.setEnabled(false); this.panelMesh?.setEnabled(false); this.onStatus('Aponte para o piso/superfície e toque para posicionar o modelo.'); }
          if (s === WebXRState.NOT_IN_XR) { reticle.isVisible = false; this.root.setEnabled(true); this.panelMesh?.setEnabled(true); this.root.position.setAll(0); this.root.scaling.setAll(1); this.onStatus('Sessão de RA encerrada.'); this.frame(); }
        });
        this.scene.onPointerObservable.add((pi) => {
          if (pi.type !== PointerEventTypes.POINTERDOWN || this.xr?.baseExperience.state !== WebXRState.IN_XR || !reticle.isVisible) return;
          placed = true; reticle.isVisible = false;
          this.root.position.copyFrom(reticle.position); this.root.scaling.setAll(0.5); this.root.setEnabled(true);
          if (this.panelMesh) { this.panelMesh.position = reticle.position.add(new Vector3(0, 1.0, 0)); this.panelMesh.scaling.setAll(0.6); this.panelMesh.setEnabled(true); }
          this.onStatus('Modelo posicionado. Toque nos componentes para identificá-los.');
        });
      }
      await this.xr.baseExperience.enterXRAsync('immersive-ar', 'local-floor');
    } catch (e: any) {
      this.onStatus(`RA indisponível: ${e?.message ?? e}. A visualização 3D continua funcionando.`);
      throw e;
    }
  }
}

/** Procedimentos passo a passo por tipo (ilustrativos). */
export const PROCEDURES: Record<string, { title: string; steps: Step[] }> = {
  motor: { title: 'Relubrificação e inspeção do motor', steps: [
    { text: 'Bloquear e etiquetar a alimentação (LOTO). Confirmar ausência de tensão na caixa de ligação.', part: 'caixa' },
    { text: 'Inspecionar visualmente a carcaça e limpar as aletas de refrigeração.', part: 'carcaca' },
    { text: 'Remover a tampa defletora para acesso à ventoinha.', part: 'defletora', detach: 'defletora' },
    { text: 'Verificar a ventoinha quanto a trincas e sujeira.', part: 'ventoinha', detach: 'defletora' },
    { text: 'Relubrificar o rolamento lado oposto (LOA) com a graxa especificada.', part: 'rol_loa' },
    { text: 'Relubrificar o rolamento lado acoplado (LA).', part: 'rol_la' },
    { text: 'Vista explodida: conferir a sequência de montagem dos componentes.', explode: true },
    { text: 'Montar novamente, liberar o equipamento e medir vibração/temperatura após 30 min.', explode: false, part: 'carcaca' },
  ] },
  bomba: { title: 'Inspeção do conjunto motobomba', steps: [
    { text: 'Isolar a bomba (fechar válvulas de sucção e recalque) e bloquear o motor (LOTO).', part: 'm_caixa' },
    { text: 'Verificar vazamento no selo mecânico.', part: 'selo' },
    { text: 'Medir vibração e temperatura no cavalete de mancal.', part: 'mancal' },
    { text: 'Verificar o alinhamento e o elemento elástico do acoplamento.', part: 'acoplamento', detach: 'acoplamento' },
    { text: 'Inspecionar a flange de sucção e o filtro (cavitação reduz a pressão).', part: 'succao' },
    { text: 'Vista explodida: rotor, voluta e selo.', explode: true, part: 'rotor' },
    { text: 'Montar, abrir válvulas, escorvar e registrar a pressão de recalque.', explode: false, part: 'recalque' },
  ] },
  compressor: { title: 'Troca de filtros do compressor', steps: [
    { text: 'Desligar, despressurizar e bloquear o compressor (LOTO).', part: 'painel' },
    { text: 'Remover o painel do gabinete.', part: 'gabinete', detach: 'gabinete' },
    { text: 'Substituir o filtro de ar.', part: 'filtro_ar', detach: 'filtro_ar' },
    { text: 'Substituir o filtro de óleo.', part: 'filtro_oleo', detach: 'filtro_oleo' },
    { text: 'Limpar o radiador de óleo.', part: 'radiador' },
    { text: 'Montar, verificar o nível de óleo e acompanhar a temperatura de descarga.', explode: false, part: 'elemento' },
  ] },
  redutor: { title: 'Troca de óleo do redutor', steps: [
    { text: 'Bloquear o acionamento (LOTO). Operar previamente para aquecer o óleo.', part: 'carcaca_red' },
    { text: 'Remover o bujão magnético e drenar o óleo; inspecionar partículas.', part: 'bujao', detach: 'bujao' },
    { text: 'Verificar e limpar o respiro.', part: 'respiro' },
    { text: 'Inspecionar engrenagens (vista explodida).', explode: true, part: 'coroa' },
    { text: 'Reinstalar o bujão e abastecer óleo ISO VG 220 até o nível.', explode: false, part: 'carcaca_red' },
  ] },
  ventilador: { title: 'Limpeza e balanceamento do ventilador', steps: [
    { text: 'Bloquear o motor (LOTO) e aguardar a parada total do rotor.', part: 'm_caixa' },
    { text: 'Abrir a carcaça para acesso ao rotor.', part: 'carcaca_vent', detach: 'carcaca_vent' },
    { text: 'Limpar as pás do rotor (acúmulo causa desbalanceamento).', part: 'rotor' },
    { text: 'Verificar os amortecedores da base.', part: 'base' },
    { text: 'Montar e medir vibração (≤ 2,8 mm/s).', part: 'm_rol_la' },
  ] },
  esteira: { title: 'Ajuste da esteira transportadora', steps: [
    { text: 'Bloquear o motoredutor (LOTO).', part: 'm_caixa' },
    { text: 'Verificar giro livre dos roletes de retorno.', part: 'rolete2' },
    { text: 'Verificar o tambor de acionamento.', part: 'tambor_acion' },
    { text: 'Ajustar o alinhamento e a tensão da correia.', part: 'correia' },
  ] },
  generico: { title: 'Inspeção geral', steps: [{ text: 'Inspecionar o equipamento conforme o checklist do plano.', part: 'equipamento' }] },
};

/** Mapeia variáveis com alerta para componentes do modelo. */
export const VARIABLE_PARTS: Record<string, string[]> = {
  vibracao: ['rol_', 'mancal', 'rotor', 'acoplamento'], temperatura: ['carcaca', 'rol_', 'mancal', 'elemento'], corrente: ['caixa', 'painel'],
  pressao: ['voluta', 'succao', 'recalque', 'separador'], tensao: ['caixa', 'painel'], rotacao: ['eixo', 'acoplamento'], umidade: ['painel'],
};
