/** Pure helpers for the /ws/ai workspace. No network, no React, so they run in the Node contract checks. */
export type WsAiView = 'chat' | 'tools' | 'executions' | 'approvals' | 'providers' | 'usage';
export const WS_AI_VIEWS: ReadonlyArray<{ id: WsAiView; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'tools', label: 'MCP Explorer' },
  { id: 'executions', label: 'Execution history' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'providers', label: 'Model providers' },
  { id: 'usage', label: 'Usage and audit' },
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

export interface JsonSchemaProp { type?: string; enum?: unknown[]; description?: string; minimum?: number; maximum?: number; maxLength?: number }
export interface ToolSchema { type: 'object'; properties: Record<string, JsonSchemaProp>; required?: string[] }
export interface AiTool {
  name: string; risk: string; roles: string[]; permission: string;
  needsApproval: boolean; needsMfa: boolean; aiSelectable: boolean; tenantScoped: boolean; inputSchema: ToolSchema;
  provider?: string; version?: string; readOnly?: boolean; timeoutSeconds?: number; ratePerMinute?: number; costClass?: string;
  idempotencyRequired?: boolean; sensitivity?: string; audited?: boolean;
}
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
    if (prop.type === 'integer' || prop.type === 'number') {
      const n = Number(text);
      if (!Number.isFinite(n) || (prop.type === 'integer' && !Number.isInteger(n))) { errors[key] = 'Enter a number'; continue; }
      if (prop.minimum !== undefined && n < prop.minimum) { errors[key] = `At least ${prop.minimum}`; continue; }
      if (prop.maximum !== undefined && n > prop.maximum) { errors[key] = `At most ${prop.maximum}`; continue; }
      args[key] = n;
    } else if (prop.type === 'boolean') {
      if (text !== 'true' && text !== 'false') { errors[key] = 'Choose true or false'; continue; }
      args[key] = text === 'true';
    } else {
      if (prop.enum && !prop.enum.includes(text)) { errors[key] = 'Choose an allowed value'; continue; }
      if (prop.maxLength !== undefined && text.length > prop.maxLength) { errors[key] = `At most ${prop.maxLength} characters`; continue; }
      args[key] = text;
    }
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
  if (status === 503) return 'The workspace storage or a required service is unavailable. Nothing was changed. Try again in a moment.';
  return `The request failed (HTTP ${status}).`;
}
