import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Button from '../../ui/Button';
import StatusBadge from '../../ui/StatusBadge';
import Table, { type Column } from '../../ui/Table';
import { buildFormFields, buildToolArguments, type AiTool, type ToolSchema } from '../../../lib/wsAiAccess';
import Select from '../../ui/Select';
import AiResult from './AiResult';
import { FieldControl } from './AiExplorer';
import {
  MCP_BASE, MCP_URL, authorizeUrl, describeToolResult, isReadOnlyTool, isSafeToVerify, orderForVerify, parseCallback, planArguments, planWsArguments, updateWsContext, type WsContext, randomToken, redirectUri, s256, summarize, updateContext,
  type McpTool, type VerifyContext, type VerifyRow,
} from '../../../lib/googleMcpConnect';
import { ErrorNotice, getJson, newId, postJson, useToolData } from './aiApi';

const CLIENT_KEY = 'wecare.gmcp.client';
const PENDING_KEY = 'wecare.gmcp.pending';
interface Token { access: string; exp: number }
type Rpc<T> = { result?: T; error?: { message?: string } };

// The owner's MCP access token lives in this module only (never in browser storage): any script on the origin could read
// storage. Reloading the page means one more "Connect Google" click.
let memoryToken: Token | null = null;
const readToken = (): Token | null => (memoryToken && memoryToken.exp > Date.now() + 30_000 ? memoryToken : null);
async function rpc<T>(token: string, id: number, method: string, params?: unknown): Promise<{ status: number; body: Rpc<T> }> {
  const res = await fetch(MCP_URL, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params: params ?? {} }) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Rpc<T> };
}
interface Integration { id: string; name: string; servedBy: string; auth: string; tools: string[] }
/** What a person can do with an integration today, from where the catalog says it is served. */
export function integrationState(i: Pick<Integration, 'servedBy'>): string {
  if (i.servedBy === 'ai-workspace') return 'Live in this workspace';
  if (i.servedBy === 'google-mcp' || i.servedBy === 'google-mcp (platform hub)') return 'Live through the Google MCP (connect above)';
  if (i.servedBy === 'planned') return 'Planned, no tool yet';
  return 'Not connected: no live MCP serves it yet';
}
const INTEGRATION_COLUMNS: Column<Integration>[] = [
  { key: 'name', header: 'Integration', rowHeader: true },
  { key: 'servedBy', header: 'State', render: r => <StatusBadge tone={integrationState(r).startsWith('Live') ? 'success' : 'pending'}>{integrationState(r)}</StatusBadge> },
  { key: 'auth', header: 'Authentication' },
];
const COLUMNS: Column<VerifyRow>[] = [
  { key: 'name', header: 'Tool', rowHeader: true },
  { key: 'outcome', header: 'Result', cellProps: () => ({ style: { whiteSpace: 'nowrap' } }), render: r => <StatusBadge tone={r.outcome === 'ok' ? 'success' : r.outcome === 'failed' ? 'failed' : 'pending'}>{r.outcome === 'ok' ? 'Passed' : r.outcome === 'failed' ? 'Failed' : 'Skipped'}</StatusBadge> },
  { key: 'detail', header: 'Detail' },
];

