import Link from 'next/link';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import Table, { type Column } from '../../ui/Table';
import { WS_AI_VIEWS, canUseAiChat, providerStatusLabel, resolveWsAiView } from '../../../lib/wsAiAccess';
import { useUserRole } from '../../../hooks/useUserRole';
import { Status, useLoad } from './aiApi';
const AiChat = dynamic(() => import('./AiChat'), { ssr: false });
const AiApprovals = dynamic(() => import('./AiApprovals'), { ssr: false });
const AiExecutions = dynamic(() => import('./AiExecutions'), { ssr: false });
const AiHealth = dynamic(() => import('./AiHealth'), { ssr: false });
const AiExplorer = dynamic(() => import('./AiExplorer'), { ssr: false });
const AiUsage = dynamic(() => import('./AiUsage'), { ssr: false });
const AiConnections = dynamic(() => import('./AiConnections'), { ssr: false });
interface ProviderRow { id: string; name: string; auth: string; status: string; detail: string; enabled: boolean; storage?: { locator: string | null; present: boolean | null } }
const PROVIDER_COLUMNS: Column<ProviderRow>[] = [
  { key: 'name', header: 'Provider', rowHeader: true },
  { key: 'status', header: 'Verified status', render: r => providerStatusLabel(r.status) },
  { key: 'auth', header: 'Authentication' },
  { key: 'detail', header: 'Detail' },
];

function Providers() {
  const [res, reload] = useLoad<{ result: { data: { providers: ProviderRow[] } } }>('/ws-ai/providers');
  const rows = res.state === 'ready' ? res.data.result.data.providers : [];
  return <Status load={res} retry={reload}>
    <p>Status comes from credential metadata and recorded live probes. A provider shows as connected only after a successful probe in the last 24 hours. Secret values are never sent to the browser.</p>
    <Table<ProviderRow> ariaLabel="Model providers" caption="Model providers" keyField="id" data={rows} columns={PROVIDER_COLUMNS} />
  </Status>;
}

export default function AiWorkspace() {
  const router = useRouter();
  // Returning from Google sign-in lands on /ws/ai/?code=&state=; show the connections view so it can finish the exchange.
  const view = router.query.code && router.query.state ? 'connections' : resolveWsAiView(router.query.view);
  const { role, loading } = useUserRole();
  return <section aria-label="AI Workspace">
    <h1>AI Workspace</h1>
    <nav className="aiw-tabs" aria-label="AI Workspace sections">
      {WS_AI_VIEWS.map(v => <Link key={v.id} href={{ pathname: '/ws/ai', query: { view: v.id } }} aria-current={view === v.id ? 'page' : undefined}>{v.label}</Link>)}
    </nav>
    {view === 'chat' && (loading ? <p role="status">Checking access…</p> : canUseAiChat(role) ? <AiChat /> :
      <p role="alert">Your role cannot use AI chat. You can still read tool results in <Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>MCP Explorer</Link>.</p>)}
    {view === 'tools' && <AiExplorer />}
    {view === 'executions' && <AiExecutions />}
    {view === 'approvals' && <AiApprovals />}
    {view === 'providers' && <Providers />}
    {view === 'usage' && <AiUsage />}
    {view === 'health' && <AiHealth />}
    {view === 'connections' && <AiConnections />}
    <style jsx>{`
      .aiw-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 16px}
      .aiw-tabs :global(a){display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text-muted);text-decoration:none}
      .aiw-tabs :global(a[aria-current="page"]){background:var(--public-action-secondary-fill);color:var(--text-primary);font-weight:700}
      .aiw-tabs :global(a:focus-visible),section :global(button:focus-visible),section :global(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
      :global(.aiw-field){display:grid;gap:4px;margin-bottom:12px}
      :global(.aiw-field input){min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;width:100%}
      :global(.aiw-field textarea){width:100%;min-height:88px;padding:8px 10px;border:1px solid var(--border);border-radius:8px}
      :global(.aiw-mono){font-family:var(--font-mono,monospace)}
      :global(.aiw-filters){display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:12px 0}
      :global(.aiw-filters input[type="search"]){min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px}
      :global(.aiw-check){display:inline-flex;align-items:center;gap:6px;min-height:44px}
      :global(.aiw-banner){padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface)}
      :global(.aiw-meta){color:var(--text-muted);font-size:.9em}
      section :global(button[aria-pressed="true"]){background:var(--public-action-secondary-fill)}
      section :global(pre){overflow:auto;max-height:420px;padding:12px;border:1px solid var(--border);border-radius:8px}
    `}</style>
  </section>;
}
