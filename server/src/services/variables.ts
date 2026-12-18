export const VARIABLES = {
  temperatura: { label: 'Temperatura', unit: '°C' },
  vibracao: { label: 'Vibração', unit: 'mm/s' },
  corrente: { label: 'Corrente elétrica', unit: 'A' },
  tensao: { label: 'Tensão', unit: 'V' },
  rotacao: { label: 'Rotação', unit: 'RPM' },
  pressao: { label: 'Pressão', unit: 'bar' },
  umidade: { label: 'Umidade', unit: '%' },
  horas: { label: 'Horas de operação', unit: 'h' },
} as const;
export type VariableKey = keyof typeof VARIABLES;
export const VARIABLE_KEYS = Object.keys(VARIABLES) as VariableKey[];
export const variableInfo = (k: string) => (VARIABLES as Record<string, { label: string; unit: string }>)[k] ?? { label: k, unit: '' };

/** Aceita sinônimos comuns (CSV/MQTT/ESP32). */
const ALIASES: Record<string, VariableKey> = {
  temp: 'temperatura', temperature: 'temperatura', temperatura: 'temperatura',
  vib: 'vibracao', vibration: 'vibracao', vibracao: 'vibracao', 'vibração': 'vibracao',
  current: 'corrente', corrente: 'corrente', amp: 'corrente',
  voltage: 'tensao', tensao: 'tensao', 'tensão': 'tensao', volt: 'tensao',
  rpm: 'rotacao', rotacao: 'rotacao', 'rotação': 'rotacao', speed: 'rotacao',
  pressure: 'pressao', pressao: 'pressao', 'pressão': 'pressao',
  humidity: 'umidade', umidade: 'umidade', hum: 'umidade',
  hours: 'horas', horas: 'horas', horimetro: 'horas',
};
export const normalizeVariable = (s: string): VariableKey | null => ALIASES[s.trim().toLowerCase()] ?? null;
