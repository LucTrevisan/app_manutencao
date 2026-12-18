import { useState } from 'react';
import { History } from 'lucide-react';
import { qs } from '../lib/api';
import { useApi, useDebounced } from '../lib/hooks';
import { fmtDateTime } from '../lib/format';
import { Card, ErrorBox, Input, PageHeader, Select, Spinner, Table } from '../components/ui';

const ENTITIES = ['equipamento', 'os', 'inspecao', 'plano', 'foto', 'documento', 'medicao', 'alerta', 'usuario', 'configuracoes'];

export default function Audit() {
  const [entity, setEntity] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, error } = useApi<any[]>(`/audit${qs({ entity, q: dq })}`, [entity, dq]);
  return <div>
    <PageHeader title="Histórico de alterações" icon={<History />} subtitle="Trilha de auditoria: quem fez o quê e quando (últimos 500 registros)" />
    <Card>
      <div className="mb-4 grid gap-2 sm:grid-cols-3">
        <Select aria-label="Entidade" value={entity} onChange={(e) => setEntity(e.target.value)}><option value="">Todas as entidades</option>{ENTITIES.map((e) => <option key={e}>{e}</option>)}</Select>
        <Input aria-label="Buscar" placeholder="Buscar ação, usuário ou detalhe" value={q} onChange={(e) => setQ(e.target.value)} className="sm:col-span-2" />
      </div>
      {error ? <ErrorBox message={error} /> : !data ? <Spinner /> : <Table><thead><tr><th className="th">Data/hora</th><th className="th">Usuário</th><th className="th">Ação</th><th className="th">Entidade</th><th className="th">Detalhes</th></tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">{data.map((l) => <tr key={l.id}><td className="td whitespace-nowrap text-xs">{fmtDateTime(l.created_at)}</td><td className="td text-sm">{l.user_name}</td>
          <td className="td text-sm font-medium">{l.action}</td><td className="td text-sm">{l.entity}{l.entity_id && ` #${l.entity_id}`}</td>
          <td className="td max-w-md"><code className="line-clamp-2 break-all text-[11px] text-slate-500">{l.details ? JSON.stringify(l.details) : ''}</code></td></tr>)}</tbody></Table>}
    </Card>
  </div>;
}
