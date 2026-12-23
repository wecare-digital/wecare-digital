import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import Button from '../../ui/Button';
import Select from '../../ui/Select';
import Table, { type Column } from '../../ui/Table';
import {
  PAGE_SIZE, WS_AI_VIEWS, apiErrorMessage, buildToolArguments, canUseAiChat, firstRowSet, formatMicroUsd, pageSlice, providerStatusLabel,
  resolveWsAiView, toSafeCsv, type AiTool,
} from '../../../lib/wsAiAccess';
import { useUserRole } from '../../../hooks/useUserRole';
import { Status, newId, postJson, useLoad } from './aiApi';
const AiChat = dynamic(() => import('./AiChat'), { ssr: false });
const AiApprovals = dynamic(() => import('./AiApprovals'), { ssr: false });
interface ProviderRow { id: string; name: string; auth: string; status: string; detail: string; enabled: boolean; storage?: { locator: string | null; present: boolean | null } }
interface CallResult { correlationId: string; tool: string; mode: string; status?: string; approval?: { id: string; status: string; expiresAt: number }; result?: { untrusted: boolean; truncated: boolean; injectionSignals: string[]; data: unknown } }
interface HistoryRow { at: string; tool: string; outcome: string; correlationId?: string }
interface ExecRow { at: string; tool: string; mode: string; decision: string; outcome: string; risk: string; correlationId: string; costMicroUsd?: number }
const cell = (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? ''));
const resultColumns = (rows: Record<string, unknown>[]): Column<Record<string, unknown>>[] =>
  Object.keys(rows[0] ?? {}).map(k => ({ key: k, header: k, render: (r: Record<string, unknown>) => cell(r[k]) }));
const PROVIDER_COLUMNS: Column<ProviderRow>[] = [
  { key: 'name', header: 'Provider', rowHeader: true },
  { key: 'status', header: 'Verified status', render: r => providerStatusLabel(r.status) },
  { key: 'auth', header: 'Authentication' },
  { key: 'detail', header: 'Detail' },
];

