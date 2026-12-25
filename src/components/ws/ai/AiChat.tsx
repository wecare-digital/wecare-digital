import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Button from '../../ui/Button';
import Checkbox from '../../ui/Checkbox';
import Select from '../../ui/Select';
import { CHAT_POLL_GIVE_UP_MS, MAX_CHAT_CHARS, applyChatStatus, firstSelectable, formatMicroUsd, nextPollDelay, type AiTool, type ChatTurnStatus, type ModelProvider } from '../../../lib/wsAiAccess';
import { Status, newId, postJson, useLoad, getJson } from './aiApi';
interface Msg { role: 'user' | 'assistant'; content: string; meta?: string; streaming?: boolean }
interface Convo { id: string; title: string; updatedAt: number; messageCount: number; snippet?: string }
/** Chat view. Conversation text is held in component state only (never written to browser storage or caches). */
export default function AiChat() {
  const [models, reloadModels] = useLoad<{ providers: ModelProvider[]; dailyLimitConfigured: boolean }>('/ws-ai/models');
  const [tools] = useLoad<{ tools: AiTool[] }>('/ws-ai/tools');
  const [picked, setChoice] = useState<{ provider: string; model: string } | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [attach, setAttach] = useState<string[]>([]);
  const [autoTools, setAutoTools] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [histKey, setHistKey] = useState(0);
  const [history, reloadHistory] = useLoad<{ conversations: Convo[] }>(`/ws-ai/conversations?${new URLSearchParams(submittedQuery ? { q: submittedQuery } : {}).toString()}&k=${histKey}`);
  const active = useRef<{ requestId: string; ctl: AbortController } | null>(null);
  const unmounted = useRef(false);
  useEffect(() => () => { unmounted.current = true; active.current?.ctl.abort(); }, []);
  const endRef = useRef<HTMLDivElement | null>(null);
  const providers = useMemo(() => (models.state === 'ready' ? models.data.providers : []), [models]);
  const readTools = useMemo(() => (tools.state === 'ready' ? tools.data.tools.filter(t => t.aiSelectable && t.readOnly !== false && !(t.inputSchema.required ?? []).length) : []), [tools]);
  const choice = picked ?? firstSelectable(providers);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [messages, busy]);
  const wait = (ms: number, signal: AbortSignal) => new Promise<void>(res => { const t = setTimeout(res, ms); signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });
  const modelsFor = providers.find(p => p.id === choice?.provider)?.models ?? [];
  const send = useCallback(async () => {
    const message = text.trim();
    if (!choice || !message || busy) return;
    const requestId = newId();
    const ctl = new AbortController();
    active.current = { requestId, ctl };
    setBusy(true); setError(''); setNotice('');
    setMessages(m => [...m, { role: 'user', content: message }]);
    setText('');
    const patch = (content: string, extra: Partial<Msg> = {}) => setMessages(m => { const c = m.slice(); c[c.length - 1] = { role: 'assistant', content, ...extra }; return c; });
    try {
      const r = await postJson<ChatTurnStatus>('/ws-ai/chat', {
        provider: choice.provider, model: choice.model, message, requestId,
        ...(conversationId ? { conversationId } : {}),
        ...(attach.length ? { tools: attach.map(tool => ({ tool, arguments: {} })) } : autoTools ? { autoTools: true } : {}),
      }, undefined, ctl.signal);
      if (!r.ok) { setError(`${r.body.message || 'The request failed.'} (${r.body.error ?? `HTTP ${r.status}`})`); return; }
      // The reply is produced by a background worker; poll its status and render the text as it arrives.
      setMessages(m => [...m, { role: 'assistant', content: '', streaming: true }]);
      let shown = ''; let offset = 0; let quiet = 0; let failures = 0; const started = Date.now(); let hint = r.body.pollAfterMs;
      for (;;) {
        await wait(nextPollDelay(quiet, hint), ctl.signal);
        if (ctl.signal.aborted || unmounted.current) { setError('Stopped waiting. The reply may still finish; check History before sending again.'); patch(shown); return; }
        if (Date.now() - started > CHAT_POLL_GIVE_UP_MS) { setError('The reply is taking too long. Check History before sending again.'); patch(shown); return; }
        const p = await getJson<ChatTurnStatus>(`/ws-ai/chat/status?requestId=${encodeURIComponent(requestId)}&offset=${offset}`, ctl.signal);
        if (p.state === 'error') {
          if (++failures >= 5) { setError(`${p.message} The reply was not confirmed. Check History before sending again.`); patch(shown); return; }
          quiet++; continue;
        }
        if (p.state !== 'ready') continue;
        failures = 0;
        const s = p.data; hint = s.pollAfterMs;
        const next = applyChatStatus(shown, s);
        quiet = next.length === shown.length ? quiet + 1 : 0;
        shown = next; offset = s.offset;
        if (!s.done) { patch(shown, { streaming: true }); continue; }
        const usage = s.costMicroUsd != null ? ` · ${s.inputTokens ?? 0} in / ${s.outputTokens ?? 0} out · ${formatMicroUsd(s.costMicroUsd)}` : '';
        if (s.status === 'completed') {
          if (s.conversationId) setConversationId(s.conversationId);
          const used = s.toolsUsed?.length ? ` · tools: ${s.toolsUsed.join(', ')}` : '';
          patch(shown, { meta: `${s.model ?? choice.model}${usage}${used}` });
          if (s.saved === false) setNotice('The reply was not saved to history because the conversation changed in another tab.');
          setHistKey(k => k + 1);
        } else if (s.status === 'cancelled') {
          patch(shown, { meta: `Cancelled${usage}` });
          setNotice('Cancelled. What had arrived is shown above and was not saved to history.');
        } else {
          patch(shown, { meta: `Failed${usage}` });
          setError(`${s.errorMessage || 'The request failed.'}${s.error ? ` (${s.error})` : ''}`);
        }
        return;
      }
    } catch (e) {
      setError((e as Error).name === 'AbortError' ? 'Stopped waiting. The reply may still finish; check History before sending again.' : 'Network error. The reply was not confirmed. Check History before sending again.');
    } finally { setBusy(false); active.current = null; }
  }, [attach, autoTools, busy, choice, conversationId, text]);
  const cancel = async () => {
    const a = active.current;
    if (!a) return;
    // Ask the server to stop; polling continues so the partial text and the settled cost are shown. The server answers
    // 409 when the turn already ended, which is fine.
    await postJson('/ws-ai/chat/cancel', { requestId: a.requestId }).catch(() => undefined);
  };
  const open = async (id: string) => {
    setError(''); setNotice('');
    const r = await getJson<{ id: string; messages: Msg[] }>(`/ws-ai/conversation?id=${encodeURIComponent(id)}`);
    if (r.state === 'ready') { setConversationId(id); setMessages(r.data.messages.map(m => ({ role: m.role, content: m.content }))); }
    else if (r.state === 'error') setError(r.message);
  };
  const fresh = () => { setConversationId(null); setMessages([]); setError(''); setNotice(''); };
  return (
    <div className="aic-grid">
      <aside aria-label="Conversation history">
        <form role="search" onSubmit={e => { e.preventDefault(); setSubmittedQuery(query.trim()); }}>
          <label htmlFor="aic-search">Search history</label>
          <input id="aic-search" type="search" value={query} onChange={e => setQuery(e.target.value)} />
          <Button type="submit" size="sm">Search</Button>{' '}
          {submittedQuery && <Button size="sm" onClick={() => { setQuery(''); setSubmittedQuery(''); }}>Clear</Button>}
        </form>
        <Button size="sm" onClick={fresh}>New chat</Button>
        <Status load={history} retry={reloadHistory}>
          {history.state === 'ready' && history.data.conversations.length === 0 && <p role="status">{submittedQuery ? 'No conversations match.' : 'No conversations yet.'}</p>}
          <ul className="aic-list">{history.state === 'ready' && history.data.conversations.map(c => <li key={c.id}>
            <Button variant="secondary" glyph={false} aria-pressed={c.id === conversationId} onClick={() => void open(c.id)}>
              <strong>{c.title || '(untitled)'}</strong>
              <span>{new Date(c.updatedAt * 1000).toLocaleString()} · {c.messageCount} messages</span>
              {c.snippet && <span>…{c.snippet}…</span>}
            </Button></li>)}</ul>
        </Status>
      </aside>
      <section aria-label="Chat">
        <Status load={models} retry={reloadModels}>
          {!choice && <div role="status">
            <p><strong>No model is available.</strong> A provider needs to be enabled, have an allow-listed model and a spending limit in configuration. Status per provider is under <Link href={{ pathname: '/ws/ai', query: { view: 'providers' } }}>Model providers</Link>.</p>
          </div>}
          {choice && <form onSubmit={e => { e.preventDefault(); void send(); }} className="aic-form">
            <div className="aic-row">
              <div><Select id="aic-provider" label="Provider" value={choice.provider}
                options={providers.filter(p => p.selectable && p.models.length).map(p => ({ value: p.id, label: p.name }))}
                onChange={v => { const p = providers.find(x => x.id === v); if (p) setChoice({ provider: p.id, model: p.models[0] }); }} /></div>
              <div><Select id="aic-model" label="Model" value={choice.model} options={modelsFor.map(m => ({ value: m, label: m }))}
                onChange={v => setChoice({ ...choice, model: v })} /></div>
            </div>
            <label className="aic-check"><Checkbox checked={autoTools} onChange={e => setAutoTools(e.target.checked)} /> Let the assistant choose and run read-only tools (Meta, WhatsApp, Razorpay, Maps, AWS, docs and more). Each run is audited.</label>
            {readTools.length > 0 && <fieldset><legend>Or attach specific tool results (turns automatic choice off)</legend>
              {readTools.map(t => <label key={t.name} className="aic-check"><Checkbox checked={attach.includes(t.name)}
                onChange={e => setAttach(a => (e.target.checked ? [...a, t.name].slice(0, 3) : a.filter(x => x !== t.name)))} /> {t.name}</label>)}
            </fieldset>}
            <div role="log" aria-live="polite" aria-label="Messages" className="aic-log" tabIndex={0}>
              {messages.length === 0 && !busy && <p>Ask something, for example “list my Meta ad accounts”, “show WhatsApp template status” or “how do I roll back the AI Workspace?”. The assistant picks read-only tools, runs them and answers from the results. Nothing here can change data; changes go through MCP Explorer with a human approval.</p>}
              {messages.map((m, i) => <div key={i} className={`aic-msg aic-${m.role}`}><strong>{m.role === 'user' ? 'You' : 'Assistant'}</strong><p>{m.content}</p>{m.streaming && <small role="status">Writing…</small>}{m.meta && <small>{m.meta}</small>}</div>)}
              {busy && !messages[messages.length - 1]?.streaming && <p role="status">Sending…</p>}
              <div ref={endRef} />
            </div>
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            <label htmlFor="aic-text">Message</label>
            <textarea id="aic-text" rows={4} value={text} maxLength={MAX_CHAT_CHARS} onChange={e => setText(e.target.value)} aria-describedby="aic-count" />
            <small id="aic-count">{text.length} / {MAX_CHAT_CHARS}. Emails, phone numbers, card numbers and keys are masked before they leave the platform.</small>
            <div>
              <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!text.trim()}>{busy ? 'Sending…' : 'Send'}</Button>{' '}
              {busy && <Button size="sm" onClick={() => void cancel()}>Cancel</Button>}
            </div>
          </form>}
        </Status>
      </section>
      <style jsx>{`
        .aic-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
        @media (min-width:900px){.aic-grid{grid-template-columns:300px minmax(0,1fr)}}
        .aic-list{list-style:none;margin:8px 0;padding:0;display:grid;gap:6px}
        .aic-list :global(button){width:100%;min-height:44px;text-align:left;display:flex;flex-direction:column;border:1px solid var(--border);border-radius:8px;background:var(--surface);padding:8px 12px}
        .aic-list :global(button[aria-pressed="true"]){background:var(--public-action-secondary-fill)}
        .aic-row{display:flex;flex-wrap:wrap;gap:12px}
        textarea,#aic-search{min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;width:100%;font:inherit}
        .aic-log{min-height:200px;max-height:480px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:12px;margin:12px 0}
        .aic-msg{margin-bottom:12px}.aic-msg p{white-space:pre-wrap;margin:4px 0}
        .aic-user strong{color:var(--accent)}
        .aic-check{display:inline-flex;align-items:center;gap:6px;min-height:44px;margin-right:12px}
        fieldset{border:1px solid var(--border);border-radius:8px;margin:12px 0}
        textarea:focus-visible,.aic-log:focus-visible,#aic-search:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      `}</style>
    </div>
  );
}
