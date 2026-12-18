export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
export const fmtDateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const fmtNum = (v?: number | null, dec = 1) => (v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: dec, minimumFractionDigits: 0 }));
export const fmtMoney = (v?: number | null) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const toInputDate = (d?: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export const toInputDateTime = (d: Date = new Date()) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
export const relTime = (d: string | Date) => {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${Math.floor(s / 86400)} d`;
};

export type Tone = 'green' | 'yellow' | 'red' | 'blue' | 'gray' | 'orange' | 'purple';

export const CONDITION: Record<string, { label: string; tone: Tone }> = {
  normal: { label: 'Normal', tone: 'green' },
  atencao: { label: 'Atenção', tone: 'yellow' },
  alerta: { label: 'Alerta', tone: 'orange' },
  critico: { label: 'Crítico', tone: 'red' },
  inconclusivo: { label: 'Inconclusivo', tone: 'gray' },
};
export const EQ_STATUS: Record<string, { label: string; tone: Tone }> = {
  operacao: { label: 'Em operação', tone: 'green' },
  manutencao: { label: 'Em manutenção', tone: 'yellow' },
  parado: { label: 'Parado', tone: 'red' },
  desativado: { label: 'Desativado', tone: 'gray' },
};
export const WO_STATUS: Record<string, { label: string; tone: Tone }> = {
  aberta: { label: 'Aberta', tone: 'blue' },
  aguardando_aprovacao: { label: 'Aguardando aprovação', tone: 'purple' },
  em_execucao: { label: 'Em execução', tone: 'yellow' },
  aguardando_pecas: { label: 'Aguardando peças', tone: 'orange' },
  concluida: { label: 'Concluída', tone: 'green' },
  cancelada: { label: 'Cancelada', tone: 'gray' },
};
export const WO_TYPE: Record<string, string> = { corretiva: 'Corretiva', preventiva: 'Preventiva', preditiva: 'Preditiva', inspecao: 'Inspeção' };
export const PRIORITY: Record<string, { label: string; tone: Tone }> = {
  baixa: { label: 'Baixa', tone: 'gray' }, media: { label: 'Média', tone: 'blue' }, alta: { label: 'Alta', tone: 'orange' }, urgente: { label: 'Urgente', tone: 'red' },
};
export const SEVERITY: Record<string, { label: string; tone: Tone }> = {
  atencao: { label: 'Atenção', tone: 'yellow' }, alerta: { label: 'Alerta', tone: 'orange' }, critico: { label: 'Crítico', tone: 'red' },
};
export const PLAN_STATE: Record<string, { label: string; tone: Tone }> = {
  em_dia: { label: 'Em dia', tone: 'green' }, proxima: { label: 'Próxima', tone: 'yellow' }, vencida: { label: 'Atrasada', tone: 'red' },
};
export const FREQ: Record<string, string> = { dias: 'dia(s)', semanas: 'semana(s)', meses: 'mês(es)', horas: 'horas de operação' };
export const PHOTO_CATEGORY: Record<string, string> = {
  geral: 'Geral', condicao_operacao: 'Condição de operação', componente_danificado: 'Componente danificado', vazamento: 'Vazamento',
  corrosao: 'Corrosão', desgaste: 'Desgaste', painel_eletrico: 'Painel elétrico', situacao_risco: 'Situação de risco',
};
export const DOC_TYPE: Record<string, string> = {
  manual: 'Manual técnico', desenho: 'Desenho técnico', diagrama: 'Diagrama elétrico', procedimento: 'Procedimento operacional', lubrificacao: 'Plano de lubrificação',
  ficha: 'Ficha técnica', norma: 'Norma de segurança', checklist: 'Checklist de inspeção', certificado: 'Certificado', modelo3d: 'Modelo 3D (GLB/GLTF)', outro: 'Outro',
};
export const VARIABLES: Record<string, { label: string; unit: string }> = {
  temperatura: { label: 'Temperatura', unit: '°C' }, vibracao: { label: 'Vibração', unit: 'mm/s' }, corrente: { label: 'Corrente elétrica', unit: 'A' },
  tensao: { label: 'Tensão', unit: 'V' }, rotacao: { label: 'Rotação', unit: 'RPM' }, pressao: { label: 'Pressão', unit: 'bar' },
  umidade: { label: 'Umidade', unit: '%' }, horas: { label: 'Horas de operação', unit: 'h' },
};
export const ROLE_LABEL: Record<string, string> = {
  admin: 'Administrador', gestor: 'Gestor de manutenção', engenheiro: 'Engenheiro', tecnico: 'Técnico de manutenção', inspetor: 'Inspetor', visualizador: 'Visualizador',
};
export const TONE_HEX: Record<Tone, string> = { green: '#16a34a', yellow: '#d97706', orange: '#ea580c', red: '#dc2626', blue: '#2f5d93', gray: '#64748b', purple: '#7c3aed' };
