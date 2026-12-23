import { useUserRole } from '../../hooks/useUserRole';
import { canOpenAiWorkspace } from '../../lib/wsAiAccess';
import SEO from '../../components/SEO';
import WsShell from '../../components/ws/WsShell';
import AiWorkspace from '../../components/ws/ai/AiWorkspace';

export default function WsAiPage(session: { signOut?: () => void; user?: unknown }) {
  const { role, loading } = useUserRole();
  return (
    <WsShell active="ai" {...session}>
      <SEO title="AI Workspace" description="Staff operations" noindex />
      {loading ? <p role="status">Checking access…</p> :
        canOpenAiWorkspace(role, loading) ? <AiWorkspace /> :
          <p role="alert">The AI Workspace requires a staff role.</p>}
    </WsShell>
  );
}
