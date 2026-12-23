import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { authFetch } from '../../../api/client';
import Button from '../../ui/Button';
import Table, { type Column } from '../../ui/Table';
import { API_BASE } from '../../../config/constants';
import {
  PAGE_SIZE, WS_AI_VIEWS, apiUnavailableMessage, buildToolArguments, firstRowSet, pageSlice, resolveWsAiView, toSafeCsv,
  type AiTool,
} from '../../../lib/wsAiAccess';

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };
interface ProviderRow { id: string; name: string; method: string; status: string; detail: string; enabled: boolean; storage?: { locator: string | null; present: boolean | null } }
interface CallResult { correlationId: string; tool: string; mode: string; result: { untrusted: boolean; truncated: boolean; injectionSignals: string[]; data: unknown } }
interface HistoryRow { at: string; tool: string; outcome: string; correlationId?: string }

async function getJson<T>(path: string, signal?: AbortSignal): Promise<Load<T>> {
  try {
    const res = await authFetch(`${API_BASE}${path}`, { signal });
    if (!res.ok) return { state: 'error', message: apiUnavailableMessage(res.status) };
    return { state: 'ready', data: (await res.json()) as T };
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { state: 'loading' };
    return { state: 'error', message: 'Network error. Check your connection and retry.' };
  }
}

function useLoad<T>(path: string) {
  const [value, setValue] = useState<Load<T>>({ state: 'loading' });
  const [n, setN] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    void getJson<T>(path, ctl.signal).then(v => { if (!ctl.signal.aborted) setValue(v); });
    return () => ctl.abort();
  }, [path, n]);
  return [value, () => { setValue({ state: 'loading' }); setN(x => x + 1); }] as const;
}

function Status({ load, retry, children }: { load: Load<unknown>; retry: () => void; children: React.ReactNode }) {
  if (load.state === 'loading') return <p role="status">Loading…</p>;
  if (load.state === 'error') return <div role="alert"><p>{load.message}</p><Button size="sm" onClick={retry}>Retry</Button></div>;
  return <>{children}</>;
}

const cell = (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? ''));
const resultColumns = (rows: Record<string, unknown>[]): Column<Record<string, unknown>>[] =>
  Object.keys(rows[0] ?? {}).map(k => ({ key: k, header: k, render: (r: Record<string, unknown>) => cell(r[k]) }));
