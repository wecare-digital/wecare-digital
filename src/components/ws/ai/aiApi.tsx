import { useEffect, useState } from 'react';
import { authFetch } from '../../../api/client';
import { API_BASE } from '../../../config/constants';
import { apiErrorMessage } from '../../../lib/wsAiAccess';
import { classifyHttpError, newIdempotencyKey, type ClassifiedError } from '../../../lib/wsAiExplorer';
import Button from '../../ui/Button';
export type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };
/** GET a /ws-ai route. Nothing is cached or persisted: responses live only in component state. */
export async function getJson<T>(path: string, signal?: AbortSignal): Promise<Load<T>> {
  try {
    const res = await authFetch(`${API_BASE}${path}`, { signal, cache: 'no-store' });
    if (!res.ok) return { state: 'error', message: await apiErrorMessage(res) };
    return { state: 'ready', data: (await res.json()) as T };
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { state: 'loading' };
    return { state: 'error', message: 'Network error. Check your connection and retry.' };
  }
}
export function useLoad<T>(path: string | null) {
  const [value, setValue] = useState<Load<T>>({ state: 'loading' });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (path === null) return;
    const ctl = new AbortController();
    void getJson<T>(path, ctl.signal).then(v => { if (!ctl.signal.aborted) setValue(v); });
    return () => ctl.abort();
  }, [path, n]);
  return [value, () => { setValue({ state: 'loading' }); setN(x => x + 1); }] as const;
}
/** POST JSON to a /ws-ai route and return status plus parsed body (never throws on HTTP errors). */
export async function postJson<T>(path: string, body: unknown, headers?: Record<string, string>, signal?: AbortSignal): Promise<{ ok: boolean; status: number; body: T & { error?: string; message?: string } }> {
  const res = await authFetch(`${API_BASE}${path}`, { method: 'POST', body: JSON.stringify(body), headers, signal, cache: 'no-store' });
  const parsed = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: parsed };
}
export function Status({ load, retry, children }: { load: Load<unknown>; retry: () => void; children: React.ReactNode }) {
  if (load.state === 'loading') return <p role="status">Loading…</p>;
  if (load.state === 'error') return <div role="alert"><p>{load.message}</p><Button size="sm" onClick={retry}>Retry</Button></div>;
  return <>{children}</>;
}
export const newId = (): string =>
  (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '-');
/** Run one read-only catalog tool through POST /ws-ai/tools/call. State lives in the component only. */
export type ToolLoad<T> = { state: 'loading' } | { state: 'error'; error: ClassifiedError } | { state: 'ready'; data: T; truncated: boolean; correlationId: string };
export function useToolData<T>(tool: string | null, args: Record<string, unknown> = {}) {
  const [value, setValue] = useState<ToolLoad<T>>({ state: 'loading' });
  const [n, setN] = useState(0);
  const argKey = JSON.stringify(args);
  useEffect(() => {
    if (!tool) return;
    const ctl = new AbortController();
    const key = newIdempotencyKey();
    void postJson<{ correlationId: string; result?: { data: T; truncated: boolean } }>('/ws-ai/tools/call', { tool, arguments: JSON.parse(argKey) }, { 'Idempotency-Key': key }, ctl.signal)
      .then(r => {
        if (ctl.signal.aborted) return;
        if (r.ok && r.body.result) setValue({ state: 'ready', data: r.body.result.data, truncated: !!r.body.result.truncated, correlationId: r.body.correlationId });
        else setValue({ state: 'error', error: classifyHttpError(r.status, r.body.error, r.body.message) });
      })
      .catch(e => { if ((e as Error).name !== 'AbortError') setValue({ state: 'error', error: { kind: 'other', status: 0, code: 'network', title: 'Network error', text: 'Network error. Check your connection and retry.', retryable: true } }); });
    return () => ctl.abort();
  }, [tool, argKey, n]);
  return [value, () => { setValue({ state: 'loading' }); setN(x => x + 1); }] as const;
}
export function ErrorNotice({ error, retry }: { error: ClassifiedError; retry?: () => void }) {
  return <div role="alert" data-error-kind={error.kind}>
    <p><strong>{error.title}</strong>{error.status ? ` (HTTP ${error.status}${error.code ? `, ${error.code}` : ''})` : ''}</p>
    <p>{error.text}</p>
    {error.retryable && retry && <Button size="sm" onClick={retry}>Retry</Button>}
  </div>;
}
