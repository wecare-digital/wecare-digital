import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Button from '../../ui/Button';
import { MAX_CHAT_CHARS, firstSelectable, formatMicroUsd, type AiTool, type ModelProvider } from '../../../lib/wsAiAccess';
import { Status, newId, postJson, useLoad, getJson } from './aiApi';
interface Msg { role: 'user' | 'assistant'; content: string; meta?: string }
interface Convo { id: string; title: string; updatedAt: number; messageCount: number; snippet?: string }
interface ChatReply { requestId: string; conversationId: string; reply: string | null; saved?: boolean; model: string; usage?: { inputTokens: number; outputTokens: number; costMicroUsd: number }; warnings?: string[] }
/** Chat view. Conversation text is held in component state only (never written to browser storage or caches). */
export default function AiChat() {
  const [models, reloadModels] = useLoad<{ providers: ModelProvider[]; dailyLimitConfigured: boolean }>('/ws-ai/models');
  const [tools] = useLoad<{ tools: AiTool[] }>('/ws-ai/tools');
  const [picked, setChoice] = useState<{ provider: string; model: string } | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [attach, setAttach] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [histKey, setHistKey] = useState(0);
  const [history, reloadHistory] = useLoad<{ conversations: Convo[] }>(`/ws-ai/conversations?${new URLSearchParams(submittedQuery ? { q: submittedQuery } : {}).toString()}&k=${histKey}`);
  const active = useRef<{ requestId: string; ctl: AbortController } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const providers = useMemo(() => (models.state === 'ready' ? models.data.providers : []), [models]);
  const readTools = useMemo(() => (tools.state === 'ready' ? tools.data.tools.filter(t => t.aiSelectable && t.readOnly !== false && !(t.inputSchema.required ?? []).length) : []), [tools]);
  const choice = picked ?? firstSelectable(providers);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [messages, busy]);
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
    try {
      const r = await postJson<ChatReply>('/ws-ai/chat', {
        provider: choice.provider, model: choice.model, message, requestId,
        ...(conversationId ? { conversationId } : {}),
        ...(attach.length ? { tools: attach.map(tool => ({ tool, arguments: {} })) } : {}),
      }, undefined, ctl.signal);
      if (!r.ok) { setError(`${r.body.message || 'The request failed.'} (${r.body.error ?? `HTTP ${r.status}`})`); return; }
      const b = r.body;
      setConversationId(b.conversationId);
      setMessages(m => [...m, { role: 'assistant', content: b.reply ?? '(reply unavailable)', meta: b.usage ? `${b.model} · ${b.usage.inputTokens} in / ${b.usage.outputTokens} out · ${formatMicroUsd(b.usage.costMicroUsd)}` : b.model }]);
      if (b.saved === false) setNotice('The reply was not saved to history because the conversation changed in another tab.');
      if (b.warnings?.length) setNotice(n => `${n} Instruction-like text was detected in the input (${b.warnings!.join(', ')}); it was treated as data.`.trim());
      setHistKey(k => k + 1);
    } catch (e) {
      setError((e as Error).name === 'AbortError' ? 'Cancelled. A provider call already in flight may still be charged.' : 'Network error. The reply was not confirmed. Check History before sending again.');
    } finally { setBusy(false); active.current = null; }
  }, [attach, busy, choice, conversationId, text]);
  const cancel = async () => {
    const a = active.current;
    if (!a) return;
    a.ctl.abort();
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
              <div><label htmlFor="aic-provider">Provider</label>
                <select id="aic-provider" value={choice.provider} onChange={e => { const p = providers.find(x => x.id === e.target.value); if (p) setChoice({ provider: p.id, model: p.models[0] }); }}>
                  {providers.filter(p => p.selectable && p.models.length).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></div>
              <div><label htmlFor="aic-model">Model</label>
                <select id="aic-model" value={choice.model} onChange={e => setChoice({ ...choice, model: e.target.value })}>
                  {modelsFor.map(m => <option key={m} value={m}>{m}</option>)}
                </select></div>
            </div>
            {readTools.length > 0 && <fieldset><legend>Attach read-only tool results (optional)</legend>
              {readTools.map(t => <label key={t.name} className="aic-check"><input type="checkbox" checked={attach.includes(t.name)}
                onChange={e => setAttach(a => (e.target.checked ? [...a, t.name].slice(0, 3) : a.filter(x => x !== t.name)))} /> {t.name}</label>)}
            </fieldset>}
            <div role="log" aria-live="polite" aria-label="Messages" className="aic-log" tabIndex={0}>
              {messages.length === 0 && !busy && <p>Ask something. Replies arrive whole (streaming is not available on this API). Nothing here can change data; changes go through MCP Explorer with a human approval.</p>}
              {messages.map((m, i) => <div key={i} className={`aic-msg aic-${m.role}`}><strong>{m.role === 'user' ? 'You' : 'Assistant'}</strong><p>{m.content}</p>{m.meta && <small>{m.meta}</small>}</div>)}
              {busy && <p role="status">Waiting for the model…</p>}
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
        select,textarea,#aic-search{min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;width:100%;font:inherit}
        .aic-log{min-height:200px;max-height:480px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:12px;margin:12px 0}
        .aic-msg{margin-bottom:12px}.aic-msg p{white-space:pre-wrap;margin:4px 0}
        .aic-user strong{color:var(--accent)}
        .aic-check{display:inline-flex;align-items:center;gap:6px;min-height:44px;margin-right:12px}
        fieldset{border:1px solid var(--border);border-radius:8px;margin:12px 0}
        textarea:focus-visible,select:focus-visible,.aic-log:focus-visible,#aic-search:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      `}</style>
    </div>
  );
}