function ToolExplorer() {
  const [tools, reload] = useLoad<{ tools: AiTool[] }>('/ws-ai/tools');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CallResult | null>(null);
  const [failure, setFailure] = useState('');
  const [page, setPage] = useState(0);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [pending, setPending] = useState<{ tool: string; args: Record<string, unknown>; key: string; approvalId: string; expiresAt: number } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const list = useMemo(() => (tools.state === 'ready' ? tools.data.tools : []), [tools]);
  const shown = useMemo(() => { const q = query.trim().toLowerCase(); return q ? list.filter(t => `${t.name} ${t.permission}`.toLowerCase().includes(q)) : list; }, [list, query]);
  const tool = list.find(t => t.name === selected) ?? null;
  const rowSet = result?.result ? firstRowSet(result.result.data) : null;

  const exec = useCallback(async (t: AiTool, args: Record<string, unknown>, key: string, approvalId?: string) => {
    ctl.current = new AbortController();
    setRunning(true); setFailure(''); setResult(null);
    try {
      const res = await postJson<CallResult>('/ws-ai/tools/call', { tool: t.name, arguments: args, ...(approvalId ? { approvalId } : {}) }, { 'Idempotency-Key': key }, ctl.current.signal);
      if (res.status === 202 && res.body.approval) {
        setPending({ tool: t.name, args, key, approvalId: res.body.approval.id, expiresAt: res.body.approval.expiresAt });
        setHistory(h => [{ at: new Date().toISOString(), tool: t.name, outcome: 'approval requested', correlationId: res.body.correlationId }, ...h].slice(0, 20));
        return;
      }
      if (!res.ok) { setFailure(`${res.body.message || `The request failed (HTTP ${res.status}).`} (${res.body.error ?? res.status})`); setHistory(h => [{ at: new Date().toISOString(), tool: t.name, outcome: `HTTP ${res.status}` }, ...h].slice(0, 20)); return; }
      setPending(null); setResult(res.body); setPage(0);
      setHistory(h => [{ at: new Date().toISOString(), tool: t.name, outcome: 'ok', correlationId: res.body.correlationId }, ...h].slice(0, 20));
    } catch (e) {
      setFailure((e as Error).name === 'AbortError' ? 'Cancelled.' : 'Network error. Nothing was confirmed; retrying with the same request is safe because it carries one Idempotency-Key.');
    } finally { setRunning(false); }
  }, []);
  const run = useCallback(async () => {
    if (!tool) return;
    const { args, errors: errs } = buildToolArguments(tool.inputSchema, form);
    setErrors(errs); setFailure(''); setResult(null);
    if (Object.keys(errs).length) return;
    const sameAsPending = pending && pending.tool === tool.name && JSON.stringify(pending.args) === JSON.stringify(args);
    await exec(tool, args, sameAsPending ? pending.key : newId(), sameAsPending ? pending.approvalId : undefined);
  }, [tool, form, pending, exec]);
  const exportCsv = () => {
    if (!rowSet) return;
    const url = URL.createObjectURL(new Blob([toSafeCsv(rowSet.rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${tool?.name ?? 'result'}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const paged = rowSet ? pageSlice(rowSet.rows, page) : null;

  return <Status load={tools} retry={reload}>
    <div className="aiw-grid">
      <section aria-label="Tool catalog">
        <label htmlFor="aiw-search">Search tools</label>
        <input id="aiw-search" type="search" value={query} onChange={e => setQuery(e.target.value)} />
        {shown.length === 0 && <p role="status">{list.length ? 'No tools match.' : 'No tools are available to your role.'}</p>}
        <ul className="aiw-list">{shown.map(t => <li key={t.name}>
          <Button variant="secondary" glyph={false} aria-pressed={t.name === selected} onClick={() => { setSelected(t.name); setForm({}); setErrors({}); setResult(null); setFailure(''); setPending(null); }}>
            <strong>{t.name}</strong><span>{t.risk}{t.needsApproval ? ' · approval' : ''}{t.needsMfa ? ' · MFA' : ''}</span>
          </Button></li>)}</ul>
      </section>
      <section aria-label="Tool details" aria-live="polite">
        {!tool && <p>Select a tool to see what it may do and run it directly, without an AI model.</p>}
        {tool && <>
          <h2>{tool.name}</h2>
          <p>{tool.permission}</p>
          <p className="aiw-meta">Roles: {tool.roles.join(', ')} · Risk: {tool.risk} · {tool.readOnly === false ? 'Changes data' : 'Read only'} · {tool.aiSelectable ? 'A model may select this tool' : 'Not available to AI models'}</p>
          <p className="aiw-meta">Provider {tool.provider ?? 'wecare'} v{tool.version ?? '1.0.0'} · Data: {tool.sensitivity ?? 'internal'} · Cost: {tool.costClass ?? 'free'} · Limit {tool.ratePerMinute ?? 30}/min · Timeout {tool.timeoutSeconds ?? 10}s{tool.needsApproval ? ' · Needs another administrator’s approval' : ''}{tool.tenantScoped ? ' · Tenant scoped' : ''}</p>
          <form onSubmit={e => { e.preventDefault(); void run(); }} noValidate>
            {Object.entries(tool.inputSchema.properties ?? {}).map(([k, p]) => {
              const options = p.type === 'boolean' ? ['true', 'false'] : (p.enum as unknown[] | undefined)?.map(String);
              const common = { id: `f-${k}`, 'aria-invalid': errors[k] ? true : undefined, 'aria-describedby': errors[k] ? `e-${k}` : undefined } as const;
              return <div key={k} className="aiw-field">
                {!options && <label htmlFor={`f-${k}`}>{k}{tool.inputSchema.required?.includes(k) ? ' (required)' : ''}</label>}
                {options
                  ? <Select id={`f-${k}`} label={k} value={form[k] ?? ''} invalid={!!errors[k]} describedBy={errors[k] ? `e-${k}` : undefined} placeholder={tool.inputSchema.required?.includes(k) ? 'Choose…' : 'Not set'}
                      options={[{ value: '', label: tool.inputSchema.required?.includes(k) ? 'Choose…' : 'Not set' }, ...options.map(o => ({ value: o, label: o }))]} onChange={v => setForm(f => ({ ...f, [k]: v }))} />
                  : <input {...common} value={form[k] ?? ''} inputMode={p.type === 'integer' || p.type === 'number' ? 'numeric' : undefined} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />}
                {p.description && <small>{p.description}</small>}
                {errors[k] && <small id={`e-${k}`} role="alert">{errors[k]}</small>}
              </div>;
            })}
            <Button type="submit" variant="primary" size="sm" loading={running}>{running ? 'Running…' : tool.needsApproval ? (pending?.tool === tool.name ? 'Run approved request' : 'Request approval') : 'Run tool'}</Button>{' '}
            {running && <Button size="sm" onClick={() => ctl.current?.abort()}>Cancel</Button>}
          </form>
          {failure && <p role="alert">{failure}</p>}
          {pending && pending.tool === tool.name && <p role="status">Approval requested (reference {pending.approvalId.slice(0, 8)}). It runs only after another administrator approves these exact arguments, once, before {new Date(pending.expiresAt * 1000).toLocaleTimeString()}. Follow it under <Link href={{ pathname: '/ws/ai', query: { view: 'approvals' } }}>Approvals</Link>, then press “Run approved request” with the same values.</p>}
          {result?.result && <div>
            <p className="aiw-meta">Correlation ID {result.correlationId}. Output is treated as untrusted data.{result.result!.truncated ? ' Output was truncated.' : ''}</p>
            {result.result!.injectionSignals.length > 0 && <p role="alert">Instruction-like text was found in this output ({result.result!.injectionSignals.join(', ')}). It was not acted on.</p>}
            {paged && rowSet && <>
              <Table<Record<string, unknown>> ariaLabel={`${rowSet.key} results`} caption={`${rowSet.key} (${rowSet.rows.length} rows)`}
                keyField="__row" columns={resultColumns(paged.rows)} data={paged.rows.map((r, i) => ({ ...r, __row: `${paged.page}-${i}` }))} />
              <Button size="sm" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)}>Previous</Button>{' '}
              <span>Page {paged.page + 1} of {paged.pages} ({PAGE_SIZE} per page)</span>{' '}
              <Button size="sm" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)}>Next</Button>{' '}
              <Button size="sm" icon="download" onClick={exportCsv}>Export CSV</Button>
            </>}
            {!rowSet && <pre tabIndex={0} aria-label="Result">{JSON.stringify(result.result!.data, null, 2)}</pre>}
          </div>}
        </>}
        <h3>This session</h3>
        {history.length === 0 ? <p>No tool runs yet. Server-side history is in the audit log.</p> :
          <ul>{history.map((h, i) => <li key={i}>{h.at} · {h.tool} · {h.outcome}{h.correlationId ? ` · ${h.correlationId}` : ''}</li>)}</ul>}
      </section>
    </div>
  </Status>;
}

function Providers() {
  const [res, reload] = useLoad<{ result: { data: { providers: ProviderRow[] } } }>('/ws-ai/providers');
  const rows = res.state === 'ready' ? res.data.result.data.providers : [];
  return <Status load={res} retry={reload}>
    <p>Status comes from credential metadata and recorded live probes. A provider shows as connected only after a successful probe in the last 24 hours. Secret values are never sent to the browser.</p>
    <Table<ProviderRow> ariaLabel="Model providers" caption="Model providers" keyField="id" data={rows} columns={PROVIDER_COLUMNS} />
  </Status>;
}

function Usage() {
  const [res, reload] = useLoad<{ tools?: AiTool[] }>('/ws-ai/tools');
  const can = (n: string) => res.state === 'ready' && !!res.data.tools?.some(t => t.name === n);
  return <Status load={res} retry={reload}>
    <p>Usage and cost are read through the same tools as everything else. Open them in MCP Explorer:</p>
    <ul>
      {can('ws.ai_usage_summary') && <li><Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>ws.ai_usage_summary</Link> (AI calls and cost by model, from chat requests)</li>}
      {can('ws.audit_recent') && <li><Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>ws.audit_recent</Link> (recent audit events, administrators)</li>}
    </ul>
    <p>Spend is limited per day (and optionally per person) by configuration. A model without a configured price cannot be called.</p>
  </Status>;
}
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
function Executions() {
  const [res, reload] = useLoad<{ executions: ExecRow[] }>('/ws-ai/executions');
  return <Status load={res} retry={reload}>
    <p>Your own tool and chat runs from the audit log. Arguments and prompts are never shown here; only a hash is recorded.</p>
    <Table<ExecRow> ariaLabel="Execution history" caption="Execution history" keyField="correlationId" columns={EXEC_COLUMNS}
      data={res.state === 'ready' ? res.data.executions.map((r, i) => ({ ...r, correlationId: `${r.correlationId ?? 'run'}-${i}` })) : []} emptyMessage="No runs recorded yet." />
    <Button size="sm" onClick={reload}>Refresh</Button>
  </Status>;
}
export default function AiWorkspace() {
  const router = useRouter();
  const view = resolveWsAiView(router.query.view);
  const { role, loading } = useUserRole();
  return <section aria-label="AI Workspace">
    <h1>AI Workspace</h1>
    <nav className="aiw-tabs" aria-label="AI Workspace sections">
      {WS_AI_VIEWS.map(v => <Link key={v.id} href={{ pathname: '/ws/ai', query: { view: v.id } }} aria-current={view === v.id ? 'page' : undefined}>{v.label}</Link>)}
    </nav>
    {view === 'chat' && (loading ? <p role="status">Checking access…</p> : canUseAiChat(role) ? <AiChat /> :
      <p role="alert">Your role cannot use AI chat. You can still read tool results in <Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>MCP Explorer</Link>.</p>)}
    {view === 'tools' && <ToolExplorer />}
    {view === 'executions' && <Executions />}
    {view === 'approvals' && <AiApprovals />}
    {view === 'providers' && <Providers />}
    {view === 'usage' && <Usage />}
    <style jsx>{`
      .aiw-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 16px}
      .aiw-tabs :global(a){display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text-muted);text-decoration:none}
      .aiw-tabs :global(a[aria-current="page"]){background:var(--public-action-secondary-fill);color:var(--text-primary);font-weight:700}
      .aiw-tabs :global(a:focus-visible),section :global(button:focus-visible),section :global(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
      .aiw-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
      @media (min-width:900px){.aiw-grid{grid-template-columns:320px minmax(0,1fr)}}
      .aiw-list{list-style:none;margin:8px 0;padding:0;display:grid;gap:6px}
      .aiw-list :global(button){width:100%;min-height:44px;text-align:left;display:flex;flex-direction:column;border:1px solid var(--border);border-radius:8px;background:var(--surface);padding:8px 12px}
      .aiw-list :global(button[aria-pressed="true"]){background:var(--public-action-secondary-fill)}
      .aiw-field{display:grid;gap:4px;margin-bottom:12px}
      .aiw-field :global(input),#aiw-search{min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;width:100%}
      .aiw-meta{color:var(--text-muted);font-size:.9em}
      section :global(pre){overflow:auto;max-height:420px;padding:12px;border:1px solid var(--border);border-radius:8px}
    `}</style>
  </section>;
}
