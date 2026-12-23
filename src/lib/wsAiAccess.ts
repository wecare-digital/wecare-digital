/** Pure helpers for the /ws/ai workspace. No network, no React, so they run in the Node contract checks. */
export type WsAiView = 'chat' | 'tools' | 'executions' | 'approvals' | 'providers' | 'usage' | 'health';
export const WS_AI_VIEWS: ReadonlyArray<{ id: WsAiView; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'tools', label: 'MCP Explorer' },
  { id: 'executions', label: 'Execution history' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'providers', label: 'Model providers' },
  { id: 'usage', label: 'Usage and audit' },
  { id: 'health', label: 'Integration health' },
];
export function resolveWsAiView(raw: string | string[] | undefined): WsAiView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return WS_AI_VIEWS.some(x => x.id === v) ? (v as WsAiView) : 'chat';
}
/** UI hint only: the API refuses Viewer and Partner chat regardless of what the browser shows. */
export function canUseAiChat(role: string): boolean { return role === 'Admin' || role === 'Operator'; }
/** Only a recorded successful live probe reads as verified. A stored secret never does. */
export function providerStatusLabel(status: string): string {
  switch (status) {
    case 'connected': return 'Verified (live probe passed)';
    case 'configured': return 'Credential present, not verified';
    case 'unverified': return 'Not verified';
    case 'not_configured': return 'Not configured';
    case 'failing': return 'Failing';
    default: return 'Unknown';
  }
}
export function formatMicroUsd(micro: number | null | undefined): string {
  const n = Number(micro ?? 0);
  if (!Number.isFinite(n)) return '$0.00';
  return n < 10_000 ? `$${(n / 1_000_000).toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0')}` : `$${(n / 1_000_000).toFixed(2)}`;
}
export function approvalStatusLabel(status: string): string {
  return ({ pending: 'Waiting for approval', approved: 'Approved, not yet run', rejected: 'Rejected', consumed: 'Approved and used', expired: 'Expired' } as Record<string, string>)[status] ?? 'Unknown';
}
export const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const MAX_CHAT_CHARS = 8000;
/** One poll of GET /ws-ai/chat/status. `delta` is the text after the offset the client sent; `text` is the final text. */
export interface ChatTurnStatus {
  requestId: string; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'; done: boolean; offset: number; delta: string; text?: string;
  conversationId?: string | null; saved?: boolean | null; error?: string | null; errorMessage?: string | null; model?: string | null;
  inputTokens?: number; outputTokens?: number; costMicroUsd?: number; pollAfterMs?: number;
}
export const CHAT_POLL_MIN_MS = 500;
export const CHAT_POLL_MAX_MS = 3000;
export const CHAT_POLL_GIVE_UP_MS = 6 * 60 * 1000;
/** Back-off between polls: the server hint, stretched by 1.25x after each poll that brought no new text, capped. */
export function nextPollDelay(quietPolls: number, hintMs?: number): number {
  const base = Math.min(CHAT_POLL_MAX_MS, Math.max(CHAT_POLL_MIN_MS, Number.isFinite(hintMs) ? (hintMs as number) : 800));
  return Math.min(CHAT_POLL_MAX_MS, Math.round(base * Math.pow(1.25, Math.max(0, Math.min(quietPolls, 12)))));
}
/** Text to show after a poll: the final text when the turn is done and succeeded, else what is shown plus the new delta. */
export function applyChatStatus(shown: string, s: Pick<ChatTurnStatus, 'done' | 'status' | 'delta' | 'text'>): string {
  if (s.done && typeof s.text === 'string') return s.text;
  return shown + (s.delta || '');
}
export interface ModelProvider { id: string; name: string; status: string; detail: string; enabled: boolean; selectable: boolean; models: string[]; dataClasses: string[] }
/** Pick the first selectable provider/model, or null when none is available (no guessing a model name). */
export function firstSelectable(providers: ReadonlyArray<ModelProvider>): { provider: string; model: string } | null {
  const p = providers.find(x => x.selectable && x.models.length > 0);
  return p ? { provider: p.id, model: p.models[0] } : null;
}
/** UI gate only. The backend re-checks role, MFA, tenant and tool grants on every call. */
export function canOpenAiWorkspace(role: string, loading: boolean): boolean {
  return !loading && (role === 'Admin' || role === 'Operator' || role === 'Viewer');
}

