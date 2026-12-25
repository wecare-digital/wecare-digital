/**
 * Pure helpers for connecting the /ws/ai page to the existing wecare-google-mcp endpoint as an ordinary OAuth public client
 * (RFC 7591 registration, authorization code with PKCE S256). Nothing here bypasses the server's checks: the owner still signs
 * in with Google, the server still verifies PKCE, state, the owner allow-list and the redirect allow-list. No React, no network
 * (the caller passes fetch), so the Node contract checks can run it.
 */
export const MCP_BASE = 'https://wecare.digital/api/integrations/google';
export const MCP_URL = `${MCP_BASE}/mcp`;
export const REDIRECT_PATH = '/ws/ai/';
const B64 = /^[A-Za-z0-9_-]+$/;

export function base64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function randomToken(bytes = 32, rnd: (a: Uint8Array) => Uint8Array = a => crypto.getRandomValues(a)): string {
  return base64Url(rnd(new Uint8Array(bytes)));
}
/** RFC 7636 S256 challenge for a verifier of 43..128 URL-safe characters. */
export async function s256(verifier: string): Promise<string> {
  if (verifier.length < 43 || verifier.length > 128 || !B64.test(verifier)) throw new Error('invalid code verifier');
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}
/** The redirect URI is fixed to this site's page. Any other origin refuses, so the server allow-list entry is never reused elsewhere. */
export function redirectUri(origin: string): string {
  if (origin !== 'https://wecare.digital') throw new Error('Google MCP sign-in is available on https://wecare.digital only');
  return origin + REDIRECT_PATH;
}
export function authorizeUrl(p: { clientId: string; redirectUri: string; state: string; challenge: string }): string {
  const q = new URLSearchParams({ response_type: 'code', client_id: p.clientId, redirect_uri: p.redirectUri, state: p.state,
    code_challenge: p.challenge, code_challenge_method: 'S256', resource: MCP_URL });
  return `${MCP_BASE}/oauth/authorize?${q.toString()}`;
}
export type CallbackResult = { kind: 'none' } | { kind: 'error'; message: string } | { kind: 'code'; code: string };
/** Reads `?code=&state=` (or `?error=`). The state must equal the one stored before leaving; anything else is refused. */
export function parseCallback(query: Record<string, string | string[] | undefined>, expectedState: string | null): CallbackResult {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const code = one(query.code), state = one(query.state), err = one(query.error);
  if (!code && !err) return { kind: 'none' };
  if (!expectedState || !state || state !== expectedState) return { kind: 'error', message: 'The sign-in response did not match this browser session. Start again.' };
  if (err) return { kind: 'error', message: err === 'access_denied' ? 'Google sign-in was cancelled or not granted.' : 'Google sign-in failed.' };
  return { kind: 'code', code: code as string };
}
export interface McpTool { name: string; description?: string; inputSchema?: { required?: string[]; properties?: Record<string, unknown> } }
/** A tool is run by "Verify all" only when it takes no required argument, has no write marker and is not a known mutation. */
const WRITE_NAME = /(^|_)(create|update|delete|publish|set|send|submit|approve|run_named|pause|resume)(_|$)/;
export function isSafeToVerify(t: McpTool): boolean {
  return !(t.inputSchema?.required?.length) && !WRITE_NAME.test(t.name);
}
export type VerifyOutcome = 'ok' | 'failed' | 'skipped';
export interface VerifyRow { name: string; outcome: VerifyOutcome; detail: string }
export function summarize(rows: ReadonlyArray<VerifyRow>): { ok: number; failed: number; skipped: number; total: number } {
  const n = { ok: 0, failed: 0, skipped: 0, total: rows.length };
  for (const r of rows) n[r.outcome] += 1;
  return n;
}
/** Short, secret-free description of an MCP tools/call result. Tool text is not echoed beyond the first line. */
export function describeToolResult(res: { isError?: boolean; content?: Array<{ type?: string; text?: string }> } | undefined): { ok: boolean; detail: string } {
  const text = (res?.content?.find(c => c.type === 'text')?.text ?? '').split('\n')[0].slice(0, 160);
  if (!res) return { ok: false, detail: 'No result' };
  if (res.isError) return { ok: false, detail: text || 'The tool reported an error' };
  return { ok: true, detail: text ? 'Returned data' : 'Returned an empty result' };
}

/**
 * "Verify all" supplies arguments to tools that need them by chaining from earlier read results (list accounts, then containers,
 * then workspaces, and so on). Only values the server itself returned are reused, plus fixed, harmless values: this site's URL, a
 * 7-day date window, one metric and a read-only GAQL query. A tool whose input is not available is skipped with the reason.
 */
