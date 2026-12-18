export const ROLES = ['admin', 'gestor', 'engenheiro', 'tecnico', 'inspetor', 'visualizador'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'equipment:view', 'equipment:create', 'equipment:edit', 'equipment:delete',
  'inspection:create', 'measurement:create', 'limits:manage',
  'os:create', 'os:edit', 'os:approve', 'os:complete',
  'plan:manage', 'doc:upload', 'doc:delete', 'photo:delete',
  'report:view', 'alert:manage', 'user:manage', 'audit:view', 'settings:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const all = [...PERMISSIONS];
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: all,
  gestor: all.filter((p) => p !== 'user:manage'),
  engenheiro: [
    'equipment:view', 'equipment:create', 'equipment:edit',
    'inspection:create', 'measurement:create', 'limits:manage',
    'os:create', 'os:edit', 'os:approve', 'os:complete',
    'plan:manage', 'doc:upload', 'doc:delete', 'photo:delete', 'report:view', 'alert:manage',
  ],
  tecnico: [
    'equipment:view', 'inspection:create', 'measurement:create',
    'os:create', 'os:edit', 'os:complete', 'doc:upload', 'report:view', 'alert:manage',
  ],
  inspetor: ['equipment:view', 'inspection:create', 'measurement:create', 'os:create', 'report:view'],
  visualizador: ['equipment:view', 'report:view'],
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrador', gestor: 'Gestor de manutenção', engenheiro: 'Engenheiro',
  tecnico: 'Técnico de manutenção', inspetor: 'Inspetor', visualizador: 'Visualizador',
};

export const can = (role: Role, p: Permission) => ROLE_PERMISSIONS[role]?.includes(p) ?? false;
