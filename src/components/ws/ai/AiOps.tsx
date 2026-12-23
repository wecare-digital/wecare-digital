import { useMemo, useState } from 'react';
import Button from '../../ui/Button';
import Select from '../../ui/Select';
import StatusBadge from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import TextField from '../../ui/TextField';
import { formatMicroUsd, providerStatusLabel } from '../../../lib/wsAiAccess';
import {
  NO_EXEC_FILTERS, buildHealthIndex, distinct, executionsToCsv, executionsToJson, filterExecutions, normalizeBudget, normalizeUsage,
  type BudgetRow, type ExecFilters, type ExecutionRow, type ProbeRow, type UsageModelRow,
} from '../../../lib/wsAiExplorer';
import { ErrorNotice, Status, useLoad, useToolData } from './aiApi';
import { HealthBadge } from './AiExplorer';
import { downloadText } from './download';
interface ExecRow extends ExecutionRow { key: string }
const EXEC_COLUMNS: Column<ExecRow>[] = [
  { key: 'at', header: 'When', rowHeader: true, render: r => (r.at ? new Date(r.at).toLocaleString() : '') },
  { key: 'tool', header: 'Tool' },
  { key: 'mode', header: 'Mode' },
  { key: 'decision', header: 'Decision' },
  { key: 'outcome', header: 'Outcome' },
  { key: 'risk', header: 'Risk' },
  { key: 'costMicroUsd', header: 'Cost', render: r => (r.costMicroUsd ? formatMicroUsd(r.costMicroUsd) : '') },
  { key: 'correlationId', header: 'Correlation ID' },
];
/** Execution history and audit. Export is built in the browser from the rows already fetched, through a fixed column allow-list. */
export function Executions() {
  const [res, reload] = useLoad<{ executions: ExecutionRow[] }>('/ws-ai/executions');
  const [f, setF] = useState<ExecFilters>(NO_EXEC_FILTERS);
  const all = useMemo(() => (res.state === 'ready' ? res.data.executions ?? [] : []), [res]);
  const shown = useMemo(() => filterExecutions(all, f), [all, f]);
  const opts = (k: keyof ExecutionRow, label: string) => [{ value: '', label }, ...distinct(all.map(r => r[k] as string | undefined)).map(v => ({ value: v, label: v }))];
  const set = (k: keyof ExecFilters, v: string) => setF(s => ({ ...s, [k]: v }));
  const stamp = new Date().toISOString().slice(0, 10);
  return <Status load={res} retry={reload}>
    <p>Your own tool and chat runs from the audit log. Arguments and prompts are never shown here; only a hash is recorded server-side. Exports contain only the columns shown below.</p>
    <div className="aiw-filters">
      <TextField label="Search tool or correlation ID" value={f.query} onChange={v => set('query', v)} />
      <Select label="Outcome" value={f.outcome} options={opts('outcome', 'All outcomes')} onChange={v => set('outcome', v)} />
      <Select label="Decision" value={f.decision} options={opts('decision', 'All decisions')} onChange={v => set('decision', v)} />
      <Select label="Risk" value={f.risk} options={opts('risk', 'All risks')} onChange={v => set('risk', v)} />
      <Select label="Mode" value={f.mode} options={opts('mode', 'All modes')} onChange={v => set('mode', v)} />
      <Button size="sm" onClick={() => setF(NO_EXEC_FILTERS)}>Clear filters</Button>
    </div>
    <p role="status">{shown.length} of {all.length} runs shown.</p>
    <Table<ExecRow> ariaLabel="Execution history" caption="Execution history" keyField="key" columns={EXEC_COLUMNS}
      data={shown.map((r, i) => ({ ...r, key: `${r.correlationId ?? 'run'}-${i}` }))} emptyMessage={all.length ? 'No runs match these filters.' : 'No runs recorded yet.'} />
    <Button size="sm" onClick={reload}>Refresh</Button>{' '}
    <Button size="sm" icon="download" disabled={!shown.length} onClick={() => downloadText(`ai-executions-${stamp}.csv`, 'text/csv;charset=utf-8', executionsToCsv(shown))}>Export CSV</Button>{' '}
    <Button size="sm" icon="download" disabled={!shown.length} onClick={() => downloadText(`ai-executions-${stamp}.json`, 'application/json', executionsToJson(shown))}>Export JSON</Button>
  </Status>;
}
interface ProviderRow { id: string; name: string; auth: string; status: string; detail: string; enabled: boolean }
interface HealthRow extends ProviderRow { probe?: ProbeRow }
/** Integration health: provider status from /ws-ai/providers plus the recorded probe evidence from ws.provider_probes. */
export function Providers() {
  const [res, reload] = useLoad<{ result: { data: { providers: ProviderRow[] } } }>('/ws-ai/providers');
  const [probes, reloadProbes] = useToolData<{ probes: ProbeRow[]; freshnessSeconds?: number }>('ws.provider_probes');
  const rows = useMemo(() => (res.state === 'ready' ? res.data.result.data.providers : []), [res]);
  const probeRows = useMemo(() => (probes.state === 'ready' ? probes.data.probes ?? [] : []), [probes]);
  const index = useMemo(() => buildHealthIndex(rows, probeRows), [rows, probeRows]);
  const data: HealthRow[] = rows.map(r => ({ ...r, probe: probeRows.find(p => p.provider === r.id) }));
  const columns: Column<HealthRow>[] = [
    { key: 'name', header: 'Provider', rowHeader: true },
    { key: 'status', header: 'Verified status', render: r => providerStatusLabel(r.status) },
    { key: 'health', header: 'Health', render: r => <HealthBadge entry={index[r.id] ?? null} /> },
    { key: 'probe', header: 'Last probe', render: r => (r.probe ? `${r.probe.ok ? 'Passed' : 'Failed'}${r.probe.at ? ` ${new Date(r.probe.at * 1000).toLocaleString()}` : ''}${r.probe.latencyMs ? `, ${r.probe.latencyMs} ms` : ''}${r.probe.model ? `, ${r.probe.model}` : ''}` : 'Never probed') },
    { key: 'auth', header: 'Authentication' },
    { key: 'detail', header: 'Detail' },
  ];
  return <Status load={res} retry={reload}>
    <p>Status comes from credential metadata and recorded live probes. A provider shows as healthy only after a successful probe inside the freshness window{probes.state === 'ready' && probes.data.freshnessSeconds ? ` (${Math.round(probes.data.freshnessSeconds / 3600)} hours)` : ''}. Secret values are never sent to the browser.</p>
    {probes.state === 'error' && <><p>Probe evidence is unavailable, so health below is credential status only.</p><ErrorNotice error={probes.error} retry={reloadProbes} /></>}
    {probes.state === 'loading' && <p role="status">Loading probe evidence…</p>}
    <Table<HealthRow> ariaLabel="Integration health" caption="Integration health" keyField="id" data={data} columns={columns} />
  </Status>;
}
const usd = (n: number) => formatMicroUsd(n);
const BUDGET_TEXT: Record<BudgetRow['state'], string> = { ok: 'Within limit', near: 'Close to the limit', over: 'Limit reached', no_limit: 'No limit configured' };
/** Usage and budget panel: ws.ai_usage_summary and ws.ai_budget_status, each with its own loading and error state. */
export function Usage() {
  const [usage, reloadUsage] = useToolData<unknown>('ws.ai_usage_summary', { limit: 500 });
  const [budget, reloadBudget] = useToolData<unknown>('ws.ai_budget_status');
  const u = useMemo(() => normalizeUsage(usage.state === 'ready' ? usage.data : null), [usage]);
  const b = useMemo(() => normalizeBudget(budget.state === 'ready' ? budget.data : null), [budget]);
  const usageCols: Column<UsageModelRow>[] = [
    { key: 'model', header: 'Model', rowHeader: true }, { key: 'calls', header: 'Calls' },
    { key: 'costMicroUsd', header: 'Cost', render: r => usd(r.costMicroUsd) },
  ];
  const budgetCols: Column<BudgetRow>[] = [
    { key: 'label', header: 'Period', rowHeader: true },
    { key: 'spentMicroUsd', header: 'Spent', render: r => usd(r.spentMicroUsd) },
    { key: 'limitMicroUsd', header: 'Limit', render: r => (r.limitMicroUsd === null ? 'None' : usd(r.limitMicroUsd)) },
    { key: 'percent', header: 'Used', render: r => (r.percent === null ? '' : `${r.percent}%`) },
    { key: 'state', header: 'State', render: r => <StatusBadge tone={r.state === 'over' ? 'failed' : r.state === 'near' ? 'pending' : r.state === 'ok' ? 'success' : 'neutral'}>{BUDGET_TEXT[r.state]}</StatusBadge> },
  ];
  return <div>
    <section aria-label="Budget">
      <h2>Budget</h2>
      {budget.state === 'loading' && <p role="status">Loading budget…</p>}
      {budget.state === 'error' && <ErrorNotice error={budget.error} retry={reloadBudget} />}
      {budget.state === 'ready' && <>
        <p>Spend against the limits the platform enforces. Amounts are estimates in US dollars.</p>
        <Table<BudgetRow> ariaLabel="AI budget" caption="AI budget" keyField="id" columns={budgetCols} data={b} emptyMessage="No budget data returned." />
      </>}
    </section>
    <section aria-label="Usage">
      <h2>Usage</h2>
      {usage.state === 'loading' && <p role="status">Loading usage…</p>}
      {usage.state === 'error' && <ErrorNotice error={usage.error} retry={reloadUsage} />}
      {usage.state === 'ready' && <>
        <p>{u.sampled} recent AI calls for {u.scope}, total {usd(u.totalCostMicroUsd)}. This is a sample, not a full ledger. A model without a configured price cannot be called.</p>
        <Table<UsageModelRow> ariaLabel="AI usage by model" caption="AI usage by model" keyField="model" columns={usageCols} data={u.rows} emptyMessage="No AI calls recorded yet." />
      </>}
    </section>
  </div>;
}