/** Connect or reconnect the Google MCP (owner sign-in with PKCE), then run every read-only tool that needs no arguments. */
export default function AiConnections() {
  const router = useRouter();
  const [token, setToken] = useState<Token | null>(() => (typeof window === 'undefined' ? null : readToken()));
  const [notice, setNotice] = useState<string>('');
  const [googleRows, setGoogleRows] = useState<VerifyRow[]>([]);
  const [wsRows, setWsRows] = useState<VerifyRow[]>([]);
  const [busy, setBusy] = useState<'' | 'google' | 'workspace' | 'run'>('');
  const [gTools, setGTools] = useState<McpTool[]>([]);
  const [gPick, setGPick] = useState('');
  const [gRaw, setGRaw] = useState<Record<string, string>>({});
  const [gErrors, setGErrors] = useState<Record<string, string>>({});
  const [gOut, setGOut] = useState<{ ok: boolean; data: unknown } | null>(null);
  const handled = useRef(false);
  const [catalog, reloadCatalog] = useToolData<{ integrations: Integration[] }>('ws.integrations_catalog');

  // Return from Google: exchange the one-time code. The verifier never leaves this tab.
  useEffect(() => {
    if (!router.isReady || handled.current) return;
    const pending = (() => { try { return JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null') as { verifier: string; state: string; clientId: string } | null; } catch { return null; } })();
    const cb = parseCallback(router.query as Record<string, string | string[] | undefined>, pending?.state ?? null);
    if (cb.kind === 'none') return;
    handled.current = true;
    sessionStorage.removeItem(PENDING_KEY);
    void router.replace({ pathname: '/ws/ai', query: { view: 'connections' } }, undefined, { shallow: true });
    if (cb.kind === 'error' || !pending) { const m = cb.kind === 'error' ? cb.message : 'The sign-in response did not match this browser session. Start again.'; queueMicrotask(() => setNotice(m)); return; }
    void (async () => {
      try {
        const res = await fetch(`${MCP_BASE}/oauth/token`, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'authorization_code', code: cb.code, code_verifier: pending.verifier, client_id: pending.clientId, redirect_uri: redirectUri(window.location.origin) }).toString() });
        const body = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number };
        if (!res.ok || !body.access_token) { setNotice('The server refused the sign-in. Start again.'); return; }
        const t = { access: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 };
        memoryToken = t;
        setToken(t);
        setNotice('Google MCP connected. Tag Manager, Analytics, Search Console and Ads access was re-granted for the owner account.');
      } catch { setNotice('Network error during sign-in. Start again.'); }
    })();
  }, [router, router.isReady, router.query]);

  const connect = useCallback(async () => {
    setNotice('');
    try {
      const uri = redirectUri(window.location.origin);
      let clientId = localStorage.getItem(CLIENT_KEY) || '';
      if (!clientId) {
        const reg = await fetch(`${MCP_BASE}/oauth/register`, { method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ client_name: 'WECARE.DIGITAL AI Workspace', redirect_uris: [uri], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) });
        const b = await reg.json().catch(() => ({})) as { client_id?: string };
        if (!reg.ok || !b.client_id) { setNotice('The server refused to register this page as a sign-in client. The redirect address may not be allowed yet.'); return; }
        clientId = b.client_id;
        localStorage.setItem(CLIENT_KEY, clientId);
      }
      const verifier = randomToken(48), state = randomToken(24);
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, clientId }));
      window.location.assign(authorizeUrl({ clientId, redirectUri: uri, state, challenge: await s256(verifier) }));
    } catch (e) { setNotice((e as Error).message); }
  }, []);

  const disconnect = () => { memoryToken = null; setToken(null); setGoogleRows([]); };

  const verifyGoogle = useCallback(async () => {
    const t = readToken();
    if (!t) { setToken(null); setNotice('Sign in with Google first.'); return; }
    setBusy('google'); setGoogleRows([]);
    const rows: VerifyRow[] = [];
    try {
      const init = await rpc<{ serverInfo?: { name?: string } }>(t.access, 1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'wecare-ai-workspace', version: '1' } });
      rows.push({ name: 'initialize', outcome: init.status === 200 && init.body.result ? 'ok' : 'failed', detail: init.status === 200 ? (init.body.result?.serverInfo?.name ?? 'No server info') : `HTTP ${init.status}` });
      const list = await rpc<{ tools?: McpTool[] }>(t.access, 2, 'tools/list');
      const tools = list.body.result?.tools ?? [];
      setGTools(tools);
      rows.push({ name: 'tools/list', outcome: list.status === 200 && tools.length ? 'ok' : 'failed', detail: list.status === 200 ? `${tools.length} tools listed` : `HTTP ${list.status}` });
      setGoogleRows([...rows]);
      let id = 3;
      let ctx: VerifyContext = {};
      for (const tool of tools) {
        const plan = planArguments(tool, ctx, new Date());
        if ('skip' in plan) { rows.push({ name: tool.name, outcome: 'skipped', detail: plan.skip }); continue; }
        const r = await rpc<{ isError?: boolean; content?: Array<{ type?: string; text?: string }> }>(t.access, id++, 'tools/call', { name: tool.name, arguments: plan.args });
        const d = r.status === 200 ? describeToolResult(r.body.result) : { ok: false, detail: r.status === 401 ? 'Session expired. Reconnect.' : `HTTP ${r.status}` };
        if (d.ok) ctx = updateContext(tool.name, r.body.result?.content?.find(c => c.type === 'text')?.text ?? '', ctx);
        rows.push({ name: tool.name, outcome: d.ok ? 'ok' : 'failed', detail: d.detail });
        setGoogleRows([...rows]);
      }
    } catch { rows.push({ name: 'connection', outcome: 'failed', detail: 'Network error' }); }
    setGoogleRows([...rows]); setBusy('');
  }, []);

  const loadGoogleTools = async () => {
    const t = readToken();
    if (!t) { setToken(null); setNotice('Sign in with Google first.'); return; }
    const list = await rpc<{ tools?: McpTool[] }>(t.access, 1, 'tools/list');
    if (list.status === 200 && list.body.result?.tools) setGTools(list.body.result.tools);
    else setNotice(list.status === 401 ? 'Session expired. Reconnect Google.' : `Could not list tools (HTTP ${list.status}).`);
  };
  const gTool = gTools.find(x => x.name === gPick);
  const gFields = buildFormFields(gTool?.inputSchema as Pick<ToolSchema, 'properties' | 'required'> | undefined);
  const runGoogle = async () => {
    const t = readToken();
    if (!t || !gTool) { setNotice('Sign in with Google and pick a tool first.'); return; }
    const { args, errors } = buildToolArguments(gTool.inputSchema as Pick<ToolSchema, 'properties' | 'required'>, gRaw);
    setGErrors(errors);
    if (Object.keys(errors).length) return;
    setBusy('run'); setGOut(null);
    try {
      const r = await rpc<{ isError?: boolean; content?: Array<{ type?: string; text?: string }> }>(t.access, 99, 'tools/call', { name: gTool.name, arguments: args });
      const text = r.body.result?.content?.find(c => c.type === 'text')?.text ?? '';
      let data: unknown = text;
      try { data = JSON.parse(text); } catch { /* plain text result */ }
      setGOut({ ok: r.status === 200 && !r.body.result?.isError, data: r.status === 200 ? data : `HTTP ${r.status}` });
    } catch { setGOut({ ok: false, data: 'Network error' }); }
    setBusy('');
  };

  const verifyWorkspace = useCallback(async () => {
    setBusy('workspace'); setWsRows([]);
    const rows: VerifyRow[] = [];
    const list = await getJson<{ tools: AiTool[] }>('/ws-ai/tools');
    if (list.state !== 'ready') { setWsRows([{ name: 'GET /ws-ai/tools', outcome: 'failed', detail: list.state === 'error' ? list.message : 'No response' }]); setBusy(''); return; }
    let ctx: WsContext = {};
    for (const tool of orderForVerify(list.data.tools)) {
      if (tool.risk !== 'read' || tool.needsApproval || tool.costClass === 'billed') {
        rows.push({ name: tool.name, outcome: 'skipped', detail: tool.costClass === 'billed' ? 'Billed; run it from MCP Explorer' : 'Not a plain read tool' });
        continue;
      }
      if (tool.sensitivity === 'customer') {   // payments, calls, messages: fetched only on purpose, from MCP Explorer
        rows.push({ name: tool.name, outcome: 'skipped', detail: 'Customer data; run it from MCP Explorer' });
        continue;
      }
      const plan = planWsArguments(tool, ctx, new Date());
      if ('skip' in plan) { rows.push({ name: tool.name, outcome: 'skipped', detail: plan.skip }); continue; }
      try {
        const r = await postJson<{ correlationId?: string; result?: { data?: unknown } }>('/ws-ai/tools/call', { tool: tool.name, arguments: plan.args }, { 'Idempotency-Key': newId() });
        if (r.ok && r.body.result) ctx = updateWsContext(tool.name, r.body.result.data, ctx);
        rows.push({ name: tool.name, outcome: r.ok && r.body.result ? 'ok' : 'failed', detail: r.ok ? `Audit ${String(r.body.correlationId ?? '').slice(0, 12)}` : `${r.body.message ?? r.body.error ?? 'error'} (HTTP ${r.status})`.slice(0, 160) });
      } catch { rows.push({ name: tool.name, outcome: 'failed', detail: 'Network error' }); }
      setWsRows([...rows]);
    }
    setWsRows([...rows]); setBusy('');
  }, []);

  const gs = summarize(googleRows), ws = summarize(wsRows);
  return <section aria-label="MCP connections">
    <h2>Google MCP</h2>
    <p>Signs the owner Google account in again (Tag Manager, Analytics, Search Console, Ads) and then runs every read-only tool that needs no arguments. Sign-in uses PKCE and the same owner check as any other client.</p>
    <p role="status">{token ? `Connected until ${new Date(token.exp).toLocaleTimeString()}.` : 'Not connected in this browser tab.'}</p>
    {notice && <p role="alert">{notice}</p>}
    <div className="aiw-filters">
      <Button onClick={() => void connect()}>{token ? 'Reconnect Google' : 'Connect Google'}</Button>
      <Button onClick={() => void verifyGoogle()} disabled={!token || busy !== ''}>{busy === 'google' ? 'Verifying…' : 'Verify Google MCP tools'}</Button>
      {token && <Button size="sm" onClick={disconnect}>Disconnect</Button>}
    </div>
    {googleRows.length > 0 && <>
      <p role="status">{gs.ok} passed, {gs.failed} failed, {gs.skipped} skipped of {gs.total}.</p>
      <Table<VerifyRow> ariaLabel="Google MCP verification" caption="Google MCP verification" keyField="name" columns={COLUMNS} data={googleRows} />
    </>}
    <h3>Run a Google MCP tool with arguments</h3>
    {!token ? <p>Connect Google first.</p> : <>
      <div className="aiw-filters">
        {gTools.length === 0 && <Button size="sm" onClick={() => void loadGoogleTools()}>Load Google MCP tools</Button>}
        {gTools.length > 0 && <Select id="gmcp-tool" label="Tool" value={gPick} placeholder="Choose…"
          options={[{ value: '', label: 'Choose…' }, ...gTools.filter(x => isReadOnlyTool(x)).map(x => ({ value: x.name, label: x.name }))]}
          onChange={v => { setGPick(v); setGRaw({}); setGErrors({}); setGOut(null); }} />}
      </div>
      {gTool && <form onSubmit={e => { e.preventDefault(); void runGoogle(); }}>
        <p>{gTool.description}</p>
        {gFields.map(f => <FieldControl key={f.key} f={f} value={gRaw[f.key] ?? ''} error={gErrors[f.key]} onChange={v => setGRaw(r => ({ ...r, [f.key]: v }))} />)}
        <Button type="submit" variant="primary" size="sm" loading={busy === 'run'}>Run</Button>
      </form>}
      {gOut && (gOut.ok ? <AiResult data={gOut.data} name={gPick} /> : <p role="alert">{typeof gOut.data === 'string' ? gOut.data : 'The tool reported an error.'}</p>)}
    </>}
    <h2>Workspace tools</h2>
    <p>Runs every plain read tool you may use through the governed endpoint, including the platform tools (hub.*: Meta, WhatsApp, Instagram, catalogs, Pixel, Razorpay, Bing, Maps, Sinch, Plivo, Amadeus, GitHub). Tools that need arguments are run from MCP Explorer. Each run is audited and appears in Execution history.</p>
    <div className="aiw-filters"><Button onClick={() => void verifyWorkspace()} disabled={busy !== ''}>{busy === 'workspace' ? 'Verifying…' : 'Verify workspace tools'}</Button></div>
    {wsRows.length > 0 && <>
      <p role="status">{ws.ok} passed, {ws.failed} failed, {ws.skipped} skipped of {ws.total}.</p>
      <Table<VerifyRow> ariaLabel="Workspace tool verification" caption="Workspace tool verification" keyField="name" columns={COLUMNS} data={wsRows} />
    </>}
    <h2>All integrations</h2>
    <p>Every approved integration and whether anything can call it today. Only the workspace tools and the Google MCP are live. The others have tools in code that no live MCP serves yet.</p>
    {catalog.state === 'loading' && <p role="status">Loading…</p>}
    {catalog.state === 'error' && <ErrorNotice error={catalog.error} retry={reloadCatalog} />}
    {catalog.state === 'ready' && <Table<Integration> ariaLabel="All integrations" caption="All integrations" keyField="id" columns={INTEGRATION_COLUMNS} data={catalog.data.integrations} />}
  </section>;
}