const PROVIDER_COLUMNS: Column<ProviderRow>[] = [
  { key: 'name', header: 'Provider', rowHeader: true },
  { key: 'status', header: 'Status', render: r => r.status.replace('_', ' ') },
  { key: 'method', header: 'Authentication' },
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
  const ctl = useRef<AbortController | null>(null);
  const list = useMemo(() => (tools.state === 'ready' ? tools.data.tools : []), [tools]);
  const shown = useMemo(() => { const q = query.trim().toLowerCase(); return q ? list.filter(t => `${t.name} ${t.permission}`.toLowerCase().includes(q)) : list; }, [list, query]);
  const tool = list.find(t => t.name === selected) ?? null;
  const rowSet = result ? firstRowSet(result.result.data) : null;

  const run = useCallback(async () => {
    if (!tool) return;
    const { args, errors: errs } = buildToolArguments(tool.inputSchema, form);
    setErrors(errs); setFailure(''); setResult(null);
    if (Object.keys(errs).length) return;
    if (tool.needsApproval) { setFailure('This tool changes state and needs a signed approval for these exact arguments. Approval entry is not available in this release.'); return; }
    ctl.current = new AbortController();
    setRunning(true);
    try {
      const res = await authFetch(`${API_BASE}/ws-ai/tools/call`, { method: 'POST', signal: ctl.current.signal, body: JSON.stringify({ tool: tool.name, arguments: args, mode: 'direct' }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setFailure(`${apiUnavailableMessage(res.status)}${body?.message ? ' ' + body.message : ''}`); setHistory(h => [{ at: new Date().toISOString(), tool: tool.name, outcome: `HTTP ${res.status}` }, ...h].slice(0, 20)); return; }
      setResult(body as CallResult); setPage(0);
      setHistory(h => [{ at: new Date().toISOString(), tool: tool.name, outcome: 'ok', correlationId: body.correlationId }, ...h].slice(0, 20));
    } catch (e) {
      setFailure((e as Error).name === 'AbortError' ? 'Cancelled.' : 'Network error. Nothing was confirmed; retry is safe for read tools.');
    } finally { setRunning(false); }
  }, [tool, form]);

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
          <Button variant="secondary" glyph={false} aria-pressed={t.name === selected} onClick={() => { setSelected(t.name); setForm({}); setErrors({}); setResult(null); setFailure(''); }}>
            <strong>{t.name}</strong><span>{t.risk}{t.needsApproval ? ' · approval' : ''}{t.needsMfa ? ' · MFA' : ''}</span>
          </Button></li>)}</ul>
      </section>
      <section aria-label="Tool details" aria-live="polite">
        {!tool && <p>Select a tool to see what it may do and run it directly, without an AI model.</p>}
        {tool && <>
          <h2>{tool.name}</h2>
          <p>{tool.permission}</p>
          <p className="aiw-meta">Roles: {tool.roles.join(', ')} · Risk: {tool.risk} · {tool.aiSelectable ? 'A model may select this tool' : 'Not available to AI models'}</p>
          <form onSubmit={e => { e.preventDefault(); void run(); }} noValidate>
            {Object.entries(tool.inputSchema.properties ?? {}).map(([k, p]) => <div key={k} className="aiw-field">
              <label htmlFor={`f-${k}`}>{k}{tool.inputSchema.required?.includes(k) ? ' (required)' : ''}</label>
              <input id={`f-${k}`} value={form[k] ?? ''} inputMode={p.type === 'integer' || p.type === 'number' ? 'numeric' : undefined}
                aria-invalid={errors[k] ? true : undefined} aria-describedby={errors[k] ? `e-${k}` : undefined}
                onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
              {p.description && <small>{p.description}</small>}
              {errors[k] && <small id={`e-${k}`} role="alert">{errors[k]}</small>}
            </div>)}
            <Button type="submit" variant="primary" size="sm" loading={running}>{running ? 'Running…' : 'Run tool'}</Button>{' '}
            {running && <Button size="sm" onClick={() => ctl.current?.abort()}>Cancel</Button>}
          </form>
          {failure && <p role="alert">{failure}</p>}
          {result && <div>
            <p className="aiw-meta">Correlation ID {result.correlationId}. Output is treated as untrusted data.{result.result.truncated ? ' Output was truncated.' : ''}</p>
            {result.result.injectionSignals.length > 0 && <p role="alert">Instruction-like text was found in this output ({result.result.injectionSignals.join(', ')}). It was not acted on.</p>}
            {paged && rowSet && <>
              <Table<Record<string, unknown>> ariaLabel={`${rowSet.key} results`} caption={`${rowSet.key} (${rowSet.rows.length} rows)`}
                keyField="__row" columns={resultColumns(paged.rows)} data={paged.rows.map((r, i) => ({ ...r, __row: `${paged.page}-${i}` }))} />
              <Button size="sm" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)}>Previous</Button>{' '}
              <span>Page {paged.page + 1} of {paged.pages} ({PAGE_SIZE} per page)</span>{' '}
              <Button size="sm" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)}>Next</Button>{' '}
              <Button size="sm" icon="download" onClick={exportCsv}>Export CSV</Button>
            </>}
            {!rowSet && <pre tabIndex={0} aria-label="Result">{JSON.stringify(result.result.data, null, 2)}</pre>}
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
      {can('ws.ai_usage_summary') && <li><Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>ws.ai_usage_summary</Link> (AI calls and cost by model)</li>}
      {can('ws.audit_recent') && <li><Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>ws.audit_recent</Link> (recent audit events, administrators)</li>}
    </ul>
    <p>AI conversations, model selection, streaming and spend limits are not enabled in this release. No model is called yet.</p>
  </Status>;
}

export default function AiWorkspace() {
  const router = useRouter();
  const view = resolveWsAiView(router.query.view);
  return <section aria-label="AI Workspace">
    <h1>AI Workspace</h1>
    <nav className="aiw-tabs" aria-label="AI Workspace sections">
      {WS_AI_VIEWS.map(v => <Link key={v.id} href={{ pathname: '/ws/ai', query: { view: v.id } }} aria-current={view === v.id ? 'page' : undefined}>{v.label}</Link>)}
    </nav>
    {view === 'tools' && <ToolExplorer />}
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
