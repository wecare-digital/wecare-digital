import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/request';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Request workbench" description="Staff operations" noindex />
      <Panel />
    </WsShell>
  );
}