export interface JsonSchemaProp {
  type?: string; enum?: unknown[]; description?: string; minimum?: number; maximum?: number; maxLength?: number;
  items?: { type?: string; enum?: unknown[]; minimum?: number; maximum?: number; maxLength?: number }; maxItems?: number;
}
export interface ToolSchema { type: 'object'; properties: Record<string, JsonSchemaProp>; required?: string[] }
export interface AiTool {
  name: string; risk: string; roles: string[]; permission: string;
  needsApproval: boolean; needsMfa: boolean; aiSelectable: boolean; tenantScoped: boolean; inputSchema: ToolSchema;
  provider?: string; version?: string; readOnly?: boolean; timeoutSeconds?: number; ratePerMinute?: number; costClass?: string;
  idempotencyRequired?: boolean; sensitivity?: string; audited?: boolean;
  // Unified registry metadata (older API versions omit these; every reader below has a fallback).
  id?: string; classification?: 'read' | 'write'; outputSchema?: Record<string, unknown>; credentialLocator?: string;
  requiredPermissions?: string[]; healthStatus?: 'ok' | 'degraded' | 'unknown'; lastSuccessAt?: number | null; lastErrorAt?: number | null;
  correlation?: { resultField: string; requestHeader: string };
}
export const ARRAY_DEFAULT_MAX_ITEMS = 50;
/** Typed value for one primitive schema type, or an error text. Shared by scalar and array items. */
function parsePrimitive(spec: { type?: string; enum?: unknown[]; minimum?: number; maximum?: number; maxLength?: number }, text: string): { value?: unknown; error?: string } {
  if (spec.type === 'integer' || spec.type === 'number') {
    const n = Number(text);
    if (!Number.isFinite(n) || (spec.type === 'integer' && !Number.isInteger(n))) return { error: 'Enter a number' };
    if (spec.minimum !== undefined && n < spec.minimum) return { error: `At least ${spec.minimum}` };
    if (spec.maximum !== undefined && n > spec.maximum) return { error: `At most ${spec.maximum}` };
    return { value: n };
  }
  if (spec.type === 'boolean') return text === 'true' || text === 'false' ? { value: text === 'true' } : { error: 'Choose true or false' };
  if (spec.enum && !spec.enum.includes(text)) return { error: 'Choose an allowed value' };
  if (spec.maxLength !== undefined && text.length > spec.maxLength) return { error: `At most ${spec.maxLength} characters` };
  return { value: text };
}
/** True when the field is an array of primitives (entered one value per line or comma separated). */
export const isPrimitiveArray = (p: JsonSchemaProp): boolean => p.type === 'array' && !!p.items && ['string', 'integer', 'number', 'boolean'].includes(p.items.type ?? '');
/** The decision API answers 401 `step_up_required` when the sign-in is too old (default 15 minutes). */
export function isStepUpRequired(error: string | undefined): boolean { return error === 'step_up_required'; }
export interface ApprovalRow {
  id: string; status: string; requester: string; tool: string; risk: string; resources: string[]; createdAt: number; expiresAt: number;
  approver?: string; mine: boolean; canDecide: boolean;
  /** Redacted canonical rendering of the requested arguments, capped by the API. Plain text: render as text only. */
  argsView?: string;
}

/** Turn text-field values into typed arguments. Empty optional fields are omitted. Returns errors instead of guessing. */
export function buildToolArguments(schema: ToolSchema, raw: Record<string, string>): { args: Record<string, unknown>; errors: Record<string, string> } {
  const args: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const required = new Set(schema.required ?? []);
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    const text = (raw[key] ?? '').trim();
    if (!text) { if (required.has(key)) errors[key] = 'Required'; continue; }
    if (prop.type === 'array') {
      if (!isPrimitiveArray(prop)) { errors[key] = 'This field type is not supported in the form'; continue; }
      const parts = text.split(/[\n,]/).map(x => x.trim()).filter(Boolean);
      if (parts.length > (prop.maxItems ?? ARRAY_DEFAULT_MAX_ITEMS)) { errors[key] = `At most ${prop.maxItems ?? ARRAY_DEFAULT_MAX_ITEMS} values`; continue; }
      const out: unknown[] = [];
      let bad = '';
      for (const part of parts) { const r = parsePrimitive(prop.items!, part); if (r.error) { bad = r.error; break; } out.push(r.value); }
      if (bad) errors[key] = bad; else args[key] = out;
      continue;
    }
    if (prop.type !== 'integer' && prop.type !== 'number' && prop.type !== 'boolean' && prop.type !== 'string' && prop.type !== undefined) { errors[key] = 'This field type is not supported in the form'; continue; }
    const r = parsePrimitive(prop, text);
    if (r.error) errors[key] = r.error; else args[key] = r.value;
  }
  return { args, errors };
}

export const PAGE_SIZE = 25;
export function pageSlice<T>(rows: readonly T[], page: number, size = PAGE_SIZE): { rows: T[]; pages: number; page: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(p * size, p * size + size), pages, page: p };
}

