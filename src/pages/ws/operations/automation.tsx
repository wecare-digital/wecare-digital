import { useUserRole } from '../../../hooks/useUserRole';
import { canAccessWsPlatform } from '../../../lib/wsPlatformAccess';
import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/automation';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  const {role, loading} = useUserRole();
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Automation" description="Staff operations" noindex />
      {loading ? <p role="status">Checking access…</p> :
        canAccessWsPlatform(role, loading) ? <Panel {...session} /> :
          <p role="alert">These tools require administrator access.</p>}
    </WsShell>
  );
}
