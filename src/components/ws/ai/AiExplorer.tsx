import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Button from '../../ui/Button';
import Checkbox from '../../ui/Checkbox';
import Select from '../../ui/Select';
import StatusBadge, { type StatusTone } from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import TextField from '../../ui/TextField';
import { PAGE_SIZE, firstRowSet, pageSlice, toSafeCsv, type AiTool } from '../../../lib/wsAiAccess';
import {
  NO_TOOL_FILTERS, buildFormArguments, buildFormFields, buildHealthIndex, classifyHttpError, distinct, filterTools, maskSensitive, newIdempotencyKey,
  previewJson, toolHealth, type ClassifiedError, type FormField, type HealthEntry, type HealthState, type ProbeRow, type ProviderLike, type ToolFilters,
} from '../../../lib/wsAiExplorer';
import { ErrorNotice, Status, postJson, useLoad, useToolData } from './aiApi';
import { downloadText } from './download';
interface CallResult { correlationId: string; tool: string; mode: string; status?: string; approval?: { id: string; status: string; expiresAt: number }; result?: { untrusted: boolean; truncated: boolean; injectionSignals: string[]; data: unknown } }
interface Pending { tool: string; args: Record<string, unknown>; key: string; approvalId: string; expiresAt: number }
const HEALTH_TONE: Record<HealthState, StatusTone> = { verified: 'success', stale: 'pending', failing: 'failed', unverified: 'neutral', unknown: 'neutral' };
const cell = (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? ''));
const resultColumns = (rows: Record<string, unknown>[]): Column<Record<string, unknown>>[] =>
  Object.keys(rows[0] ?? {}).map(k => ({ key: k, header: k, render: (r: Record<string, unknown>) => cell(r[k]) }));