export interface VerifyContext {
  gaProperty?: string; gscSite?: string; adsCustomer?: string; gtmContainer?: string; gtmWorkspace?: string; entityId?: string; entityKind?: string;
}
export const SITE_URL = 'https://wecare.digital/';
const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
export function dateWindow(now: Date): { start: string; end: string } {
  return { start: isoDay(new Date(now.getTime() - 7 * 86_400_000)), end: isoDay(new Date(now.getTime() - 86_400_000)) };
}
const first = (text: string, re: RegExp): string | undefined => re.exec(text)?.[1];
export function updateContext(name: string, text: string, ctx: VerifyContext): VerifyContext {
  const next = { ...ctx };
  switch (name) {
    case 'ga4_list_properties': next.gaProperty = first(text, /properties\/(\d{1,20})/); break;
    case 'gsc_list_sites': next.gscSite = first(text, /"siteUrl":"([^"]+)"/); break;
    case 'ads_list_customers': next.adsCustomer = first(text, /customers\/(\d{10})/); break;
    case 'gtm_list_containers': {
      const paths = [...text.matchAll(/"path":"(accounts\/\d+\/containers\/\d+)"/g)].map(m => m[1]);
      const web = first(text, /"path":"(accounts\/\d+\/containers\/\d+)"[^}]*"usageContext":\["web"\]/);
      next.gtmContainer = web ?? paths[0];
      break;
    }
    case 'gtm_list_workspaces': next.gtmWorkspace = first(text, /"path":"(accounts\/\d+\/containers\/\d+\/workspaces\/\d+)"/); break;
    case 'gtm_list_entities': next.entityId = first(text, /"(?:tagId|triggerId|variableId)":"(\d+)"/); break;
    default: break;
  }
  return next;
}
export type ArgPlan = { args: Record<string, unknown> } | { skip: string };
export function planArguments(tool: McpTool, ctx: VerifyContext, now: Date): ArgPlan {
  if (!isSafeToVerify({ name: tool.name })) return { skip: 'Not a read-only tool' };
  const w = dateWindow(now);
  const need = (v: string | undefined, what: string): ArgPlan | null => (v ? null : { skip: `Needs ${what} from an earlier tool, which returned none` });
  switch (tool.name) {
    case 'ga4_run_report': return need(ctx.gaProperty, 'a GA4 property') ?? { args: { property_id: ctx.gaProperty, start_date: w.start, end_date: w.end, metrics: ['sessions'], limit: 1 } };
    case 'gsc_search_analytics': return need(ctx.gscSite, 'a Search Console site') ?? { args: { site_url: ctx.gscSite, start_date: w.start, end_date: w.end, row_limit: 1 } };
    case 'ads_search': return need(ctx.adsCustomer, 'an Ads customer') ?? { args: { customer_id: ctx.adsCustomer, query: 'SELECT customer.id FROM customer LIMIT 1' } };
    case 'gtm_get_container': case 'gtm_list_workspaces': case 'gtm_list_versions': case 'gtm_live_version':
      return need(ctx.gtmContainer, 'a Tag Manager container') ?? { args: { container_path: ctx.gtmContainer } };
    case 'gtm_get_version': return need(ctx.gtmContainer, 'a Tag Manager container') ?? { args: { container_path: ctx.gtmContainer, version: 'live' } };
    case 'gtm_workspace_status': return need(ctx.gtmWorkspace, 'a workspace') ?? { args: { workspace_path: ctx.gtmWorkspace } };
    case 'gtm_list_entities': return need(ctx.gtmWorkspace, 'a workspace') ?? { args: { workspace_path: ctx.gtmWorkspace, kind: 'tags' } };
    case 'gtm_get_entity': return need(ctx.gtmWorkspace, 'a workspace') ?? need(ctx.entityId, 'a tag id') ?? { args: { workspace_path: ctx.gtmWorkspace, kind: 'tags', id: ctx.entityId } };
    case 'gtm_audit_tracking': case 'gtm_audit_consent': case 'gtm_diagnose_conversions': case 'gtm_gateway_status':
      return need(ctx.gtmContainer, 'a Tag Manager container') ?? { args: { container_path: ctx.gtmContainer, site_url: SITE_URL } };
    case 'gtm_gateway_health': return need(ctx.gtmContainer, 'a Tag Manager container') ?? { args: { container_path: ctx.gtmContainer } };
    case 'schema_audit_url': return { args: { url: SITE_URL } };
    default: return tool.inputSchema?.required?.length ? { skip: 'Needs arguments; run it from the Explorer' } : { args: {} };
  }
}