/** CSV cell that cannot run as a spreadsheet formula (leading = + - @ tab CR) and is always quoted. */
export function safeCsvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export function toSafeCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  const cols = Array.from(rows.reduce((set, r) => { Object.keys(r).forEach(k => set.add(k)); return set; }, new Set<string>()));
  return [cols.map(safeCsvCell).join(','), ...rows.map(r => cols.map(c => safeCsvCell(r[c])).join(','))].join('\r\n');
}
/** Find the first array of objects in a tool result so it can be paged and exported. */
export function firstRowSet(data: unknown): { key: string; rows: Record<string, unknown>[] } | null {
  if (Array.isArray(data) && data.every(x => x && typeof x === 'object')) return { key: 'rows', rows: data as Record<string, unknown>[] };
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x))) return { key: k, rows: v as Record<string, unknown>[] };
    }
  }
  return null;
}
/** Prefer the server's own (non-sensitive) message; fall back to a status-based sentence. */
export async function apiErrorMessage(res: { status: number; json: () => Promise<unknown> }): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown };
  const base = apiUnavailableMessage(res.status);
  return typeof body.message === 'string' && body.message && res.status !== 404 ? `${base} ${body.message.slice(0, 200)}` : base;
}
export function apiUnavailableMessage(status: number): string {
  if (status === 404) return 'The AI Workspace API is not deployed in this environment. Nothing is connected.';
  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) return 'Your role does not allow this.';
  if (status === 429) return 'Rate limit reached. Try again shortly.';
  return `The request failed (HTTP ${status}).`;
}

export interface ToolFilter { query: string; provider: string; risk: string; classification: string }
export const NO_TOOL_FILTER: ToolFilter = { query: '', provider: '', risk: '', classification: '' };
const classOf = (t: AiTool): 'read' | 'write' => t.classification ?? (t.readOnly === false || t.risk !== 'read' ? 'write' : 'read');
/** Search plus exact-match filters. Search covers name, provider and permission text; empty filter fields match everything. */
export function filterTools(tools: readonly AiTool[], f: ToolFilter): AiTool[] {
  const q = f.query.trim().toLowerCase();
  return tools.filter(t => (!f.provider || (t.provider ?? 'wecare') === f.provider) && (!f.risk || t.risk === f.risk) && (!f.classification || classOf(t) === f.classification)
    && (!q || `${t.name} ${t.provider ?? ''} ${t.permission}`.toLowerCase().includes(q)));
}
export const distinct = (vals: ReadonlyArray<string | undefined>): string[] => Array.from(new Set(vals.filter((v): v is string => !!v))).sort();
/** Health text never claims "healthy" without a recorded success. */
export function healthLabel(t: Pick<AiTool, 'healthStatus' | 'lastSuccessAt'>, now = Date.now()): string {
  const at = typeof t.lastSuccessAt === 'number' ? new Date(t.lastSuccessAt * 1000).toLocaleString() : null;
  if (t.healthStatus === 'ok') return at ? `Last run succeeded (${at})` : 'Last run succeeded';
  if (t.healthStatus === 'degraded') return at ? `Last run failed; last success ${at}` : 'Last run failed; never succeeded';
  void now;
  return 'No recorded run yet';
}
/** A tool that needs approval never runs from the form directly: the UI routes to the existing approvals flow. */
export const approvalRoute = (t: Pick<AiTool, 'needsApproval'>): { view: string } | null => (t.needsApproval ? { view: 'approvals' } : null);
export interface ExecFilter { query: string; outcome: string; decision: string; risk: string }
export const NO_EXEC_FILTER: ExecFilter = { query: '', outcome: '', decision: '', risk: '' };
export function filterExecutions<T extends { tool?: string; correlationId?: string; outcome?: string; decision?: string; risk?: string }>(rows: readonly T[], f: ExecFilter): T[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(r => (!f.outcome || r.outcome === f.outcome) && (!f.decision || r.decision === f.decision) && (!f.risk || r.risk === f.risk)
    && (!q || `${r.tool ?? ''} ${r.correlationId ?? ''}`.toLowerCase().includes(q)));
}
/** JSON text for download. Capped so a huge result cannot freeze the tab. */
export function toJsonExport(value: unknown, maxChars = 2_000_000): string {
  const text = JSON.stringify(value, null, 2) ?? 'null';
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}
/** Bounded view of a JSON value for the tree: depth and children are capped, never the whole payload. */
export const TREE_MAX_DEPTH = 6;
export const TREE_MAX_CHILDREN = 100;
export function treeEntries(value: unknown): Array<[string, unknown]> {
  if (Array.isArray(value)) return value.slice(0, TREE_MAX_CHILDREN).map((v, i) => [String(i), v]);
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).slice(0, TREE_MAX_CHILDREN);
  return [];
}
/** Provider probe row as returned by ws.provider_probes (result.data.probes). */
export interface ProbeRow { provider: string; ok: boolean; at: number | null; ageSeconds: number | null; fresh: boolean; model?: string | null; latencyMs?: number | null; detail?: string }
/** A probe reads as passing only when it succeeded AND is fresh. */
export function probeLabel(p: ProbeRow): string { return p.ok && p.fresh ? 'Passed (fresh)' : p.ok ? 'Passed, but stale' : 'Failed'; }