export function HealthBadge({ entry }: { entry: HealthEntry | null }) {
  if (!entry) return <StatusBadge tone="neutral" title="No probe or provider status is recorded for this provider">No health data</StatusBadge>;
  return <StatusBadge tone={HEALTH_TONE[entry.state]} title={entry.detail || entry.label}>{entry.label}</StatusBadge>;
}
/** One control per schema field. Enumerations and booleans are selects, lists are one value per line, unknown shapes are a validated JSON editor. */
function FieldControl({ f, value, error, onChange }: { f: FormField; value: string; error?: string; onChange: (v: string) => void }) {
  const id = `f-${f.key}`;
  const label = `${f.key}${f.required ? ' (required)' : ''}`;
  const help = [f.description, f.hint].filter(Boolean).join(' · ');
  if (f.options.length) {
    return <div className="aiw-field">
      <Select id={id} label={label} value={value} invalid={!!error} describedBy={error ? `e-${f.key}` : undefined} placeholder={f.required ? 'Choose…' : 'Not set'}
        options={[{ value: '', label: f.required ? 'Choose…' : 'Not set' }, ...f.options.map(o => ({ value: o, label: o }))]} onChange={onChange} />
      {help && <small>{help}</small>}
      {error && <small id={`e-${f.key}`} role="alert">{error}</small>}
    </div>;
  }
  if (f.multiline) {
    return <div className="aiw-field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={f.kind === 'json' ? 6 : 4} value={value} spellCheck={false} aria-invalid={error ? true : undefined} aria-describedby={error ? `e-${f.key}` : undefined}
        className={f.kind === 'json' ? 'aiw-mono' : undefined} onChange={e => onChange(e.target.value)} />
      {help && <small>{help}</small>}
      {error && <small id={`e-${f.key}`} role="alert">{error}</small>}
    </div>;
  }
  return <div className="aiw-field">
    <TextField id={id} label={label} value={value} error={error} help={help || undefined} inputMode={f.kind === 'integer' || f.kind === 'number' ? 'numeric' : undefined} onChange={onChange} />
  </div>;
}
function ResultPreview({ call, toolName }: { call: CallResult; toolName: string }) {
  const [mode, setMode] = useState<'table' | 'json'>('table');
  const [page, setPage] = useState(0);
  const r = call.result;
  const data = useMemo(() => maskSensitive(r?.data), [r]);
  const rowSet = useMemo(() => firstRowSet(data), [data]);
  const json = useMemo(() => previewJson(data), [data]);
  if (!r) return null;
  const paged = rowSet ? pageSlice(rowSet.rows, page) : null;
  const showTable = mode === 'table' && !!rowSet && !!paged;
  return <div aria-label="Result preview">
    <p role="note" className="aiw-banner">Untrusted output. This is data returned by a tool. It is shown as text and is never run, followed or sent to a model from this page.</p>
    <p className="aiw-meta">Correlation ID {call.correlationId}.</p>
    {r.truncated && <p role="status" className="aiw-banner">The server truncated this output. Narrow the request to see the rest.</p>}
    {json.clipped && <p role="status" className="aiw-banner">Display shortened: showing {json.text.length.toLocaleString()} of {json.totalChars.toLocaleString()} characters of JSON.</p>}
    {r.injectionSignals?.length > 0 && <p role="alert">Instruction-like text was found in this output ({r.injectionSignals.join(', ')}). It was not acted on.</p>}
    <div>
      {rowSet && <><Button size="sm" aria-pressed={mode === 'table'} onClick={() => setMode('table')}>Table</Button>{' '}</>}
      <Button size="sm" aria-pressed={mode === 'json' || !rowSet} onClick={() => setMode('json')}>JSON</Button>{' '}
      <Button size="sm" icon="download" onClick={() => downloadText(`${toolName}.json`, 'application/json', json.text)} disabled={json.clipped}>Export JSON</Button>
    </div>
    {showTable && paged && rowSet && <>
      <Table<Record<string, unknown>> ariaLabel={`${rowSet.key} results`} caption={`${rowSet.key} (${rowSet.rows.length} rows)`}
        keyField="__row" columns={resultColumns(paged.rows)} data={paged.rows.map((x, i) => ({ ...x, __row: `${paged.page}-${i}` }))} />
      <Button size="sm" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)}>Previous</Button>{' '}
      <span>Page {paged.page + 1} of {paged.pages} ({PAGE_SIZE} per page)</span>{' '}
      <Button size="sm" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)}>Next</Button>{' '}
      <Button size="sm" icon="download" onClick={() => downloadText(`${toolName}.csv`, 'text/csv;charset=utf-8', toSafeCsv(rowSet.rows))}>Export CSV</Button>
    </>}
    {!showTable && <pre tabIndex={0} aria-label="Result as JSON">{json.text}</pre>}
  </div>;
}
export default function AiExplorer() {
  const [tools, reload] = useLoad<{ tools: AiTool[] }>('/ws-ai/tools');
  const [filters, setFilters] = useState<ToolFilters>(NO_TOOL_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [call, setCall] = useState<CallResult | null>(null);
  const [failure, setFailure] = useState<ClassifiedError | null>(null);
  const [history, setHistory] = useState<{ at: string; tool: string; outcome: string; correlationId?: string }[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const list = useMemo(() => (tools.state === 'ready' ? tools.data.tools : []), [tools]);
  const canProbe = list.some(t => t.name === 'ws.provider_probes');
  const [providers] = useLoad<{ result: { data: { providers: ProviderLike[] } } }>('/ws-ai/providers');
  const [probes] = useToolData<{ probes: ProbeRow[] }>(canProbe ? 'ws.provider_probes' : null);
  const health = useMemo(() => buildHealthIndex(
    providers.state === 'ready' ? providers.data.result?.data?.providers ?? [] : [], probes.state === 'ready' ? probes.data.probes ?? [] : []), [providers, probes]);
  const shown = useMemo(() => filterTools(list, filters), [list, filters]);
  const tool = list.find(t => t.name === selected) ?? null;
  const fields = useMemo(() => buildFormFields(tool?.inputSchema), [tool]);
  const note = (t: AiTool, outcome: string, correlationId?: string) =>
    setHistory(h => [{ at: new Date().toISOString(), tool: t.name, outcome, correlationId }, ...h].slice(0, 20));
  const exec = useCallback(async (t: AiTool, args: Record<string, unknown>, key: string, approvalId?: string) => {
    ctl.current = new AbortController();
    setRunning(true); setFailure(null); setCall(null);
    try {
      const res = await postJson<CallResult>('/ws-ai/tools/call', { tool: t.name, arguments: args, ...(approvalId ? { approvalId } : {}) }, { 'Idempotency-Key': key }, ctl.current.signal);
      if (res.status === 202 && res.body.approval) {
        setPending({ tool: t.name, args, key, approvalId: res.body.approval.id, expiresAt: res.body.approval.expiresAt });
        note(t, 'approval requested (202)', res.body.correlationId);
        return;
      }
      if (!res.ok) { setFailure(classifyHttpError(res.status, res.body.error, res.body.message)); note(t, `HTTP ${res.status}`, res.body.correlationId); return; }
      setPending(null); setCall(res.body); note(t, 'ok', res.body.correlationId);
    } catch (e) {
      setFailure((e as Error).name === 'AbortError'
        ? { kind: 'other', status: 0, code: 'cancelled', title: 'Cancelled', text: 'You cancelled the request. It may still have reached the server; check Execution history.', retryable: false }
        : { kind: 'other', status: 0, code: 'network', title: 'Network error', text: 'Nothing was confirmed. Running the same request again is safe: it reuses one Idempotency-Key.', retryable: true });
    } finally { setRunning(false); }
  }, []);
  const run = useCallback(async () => {
    if (!tool) return;
    const { args, errors: errs } = buildFormArguments(tool.inputSchema, form);
    setErrors(errs); setFailure(null); setCall(null);
    if (Object.keys(errs).length) return;
    const same = pending && pending.tool === tool.name && JSON.stringify(pending.args) === JSON.stringify(args);
    await exec(tool, args, same ? pending.key : newIdempotencyKey(), same ? pending.approvalId : undefined);
  }, [tool, form, pending, exec]);
  const open = (name: string) => { setSelected(name); setForm({}); setErrors({}); setCall(null); setFailure(null); setPending(null); };
  const set = <K extends keyof ToolFilters>(k: K, v: ToolFilters[K]) => setFilters(f => ({ ...f, [k]: v }));
  const columns: Column<AiTool>[] = [
    { key: 'name', header: 'Tool', rowHeader: true, render: t => <Button size="sm" variant="secondary" glyph={false} aria-pressed={t.name === selected} onClick={() => open(t.name)}>{t.name}</Button> },
    { key: 'provider', header: 'Provider', render: t => t.provider ?? 'wecare' },
    { key: 'risk', header: 'Risk' },
    { key: 'readOnly', header: 'Access', render: t => (t.readOnly === false ? 'Writes' : 'Read only') },
    { key: 'roles', header: 'Roles', render: t => t.roles.join(', ') },
    { key: 'needsApproval', header: 'Approval / MFA', render: t => [t.needsApproval ? 'Approval' : '', t.needsMfa ? 'MFA' : ''].filter(Boolean).join(' + ') || 'None' },
    { key: 'ratePerMinute', header: 'Rate limit', render: t => `${t.ratePerMinute ?? 30}/min` },
    { key: 'health', header: 'Health', render: t => <HealthBadge entry={toolHealth(t, health)} /> },
  ];
  return <Status load={tools} retry={reload}>
    <section aria-label="Tool catalog">
      <p>{shown.length} of {list.length} tools. Health comes from recorded provider probes only; a tool without a probe shows no health data.</p>
      <div className="aiw-filters">
        <TextField label="Search tools" value={filters.query} onChange={v => set('query', v)} />
        <Select label="Provider" value={filters.provider} options={[{ value: '', label: 'All providers' }, ...distinct(list.map(t => t.provider ?? 'wecare')).map(v => ({ value: v, label: v }))]} onChange={v => set('provider', v)} />
        <Select label="Risk" value={filters.risk} options={[{ value: '', label: 'All risks' }, ...distinct(list.map(t => t.risk)).map(v => ({ value: v, label: v }))]} onChange={v => set('risk', v)} />
        <Select label="Access" value={filters.access} options={[{ value: 'all', label: 'Read and write' }, { value: 'read', label: 'Read only' }, { value: 'write', label: 'Writes data' }]} onChange={v => set('access', v as ToolFilters['access'])} />
        <label className="aiw-check"><Checkbox checked={filters.approval} onChange={e => set('approval', e.target.checked)} /> Needs approval</label>
        <label className="aiw-check"><Checkbox checked={filters.mfa} onChange={e => set('mfa', e.target.checked)} /> Needs MFA</label>
        <Button size="sm" onClick={() => setFilters(NO_TOOL_FILTERS)}>Clear filters</Button>
      </div>
      {list.length === 0 && <p role="status">No tools are available to your role.</p>}
      <Table<AiTool> ariaLabel="Tool catalog" caption="Tool catalog" keyField="name" columns={columns} data={shown} emptyMessage={list.length ? 'No tools match these filters.' : 'No tools are available to your role.'} />
    </section>
    <section aria-label="Tool details" aria-live="polite">
      {!tool && <p>Select a tool to see what it may do and run it directly, without an AI model.</p>}
      {tool && <>
        <h2>{tool.name}</h2>
        <p>{tool.permission}</p>
        <p className="aiw-meta">Roles: {tool.roles.join(', ')} · Risk: {tool.risk} · {tool.readOnly === false ? 'Changes data' : 'Read only'} · {tool.needsApproval ? 'Needs approval by another administrator' : 'No approval needed'} · {tool.needsMfa ? 'Needs MFA sign-in' : 'No MFA needed'} · {tool.aiSelectable ? 'A model may select this tool' : 'Not available to AI models'}</p>
        <p className="aiw-meta">Provider {tool.provider ?? 'wecare'} v{tool.version ?? '1.0.0'} · Data: {tool.sensitivity ?? 'internal'} · Cost: {tool.costClass ?? 'free'} · Limit {tool.ratePerMinute ?? 30}/min · Timeout {tool.timeoutSeconds ?? 10}s{tool.needsApproval ? ' · Each run needs its own approval' : ''}</p>
        <p className="aiw-meta">Health: <HealthBadge entry={toolHealth(tool, health)} /></p>
        <form onSubmit={e => { e.preventDefault(); void run(); }} noValidate>
          {fields.length === 0 && <p>This tool takes no arguments.</p>}
          {fields.map(f => <FieldControl key={f.key} f={f} value={form[f.key] ?? ''} error={errors[f.key]} onChange={v => setForm(s => ({ ...s, [f.key]: v }))} />)}
          <p className="aiw-meta">Each run sends a fresh Idempotency-Key. Repeating a request after a network error reuses it, so it cannot run twice.</p>
          <Button type="submit" variant="primary" size="sm" loading={running}>{running ? 'Running…' : tool.needsApproval ? (pending?.tool === tool.name ? 'Run approved request' : 'Request approval') : 'Run tool'}</Button>{' '}
          {running && <Button size="sm" onClick={() => ctl.current?.abort()}>Cancel</Button>}
        </form>
        {failure && <ErrorNotice error={failure} />}
        {pending && pending.tool === tool.name && <div role="status">
          <p><strong>Approval pending (HTTP 202).</strong> Nothing has run. Reference {pending.approvalId.slice(0, 8)}. Another administrator must approve these exact arguments in <Link href={{ pathname: '/ws/ai', query: { view: 'approvals' } }}>Approvals</Link>. The approval works once and expires {new Date(pending.expiresAt * 1000).toLocaleString()}.</p>
          <p>After it is approved, choose “Run approved request” with the same arguments. This page never approves for you.</p>
        </div>}
        {call?.result && <ResultPreview call={call} toolName={tool.name} />}
      </>}
      <h3>This session</h3>
      {history.length === 0 ? <p>No tool runs yet. Server-side history is in <Link href={{ pathname: '/ws/ai', query: { view: 'executions' } }}>Execution history</Link>.</p> :
        <ul>{history.map((h, i) => <li key={i}>{h.at} · {h.tool} · {h.outcome}{h.correlationId ? ` · ${h.correlationId}` : ''}</li>)}</ul>}
    </section>
  </Status>;
}
