import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/vault';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Vault" description="Staff operations" noindex />
      <Panel />
    </WsShell>
  );
}
