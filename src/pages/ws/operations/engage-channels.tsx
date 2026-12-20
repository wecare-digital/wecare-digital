import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/engage/channels';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Channels" description="Staff operations" noindex />
      <Panel {...session} />
    </WsShell>
  );
}
