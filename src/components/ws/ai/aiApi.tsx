import { useEffect, useState } from 'react';
import { authFetch } from '../../../api/client';
import { API_BASE } from '../../../config/constants';
import { apiErrorMessage } from '../../../lib/wsAiAccess';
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
