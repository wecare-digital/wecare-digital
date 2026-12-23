import { useMemo, useState } from 'react';
import Button from '../../ui/Button';
import Select from '../../ui/Select';
import Table, { type Column } from '../../ui/Table';
import { NO_EXEC_FILTER, cleanExecutionRows, distinct, filterExecutions, formatMicroUsd, toJsonExport, toSafeCsv, type ExecFilter } from '../../../lib/wsAiAccess';
import { Status, useLoad } from './aiApi';
import { downloadText } from './AiResult';
export interface ExecRow { at: string; tool: string; mode: string; decision: string; outcome: string; risk: string; correlationId: string; costMicroUsd?: number }
const COLUMNS: Column<ExecRow>[] = [
  { key: 'at', header: 'When', rowHeader: true, render: r => (r.at ? new Date(r.at).toLocaleString() : '') },
  { key: 'tool', header: 'Tool' },
  { key: 'mode', header: 'Mode' },
  { key: 'decision', header: 'Decision' },
  { key: 'outcome', header: 'Outcome' },
  { key: 'risk', header: 'Risk' },
  { key: 'costMicroUsd', header: 'Cost', render: r => (r.costMicroUsd ? formatMicroUsd(r.costMicroUsd) : '') },
  { key: 'correlationId', header: 'Correlation ID', render: r => r.correlationId.replace(/-\d+$/, '') },
];
const opts = (label: string, values: string[]) => [{ value: '', label }, ...values.map(v => ({ value: v, label: v }))];
/** The caller's own runs from the audit log, with search, filters and client-side export. */
export default function AiExecutions() {
  const [res, reload] = useLoad<{ executions: ExecRow[] }>('/ws-ai/executions');
  const [f, setF] = useState<ExecFilter>(NO_EXEC_FILTER);
  const all = useMemo(() => (res.state === 'ready' ? res.data.executions.map((r, i) => ({ ...r, correlationId: `${r.correlationId ?? 'run'}-${i}` })) : []), [res]);
  const shown = useMemo(() => filterExecutions(all, f), [all, f]);
  // Export goes through a fixed column allow-list, so an unexpected field in the API response can never reach a file.
  const plain = cleanExecutionRows(shown.map(r => ({ ...r, correlationId: r.correlationId.replace(/-\d+$/, '') })));
  const stamp = new Date().toISOString().slice(0, 10);
  return <Status load={res} retry={reload}>
    <p>Your own tool and chat runs from the audit log. Arguments and prompts are never shown here; only a hash is recorded.</p>
    <div role="group" aria-label="Execution filters" className="aiw-filters">
      <label htmlFor="aiw-exec-q">Search tool or correlation ID</label>
      <input id="aiw-exec-q" type="search" value={f.query} onChange={e => setF({ ...f, query: e.target.value })} />
      <Select label="Outcome" value={f.outcome} options={opts('Any outcome', distinct(all.map(r => r.outcome)))} onChange={v => setF({ ...f, outcome: v })} />
      <Select label="Decision" value={f.decision} options={opts('Any decision', distinct(all.map(r => r.decision)))} onChange={v => setF({ ...f, decision: v })} />
      <Select label="Risk" value={f.risk} options={opts('Any risk', distinct(all.map(r => r.risk)))} onChange={v => setF({ ...f, risk: v })} />
    </div>
    <p role="status">{shown.length} of {all.length} runs shown.</p>
    <Table<ExecRow> ariaLabel="Execution history" caption="Execution history" keyField="correlationId" columns={COLUMNS} data={shown} emptyMessage={all.length ? 'No runs match these filters.' : 'No runs recorded yet.'} />
    <Button size="sm" onClick={reload}>Refresh</Button>{' '}
    <Button size="sm" icon="download" disabled={!shown.length} onClick={() => downloadText(`ai-executions-${stamp}.json`, toJsonExport(plain), 'application/json;charset=utf-8')}>Export JSON</Button>{' '}
    <Button size="sm" icon="download" disabled={!shown.length} onClick={() => downloadText(`ai-executions-${stamp}.csv`, toSafeCsv(plain), 'text/csv;charset=utf-8')}>Export CSV</Button>
    <style jsx>{`
      .aiw-filters{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));margin:8px 0;align-items:end}
      #aiw-exec-q{min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;width:100%}
    `}</style>
  </Status>;
}
