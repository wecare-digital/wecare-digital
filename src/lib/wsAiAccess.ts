/** Pure helpers for the /ws/ai workspace. No network, no React, so they run in the Node contract checks. */
export type WsAiView = 'tools' | 'providers' | 'usage';
export const WS_AI_VIEWS: ReadonlyArray<{ id: WsAiView; label: string }> = [
  { id: 'tools', label: 'MCP Explorer' },
  { id: 'providers', label: 'Model providers' },
  { id: 'usage', label: 'Usage and audit' },
];
export function resolveWsAiView(raw: string | string[] | undefined): WsAiView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === 'providers' || v === 'usage' ? v : 'tools';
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
export function apiUnavailableMessage(status: number): string {
  if (status === 404) return 'The AI Workspace API is not deployed in this environment. Nothing is connected.';
  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) return 'Your role does not allow this.';
  if (status === 429) return 'Rate limit reached. Try again shortly.';
  return `The request failed (HTTP ${status}).`;
}
