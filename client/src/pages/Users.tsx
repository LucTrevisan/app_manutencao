import { useLayoutEffect, useState } from 'react';
import { Check, Pencil, Plus, Users as UsersIcon, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { fmtDate, ROLE_LABEL } from '../lib/format';
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Table, fieldErrors, useToast } from '../components/ui';

const PERM_LABEL: Record<string, string> = {
  'equipment:view': 'Consultar equipamentos', 'equipment:create': 'Cadastrar equipamentos', 'equipment:edit': 'Editar equipamentos', 'equipment:delete': 'Excluir equipamentos',
  'inspection:create': 'Registrar inspeções e fotos', 'measurement:create': 'Registrar medições', 'limits:manage': 'Configurar limites',
  'os:create': 'Abrir OS', 'os:edit': 'Editar/executar OS', 'os:approve': 'Aprovar OS', 'os:complete': 'Concluir OS', 'plan:manage': 'Gerenciar planos preventivos',
  'doc:upload': 'Enviar documentos', 'doc:delete': 'Excluir documentos', 'photo:delete': 'Excluir fotos', 'report:view': 'Gerar relatórios', 'alert:manage': 'Tratar alertas',
  'user:manage': 'Gerenciar usuários', 'audit:view': 'Ver histórico de alterações', 'settings:manage': 'Configurações da empresa',
};

export default function Users() {
  const { can, user } = useAuth();
  const { data, error, reload } = useApi<any[]>(can('user:manage') ? '/users' : null);
  const roles = useApi<any[]>('/users/roles');
  const [edit, setEdit] = useState<any>(null);
  if (!can('user:manage')) return <ErrorBox message="Acesso restrito ao administrador." />;
  return <div>
    <PageHeader title="Usuários e perfis" icon={<UsersIcon />} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({})}>Novo usuário</Button>} />
    <Card title="Usuários">
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : <Table><thead><tr><th className="th">Nome</th><th className="th">E-mail</th><th className="th">Perfil</th><th className="th">Situação</th><th className="th">Criado em</th><th className="th"></th></tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">{data.map((u) => <tr key={u.id}><td className="td font-medium">{u.name}{u.id === user?.id && <span className="text-xs text-slate-500"> (você)</span>}</td><td className="td">{u.email}</td>
          <td className="td"><Badge tone="blue">{ROLE_LABEL[u.role]}</Badge></td><td className="td">{u.active ? <Badge tone="green" dot>Ativo</Badge> : <Badge tone="gray" dot>Inativo</Badge>}</td><td className="td">{fmtDate(u.created_at)}</td>
          <td className="td text-right"><button onClick={() => setEdit(u)} className="rounded p-1.5 hover:bg-slate-100 dark:hover:bg-graphite-700" aria-label="Editar"><Pencil className="h-4 w-4" /></button></td></tr>)}</tbody></Table>}
    </Card>
    <Card title="Matriz de permissões por perfil" className="mt-4">
      {roles.data && <Table><thead><tr><th className="th">Permissão</th>{roles.data.map((r) => <th key={r.role} className="th text-center">{r.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">{Object.entries(PERM_LABEL).map(([p, l]) => <tr key={p}><td className="td">{l}</td>
          {roles.data!.map((r) => <td key={r.role} className="td text-center">{r.permissions.includes(p) ? <Check className="mx-auto h-4 w-4 text-green-600" aria-label="sim" /> : <X className="mx-auto h-4 w-4 text-slate-300" aria-label="não" />}</td>)}</tr>)}</tbody></Table>}
    </Card>
    <UserForm user={edit} onClose={() => setEdit(null)} onSaved={reload} />
  </div>;
}

function UserForm({ user, onClose, onSaved }: { user: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({});
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useLayoutEffect(() => { if (user) { setErr({}); setF({ name: user.name ?? '', email: user.email ?? '', role: user.role ?? 'tecnico', active: user.active ?? true, password: '' }); } }, [user]);
  const submit = async () => {
    setBusy(true);
    try { user.id ? await api.put(`/users/${user.id}`, f) : await api.post('/users', f); toast('success', 'Usuário salvo.'); onSaved(); onClose(); }
    catch (e: any) { setErr({ ...fieldErrors(e), _: e.message }); } finally { setBusy(false); }
  };
  return <Modal open={!!user} onClose={onClose} title={user?.id ? 'Editar usuário' : 'Novo usuário'} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={submit}>Salvar</Button></>}>
    <div className="space-y-3">
      <Field label="Nome" error={err.name}>{(i) => <Input id={i} value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
      <Field label="E-mail" error={err.email}>{(i) => <Input id={i} type="email" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
      <Field label="Perfil">{(i) => <Select id={i} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
      <Field label={user?.id ? 'Redefinir senha (opcional)' : 'Senha'} error={err.password} hint="Mínimo de 8 caracteres">{(i) => <Input id={i} type="password" autoComplete="new-password" value={f.password ?? ''} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Usuário ativo</label>
      {err._ && <p className="text-sm text-red-600">{err._}</p>}
    </div>
  </Modal>;
}
