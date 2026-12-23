import Link from 'next/link';
import { useRouter } from 'next/router';
import dynamic from 'next/dynamic';
import { WS_AI_VIEWS, canUseAiChat, resolveWsAiView } from '../../../lib/wsAiAccess';
import { useUserRole } from '../../../hooks/useUserRole';
const AiChat = dynamic(() => import('./AiChat'), { ssr: false });
const AiApprovals = dynamic(() => import('./AiApprovals'), { ssr: false });
const AiExplorer = dynamic(() => import('./AiExplorer'), { ssr: false });
const Executions = dynamic(() => import('./AiOps').then(m => m.Executions), { ssr: false });
const Providers = dynamic(() => import('./AiOps').then(m => m.Providers), { ssr: false });
const Usage = dynamic(() => import('./AiOps').then(m => m.Usage), { ssr: false });
export default function AiWorkspace() {
  const router = useRouter();
  const view = resolveWsAiView(router.query.view);
  const { role, loading } = useUserRole();
  return <section aria-label="AI Workspace">
    <h1>AI Workspace</h1>
    <nav className="aiw-tabs" aria-label="AI Workspace sections">
      {WS_AI_VIEWS.map(v => <Link key={v.id} href={{ pathname: '/ws/ai', query: { view: v.id } }} aria-current={view === v.id ? 'page' : undefined}>{v.label}</Link>)}
    </nav>
    {view === 'chat' && (loading ? <p role="status">Checking access…</p> : canUseAiChat(role) ? <AiChat /> :
      <p role="alert">Your role cannot use AI chat. You can still read tool results in <Link href={{ pathname: '/ws/ai', query: { view: 'tools' } }}>MCP Explorer</Link>.</p>)}
    {view === 'tools' && <AiExplorer />}
    {view === 'executions' && <Executions />}
    {view === 'approvals' && <AiApprovals />}
    {view === 'providers' && <Providers />}
    {view === 'usage' && <Usage />}
    <style jsx>{`
      .aiw-tabs{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 16px}
      .aiw-tabs :global(a){display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text-muted);text-decoration:none}
      .aiw-tabs :global(a[aria-current="page"]){background:var(--public-action-secondary-fill);color:var(--text-primary);font-weight:700}
      .aiw-tabs :global(a:focus-visible),section :global(button:focus-visible),section :global(input:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
      .aiw-filters{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:12px 0}
      .aiw-check{display:inline-flex;align-items:center;gap:6px;min-height:44px}
      .aiw-banner{padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface)}
      .aiw-mono,.aiw-field :global(textarea){font-family:var(--font-mono,monospace)}
      .aiw-field :global(textarea){width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px}
      section :global(button[aria-pressed="true"]){background:var(--public-action-secondary-fill)}
      .aiw-field{display:grid;gap:4px;margin-bottom:12px}
      .aiw-field :global(input){min-height:44px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;width:100%}
      .aiw-meta{color:var(--text-muted);font-size:.9em}
      section :global(pre){overflow:auto;max-height:420px;padding:12px;border:1px solid var(--border);border-radius:8px}
    `}</style>
  </section>;
}
