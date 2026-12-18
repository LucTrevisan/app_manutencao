import { useApi } from '../lib/hooks';
import { Select } from './ui';

export function EquipmentSelect({ value, onChange, id, invalid, allowEmpty = true, emptyLabel = 'Selecione o equipamento', includeInactive = false, disabled }: {
  value: number | string | ''; onChange: (id: number | '') => void; id?: string; invalid?: boolean; allowEmpty?: boolean; emptyLabel?: string; includeInactive?: boolean; disabled?: boolean;
}) {
  const { data } = useApi<any[]>('/equipment');
  const list = (data ?? []).filter((e) => includeInactive || e.status !== 'desativado');
  return <Select id={id} invalid={invalid} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>
    {allowEmpty && <option value="">{emptyLabel}</option>}
    {list.map((e) => <option key={e.id} value={e.id}>{e.tag} — {e.name}</option>)}
  </Select>;
}

export function UserSelect({ value, onChange, id, emptyLabel = 'Não definido' }: { value: number | string | null | ''; onChange: (id: number | null) => void; id?: string; emptyLabel?: string }) {
  const { data } = useApi<any[]>('/users/basic');
  return <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
    <option value="">{emptyLabel}</option>
    {(data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
  </Select>;
}
