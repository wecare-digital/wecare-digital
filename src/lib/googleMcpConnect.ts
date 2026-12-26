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
export interface McpTool { name: string; description?: string; inputSchema?: { required?: string[]; properties?: Record<string, unknown> }; annotations?: { readOnlyHint?: boolean } }
/** A tool is run by "Verify all" only when it takes no required argument, has no write marker and is not a known mutation. */
const WRITE_NAME = /(^|_)(create|update|delete|publish|set|send|submit|approve|run_named|pause|resume)(_|$)/;
export function isSafeToVerify(t: McpTool): boolean {
  if (t.annotations && t.annotations.readOnlyHint !== true) return false;   // the server's own read-only marker wins when present
  return !(t.inputSchema?.required?.length) && !WRITE_NAME.test(t.name);
}
/** Same rule for a tool that will be given chained arguments: read-only marker and name check, ignoring required arguments. */
export function isReadOnlyTool(t: McpTool): boolean {
  if (t.annotations && t.annotations.readOnlyHint !== true) return false;
  return !WRITE_NAME.test(t.name);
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
const GSC_SITE_RE = /^(?:sc-domain:[A-Za-z0-9.-]{1,253}|https?:\/\/[^\s]{1,280})$/;
export function pickGscSite(text: string): string | undefined {
  let sites: string[] = [];
  try {
    const parsed = JSON.parse(text) as { siteEntry?: Array<{ siteUrl?: unknown }> };
    if (Array.isArray(parsed?.siteEntry)) {
      sites = parsed.siteEntry.map(e => e?.siteUrl).filter((u): u is string => typeof u === 'string');
    }
  } catch { /* fall back to regex extraction for truncated JSON */ }
  if (!sites.length) sites = [...text.matchAll(/"siteUrl":"([^"]+)"/g)].map(m => m[1]);
  const valid = sites.filter(u => GSC_SITE_RE.test(u));
  return valid.find(u => u === 'https://wecare.digital/' || u === 'sc-domain:wecare.digital')
    ?? valid.find(u => u.includes('wecare.digital'))
    ?? valid[0];
}
export function updateContext(name: string, text: string, ctx: VerifyContext): VerifyContext {
  const next = { ...ctx };
  switch (name) {
    case 'ga4_list_properties': next.gaProperty = first(text, /properties\/(\d{1,20})/); break;
    case 'gsc_list_sites': next.gscSite = pickGscSite(text); break;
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
  if (!isReadOnlyTool(tool)) return { skip: 'Not a read-only tool' };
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

/**
 * Workspace "Verify" chaining for hub.* tools: ids come only from earlier results of the same run (Meta businesses, assets,
 * allowed assets), plus fixed harmless inputs (a Mumbai landmark, the site URL, two airline codes, a 7-day window).
 */
export interface WsContext { placeId?: string; businessId?: string; adAccount?: string; wabaId?: string; pageId?: string; igId?: string; pixelId?: string; catalogId?: string; repo?: string }
const MUMBAI = { latitude: 18.922, longitude: 72.8347 };
type Rec = Record<string, unknown>;
const rowsOf = (v: unknown): Rec[] => (v && typeof v === 'object' && Array.isArray((v as Rec).rows) ? (v as { rows: Rec[] }).rows : Array.isArray(v) ? (v as Rec[]) : []);
const firstId = (v: unknown): string | undefined => { const r = rowsOf(v)[0]; return typeof r?.id === 'string' ? r.id : undefined; };
export function updateWsContext(tool: string, data: unknown, ctx: WsContext): WsContext {
  const next = { ...ctx };
  const d = (data && typeof data === 'object' ? data : {}) as Rec;
  if (tool === 'hub.meta_businesses') {
    const rows = rowsOf(d);
    const pick = rows.find(r => r.verification_status === 'verified') ?? rows[0];
    if (typeof pick?.id === 'string') next.businessId = pick.id;
  } else if (tool === 'hub.meta_allowed_assets') {
    const ads = d.ad_accounts, wabas = d.wabas;
    if (Array.isArray(ads) && typeof ads[0] === 'string') next.adAccount = ads[0];
    if (Array.isArray(wabas) && typeof wabas[0] === 'string') next.wabaId = next.wabaId ?? wabas[0];
  } else if (tool === 'hub.meta_list_ad_accounts') {
    next.adAccount = next.adAccount ?? rowsOf(d).find(r => r.account_status === 1 && typeof r.id === 'string')?.id as string | undefined;
  } else if (tool === 'hub.meta_business_assets') {
    next.pageId = firstId(d.owned_pages) ?? next.pageId;
    next.igId = firstId(d.owned_instagram_accounts) ?? next.igId;
    next.pixelId = firstId(d.owned_pixels) ?? next.pixelId;
    next.catalogId = firstId(d.owned_product_catalogs) ?? next.catalogId;
    next.wabaId = next.wabaId ?? firstId(d.owned_whatsapp_business_accounts);
  } else if (tool === 'hub.maps_places_search') {
    const pl = Array.isArray(d.places) ? (d.places as Rec[])[0] : undefined;
    if (typeof pl?.id === 'string') next.placeId = pl.id;
  } else if (tool === 'hub.github_list_repos') {
    const r = rowsOf(d)[0] ?? (Array.isArray(d.repos) ? (d.repos as Rec[])[0] : undefined);
    const name = (r?.full_name ?? r?.name) as string | undefined;
    if (typeof name === 'string') next.repo = name;
  }
  return next;
}
/** Order matters: producers first, then the tools that consume their ids. */
export const WS_PRODUCERS = ['hub.maps_places_search', 'hub.meta_businesses', 'hub.meta_allowed_assets', 'hub.meta_list_ad_accounts', 'hub.meta_business_assets', 'hub.github_list_repos'];
export function orderForVerify<T extends { name: string }>(tools: readonly T[]): T[] {
  const rank = (n: string) => { const i = WS_PRODUCERS.indexOf(n); return i >= 0 ? i : WS_PRODUCERS.length; };
  return [...tools].sort((a, b) => rank(a.name) - rank(b.name));
}
export function planWsArguments(tool: { name: string; inputSchema?: { required?: string[] } }, ctx: WsContext, now: Date): ArgPlan {
  const req = tool.inputSchema?.required ?? [];
  if (!req.length) return { args: {} };
  const w = dateWindow(now);
  const need = (v: string | undefined, what: string): ArgPlan | null => (v ? null : { skip: `Needs ${what} from an earlier tool, which returned none` });
  switch (tool.name) {
    case 'hub.meta_business_assets': return need(ctx.businessId, 'a Meta business') ?? { args: { business_id: ctx.businessId } };
    case 'hub.meta_ads_list': case 'hub.meta_ctwa_ads': return need(ctx.adAccount, 'an ad account') ?? { args: { ad_account_id: ctx.adAccount } };
    case 'hub.meta_insights': return need(ctx.adAccount, 'an ad account') ?? { args: { ad_account_id: ctx.adAccount, since: w.start, until: w.end } };
    case 'hub.meta_page_info': case 'hub.meta_page_posts': return need(ctx.pageId, 'a Page') ?? { args: { page_id: ctx.pageId } };
    case 'hub.meta_instagram_account': case 'hub.meta_instagram_media': return need(ctx.igId, 'an Instagram account') ?? { args: { instagram_id: ctx.igId } };
    case 'hub.meta_pixel_stats': case 'hub.meta_pixel_diagnostics': return need(ctx.pixelId, 'a pixel') ?? { args: { pixel_id: ctx.pixelId } };
    case 'hub.meta_catalog_products': case 'hub.meta_catalog_feeds': case 'hub.meta_catalog_diagnostics': return need(ctx.catalogId, 'a catalog') ?? { args: { catalog_id: ctx.catalogId } };
    case 'hub.meta_waba_overview': case 'hub.meta_waba_phone_numbers': case 'hub.meta_waba_templates': case 'hub.meta_waba_flows':
      return need(ctx.wabaId, 'a WhatsApp Business account') ?? { args: { waba_id: ctx.wabaId } };
    case 'hub.maps_geocode': return { args: { address: 'Gateway of India, Mumbai' } };
    case 'hub.maps_places_search': return { args: { query: 'Gateway of India, Mumbai' } };
    case 'hub.maps_reverse_geocode': case 'hub.maps_air_quality': case 'hub.maps_weather_current': case 'hub.maps_weather_forecast':
      return { args: { ...MUMBAI } };
    // Google's Pollen API does not cover India (HTTP 400 for Mumbai and Delhi), so its health check uses London.
    case 'hub.maps_pollen_forecast': return { args: { latitude: 51.5072, longitude: -0.1276 } };
    case 'hub.maps_place_details': return need(ctx.placeId, 'a place') ?? { args: { place_id: ctx.placeId } };
    case 'hub.meta_instagram_insights': return need(ctx.igId, 'an Instagram account') ?? { args: { instagram_id: ctx.igId, metric: 'reach' } };
    case 'hub.schema_generate_jsonld': return { args: { type: 'Organization', name: 'WECARE.DIGITAL', url: SITE_URL } };
    case 'hub.maps_compute_route': return { args: { origin: { address: 'Gateway of India, Mumbai' }, destination: { address: 'Chhatrapati Shivaji Maharaj International Airport, Mumbai' } } };
    case 'hub.amadeus_airlines': return { args: { codes: ['AI', '6E'] } };
    case 'hub.amadeus_locations': return { args: { keyword: 'MUM' } };
    case 'hub.amadeus_nearest_airports': return { args: { lat: MUMBAI.latitude, lon: MUMBAI.longitude } };
    case 'hub.schema_audit_url': return { args: { url: SITE_URL } };
    case 'hub.github_list_pulls': case 'hub.github_list_workflow_files': case 'hub.github_list_workflow_runs': return need(ctx.repo, 'a repository') ?? { args: { repo: ctx.repo } };
    default: return { skip: 'Needs arguments; run it from MCP Explorer' };
  }
}
