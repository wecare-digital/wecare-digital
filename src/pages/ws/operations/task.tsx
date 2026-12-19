import { useUserRole } from '../../../hooks/useUserRole';
import { shouldShowWsTasks } from '../../../lib/wsTaskView';
import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/task';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  const {role, loading} = useUserRole();
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Tasks" description="Staff operations" noindex />
       {loading ? <p role="status">Checking access…</p> :
        shouldShowWsTasks(role, loading, true, {view: 'tasks'}) ? <Panel {...session} wsMode /> :
          <p role="alert">Tasks require Admin or Operator access.</p>}
    </WsShell>
  );
}
