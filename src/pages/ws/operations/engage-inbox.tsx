import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/engage/inbox';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Unified inbox" description="Staff operations" noindex />
      <Panel {...session} />
    </WsShell>
  );
}
