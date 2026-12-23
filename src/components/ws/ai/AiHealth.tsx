import Button from '../../ui/Button';
import StatusBadge from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import { probeLabel, type ProbeRow } from '../../../lib/wsAiAccess';
import { Status, postJson } from './aiApi';
import { useCallback, useEffect, useState } from 'react';
interface Integration { id: string; name: string; servedBy: string; auth: string; tools: string[] }
interface ToolResult<T> { result?: { data: T } }
type Fetched<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };
/** Read-only tool call (no approval, no idempotency key) through the same governed endpoint as the Explorer. */
function useToolData<T>(tool: string) {
  const [v, setV] = useState<Fetched<T>>({ state: 'loading' });
  const [n, setN] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    postJson<ToolResult<T>>('/ws-ai/tools/call', { tool, arguments: {} }, undefined, ctl.signal).then(r => {
      if (ctl.signal.aborted) return;
      setV(r.ok && r.body.result ? { state: 'ready', data: r.body.result.data }
        : { state: 'error', message: r.status === 403 ? `Your role or sign-in cannot run ${tool} (it may need MFA or an administrator).` : `${r.body.message || 'The request failed.'} (${r.body.error ?? r.status})` });
    }).catch(() => { if (!ctl.signal.aborted) setV({ state: 'error', message: 'Network error. Check your connection and retry.' }); });
    return () => ctl.abort();
  }, [tool, n]);
  const reload = useCallback(() => { setV({ state: 'loading' }); setN(x => x + 1); }, []);
  return [v, reload] as const;
}
const PROBE_COLUMNS: Column<ProbeRow>[] = [
  { key: 'provider', header: 'Provider', rowHeader: true },
  { key: 'ok', header: 'Live probe', render: r => <StatusBadge tone={r.ok && r.fresh ? 'success' : r.ok ? 'pending' : 'failed'}>{probeLabel(r)}</StatusBadge> },
  { key: 'at', header: 'Probed at', render: r => (r.at ? new Date(r.at * 1000).toLocaleString() : 'Never') },
  { key: 'model', header: 'Model', render: r => r.model ?? '' },
  { key: 'latencyMs', header: 'Latency', render: r => (typeof r.latencyMs === 'number' ? `${r.latencyMs} ms` : '') },
  { key: 'detail', header: 'Detail' },
];
const INTEGRATION_COLUMNS: Column<Integration>[] = [
  { key: 'name', header: 'Integration', rowHeader: true },
  { key: 'servedBy', header: 'Served by' },
  { key: 'auth', header: 'Authentication' },
  { key: 'tools', header: 'Tools', render: r => r.tools.join(', ') || 'none yet' },
];
/** Integration health: recorded provider probes plus where each approved integration is served. Nothing here claims a live check it did not read. */
export default function AiHealth() {
  const [probes, reloadProbes] = useToolData<{ probes: ProbeRow[]; freshnessSeconds: number; note?: string }>('ws.provider_probes');
  const [integ, reloadInteg] = useToolData<{ integrations: Integration[]; note?: string }>('ws.integrations_catalog');
  return <section aria-label="Integration health">
    <h2>Provider probes</h2>
    <Status load={probes} retry={reloadProbes}>
      {probes.state === 'ready' && <>
        <p>Recorded results of real minimal calls. A probe older than {Math.round(probes.data.freshnessSeconds / 3600)} hours reads as stale. A provider with no row has never been probed.</p>
        <Table<ProbeRow> ariaLabel="Provider probes" caption="Provider probes" keyField="provider" columns={PROBE_COLUMNS} data={probes.data.probes} emptyMessage="No probe has been recorded." />
      </>}
    </Status>
    <h2>Integrations</h2>
    <Status load={integ} retry={reloadInteg}>
      {integ.state === 'ready' && <>
        <p>{integ.data.note}</p>
        <Table<Integration> ariaLabel="Integrations" caption="Approved integrations" keyField="id" columns={INTEGRATION_COLUMNS} data={integ.data.integrations} />
      </>}
    </Status>
    <Button size="sm" onClick={() => { reloadProbes(); reloadInteg(); }}>Refresh</Button>
  </section>;
}
