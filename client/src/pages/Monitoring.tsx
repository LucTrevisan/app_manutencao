import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cpu, Gauge, Radio, Wifi, WifiOff } from 'lucide-react';
import { useApi, useServerEvents } from '../lib/hooks';
import { CONDITION, fmtDateTime } from '../lib/format';
import { Badge, Card, ErrorBox, Notice, PageHeader, Spinner, StatusBadge, cx } from '../components/ui';
import { EquipmentMonitor } from '../components/EquipmentMonitor';

export default function Monitoring() {
  const [sp, setSp] = useSearchParams();
  const list = useApi<any[]>('/equipment');
  const iot = useApi<any>('/iot/status');
  const active = (list.data ?? []).filter((e) => e.status !== 'desativado');
  const sel = Number(sp.get('equipamento')) || active[0]?.id;
  const cur = active.find((e) => e.id === sel);
  useEffect(() => { const t = setInterval(() => iot.reload(), 10000); return () => clearInterval(t); }, []); // eslint-disable-line
  useServerEvents({ analysis: () => list.reload() });
  if (list.error) return <ErrorBox message={list.error} />;
  if (!list.data) return <Spinner />;
  return <div>
    <PageHeader title="Monitoramento e manutenção preditiva" icon={<Gauge />} subtitle="Variáveis operacionais, limites, tendências e alertas de anomalia" />
    <div className="mb-4 flex gap-2 overflow-x-auto pb-1">{active.map((e) => <button key={e.id} onClick={() => setSp({ equipamento: String(e.id) })}
      className={cx('card min-w-[150px] shrink-0 p-3 text-left', e.id === sel ? 'ring-2 ring-brand-500' : 'hover:ring-1 hover:ring-slate-300')}>
      <p className="font-mono text-sm font-semibold">{e.tag}</p><p className="truncate text-xs text-slate-500">{e.name}</p><div className="mt-1"><StatusBadge map={CONDITION} value={e.condition} /></div></button>)}</div>
    <div className="grid gap-4 2xl:grid-cols-[1fr_320px]">
      <Card title={cur ? `${cur.tag} — ${cur.name}` : 'Selecione um equipamento'}>{cur ? <EquipmentMonitor key={cur.id} equipmentId={cur.id} tag={cur.tag} /> : <p>—</p>}</Card>
      <div className="space-y-4">
        <Card title={<span className="flex items-center gap-2"><Radio className="h-4 w-4" />Integração IoT (MQTT)</span>}>
          {!iot.data ? <Spinner /> : <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2">{iot.data.connected ? <><Wifi className="h-4 w-4 text-green-600" /><Badge tone="green" dot>Conectado</Badge></> : <><WifiOff className="h-4 w-4 text-slate-400" /><Badge tone="gray" dot>{iot.data.enabled ? 'Desconectado' : 'Desabilitado'}</Badge></>}</p>
            <p>Broker: <code className="text-xs">{iot.data.brokerUrl || '—'}</code>{iot.data.embedded && <span className="text-xs text-slate-500"> (embarcado)</span>}</p>
            <p>Mensagens: <b>{iot.data.messages}</b> · aceitas <b>{iot.data.accepted}</b> · rejeitadas <b>{iot.data.rejected}</b></p>
            <p className="text-xs text-slate-500">Última: {fmtDateTime(iot.data.lastMessageAt)} {iot.data.lastTopic && `(${iot.data.lastTopic})`}</p>
            {iot.data.lastError && <p className="text-xs text-amber-700 dark:text-amber-300">Último aviso: {iot.data.lastError}</p>}
            <div className="rounded bg-slate-50 p-2 text-xs dark:bg-graphite-900"><p className="font-semibold">Tópicos</p>{iot.data.topics.map((t: string) => <code key={t} className="block">{t}</code>)}</div>
          </div>}
        </Card>
        <Card title={<span className="flex items-center gap-2"><Cpu className="h-4 w-4" />ESP32 / sensores</span>}>
          <div className="space-y-2 text-xs">
            <p>Publique JSON no tópico <code>cmms/{cur?.tag ?? 'TAG'}/telemetry</code>:</p>
            <pre className="overflow-x-auto rounded bg-graphite-900 p-2 text-[11px] text-green-300">{`{"temperatura": 61.8, "vibracao": 2.1,
 "corrente": 120.4, "ts": "2026-12-17T10:00:00Z"}`}</pre>
            <p>Ou via HTTP (sem MQTT):</p>
            <pre className="overflow-x-auto rounded bg-graphite-900 p-2 text-[11px] text-green-300">{`POST /api/iot/ingest/${cur?.tag ?? 'TAG'}
X-Device-Key: <DEVICE_KEY>`}</pre>
            <p>Simulador: <code>npm run simulate:esp32</code>. Exemplo de firmware em <code>docs/esp32/</code>.</p>
            <Notice tone="gray">As análises são baseadas em regras (limites, média móvel, regressão, desvio histórico). Não são previsões de IA; quando os dados são insuficientes, o resultado é exibido como inconclusivo.</Notice>
          </div>
        </Card>
      </div>
    </div>
  </div>;
}
