import { useCallback, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import Button from '../../ui/Button';
import Checkbox from '../../ui/Checkbox';
import Select from '../../ui/Select';
import StatusBadge from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import TextField from '../../ui/TextField';
import { NO_TOOL_FILTER, buildFormFields, buildToolArguments, classifyHttpError, distinct, filterTools, healthLabel, type AiTool, type ClassifiedError, type FormField, type ToolFilter } from '../../../lib/wsAiAccess';
import { ErrorNotice, Status, newId, postJson, useLoad } from './aiApi';
const AiResult = dynamic(() => import('./AiResult'), { ssr: false });
interface CallResult { correlationId: string; tool: string; mode: string; status?: string; approval?: { id: string; status: string; expiresAt: number }; result?: { untrusted: boolean; truncated: boolean; injectionSignals: string[]; data: unknown } }
interface Pending { tool: string; args: Record<string, unknown>; key: string; approvalId: string; expiresAt: number }
const healthTone = (t: AiTool) => (t.healthStatus === 'ok' ? 'success' : t.healthStatus === 'degraded' ? 'failed' : 'neutral');
const HEALTH_TEXT = { ok: 'Healthy', degraded: 'Last run failed', unknown: 'No run yet' } as const;
/** Per-tool health comes from the registry's own run counters, not from a probe. It says nothing until the tool has run. */
const HealthBadge = ({ tool }: { tool: AiTool }) => <StatusBadge tone={healthTone(tool)} title={healthLabel(tool)}>{HEALTH_TEXT[tool.healthStatus ?? 'unknown']}</StatusBadge>;
/** One control per schema field. Enumerations and booleans are selects, lists are one value per line, unknown shapes are a validated JSON editor. */
export function FieldControl({ f, value, error, onChange }: { f: FormField; value: string; error?: string; onChange: (v: string) => void }) {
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
export default function AiExplorer() {
  const [tools, reload] = useLoad<{ tools: AiTool[] }>('/ws-ai/tools');
  const [filters, setFilters] = useState<ToolFilter>(NO_TOOL_FILTER);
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
    const { args, errors: errs } = buildToolArguments(tool.inputSchema, form);
    setErrors(errs); setFailure(null); setCall(null);
    if (Object.keys(errs).length) return;
    const same = pending && pending.tool === tool.name && JSON.stringify(pending.args) === JSON.stringify(args);
    await exec(tool, args, same ? pending.key : newId(), same ? pending.approvalId : undefined);
  }, [tool, form, pending, exec]);
  const open = (name: string) => { setSelected(name); setForm({}); setErrors({}); setCall(null); setFailure(null); setPending(null); };
  const set = <K extends keyof ToolFilter>(k: K, v: ToolFilter[K]) => setFilters(f => ({ ...f, [k]: v }));
  const columns: Column<AiTool>[] = [
    { key: 'name', header: 'Tool', rowHeader: true, render: t => <Button size="sm" variant="secondary" glyph={false} aria-pressed={t.name === selected} onClick={() => open(t.name)}>{t.name}</Button> },
    { key: 'provider', header: 'Provider', render: t => t.provider ?? 'wecare' },
    { key: 'risk', header: 'Risk' },
    { key: 'readOnly', header: 'Access', render: t => (t.readOnly === false ? 'Writes' : 'Read only') },
    { key: 'roles', header: 'Roles', render: t => t.roles.join(', ') },
    { key: 'needsApproval', header: 'Approval / MFA', render: t => [t.needsApproval ? 'Approval' : '', t.needsMfa ? 'MFA' : ''].filter(Boolean).join(' + ') || 'None' },
    { key: 'ratePerMinute', header: 'Rate limit', render: t => `${t.ratePerMinute ?? 30}/min` },
    { key: 'health', header: 'Health', render: t => <HealthBadge tool={t} /> },
  ];
  return <Status load={tools} retry={reload}>
    <section aria-label="Tool catalog">
      <p role="status">{shown.length} of {list.length} tools shown. Health is each tool’s own last-run record; a tool that has never run shows no health.</p>
      <div className="aiw-filters">
        <TextField label="Search tools" value={filters.query} onChange={v => set('query', v)} />
        <Select label="Provider" value={filters.provider} options={[{ value: '', label: 'All providers' }, ...distinct(list.map(t => t.provider ?? 'wecare')).map(v => ({ value: v, label: v }))]} onChange={v => set('provider', v)} />
        <Select label="Risk" value={filters.risk} options={[{ value: '', label: 'All risks' }, ...distinct(list.map(t => t.risk)).map(v => ({ value: v, label: v }))]} onChange={v => set('risk', v)} />
        <Select label="Access" value={filters.classification} options={[{ value: '', label: 'Read and write' }, { value: 'read', label: 'Read only' }, { value: 'write', label: 'Writes data' }]} onChange={v => set('classification', v)} />
        <label className="aiw-check"><Checkbox checked={!!filters.approval} onChange={e => set('approval', e.target.checked)} /> Needs approval</label>
        <label className="aiw-check"><Checkbox checked={!!filters.mfa} onChange={e => set('mfa', e.target.checked)} /> Needs MFA</label>
        <Button size="sm" onClick={() => setFilters(NO_TOOL_FILTER)}>Clear filters</Button>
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
        <p className="aiw-meta">Health: <HealthBadge tool={tool} />{tool.credentialLocator ? ` · Credential: ${tool.credentialLocator} (name only)` : ''}{tool.classification ? ` · ${tool.classification === 'read' ? 'Read' : 'Write'}` : ''}{tool.tenantScoped ? ' · Tenant scoped' : ''}</p>
        {tool.requiredPermissions && tool.requiredPermissions.length > 0 && <p className="aiw-meta">Required: {tool.requiredPermissions.join(' · ')}</p>}
        <details><summary>Schemas</summary>
          <pre tabIndex={0} aria-label="Input schema">{JSON.stringify(tool.inputSchema, null, 2)}</pre>
          {tool.outputSchema && <pre tabIndex={0} aria-label="Output schema">{JSON.stringify(tool.outputSchema, null, 2)}</pre>}
        </details>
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
        {call?.result && <div>
          <p role="note" className="aiw-banner">Untrusted output. This is data returned by a tool. It is shown as text and is never run, followed or sent to a model from this page.</p>
          <p className="aiw-meta">Correlation ID {call.correlationId}.</p>
          {(call.result.injectionSignals?.length ?? 0) > 0 && <p role="alert">Instruction-like text was found in this output ({call.result.injectionSignals.join(', ')}). It was not acted on.</p>}
          <AiResult data={call.result.data} name={tool.name} truncated={call.result.truncated} />
        </div>}
      </>}
      <h3>This session</h3>
      {history.length === 0 ? <p>No tool runs yet. Server-side history is in <Link href={{ pathname: '/ws/ai', query: { view: 'executions' } }}>Execution history</Link>.</p> :
        <ul>{history.map((h, i) => <li key={i}>{h.at} · {h.tool} · {h.outcome}{h.correlationId ? ` · ${h.correlationId}` : ''}</li>)}</ul>}
    </section>
  </Status>;
}
