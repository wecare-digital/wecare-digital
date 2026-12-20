import { useRouter } from 'next/router';
import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import Panel from '../../../panels/workspace/collect';

export default function Operation(session: { signOut?: () => void; user?: unknown }) {
  const {isReady, query} = useRouter();
  // A new recipient must never inherit the previous customer's selected file or invoice.
  const recipient = JSON.stringify([query.customer, query.contactId]);
  return (
    <WsShell active="settings" {...session}>
      <SEO title="Invoice workbench" description="Staff operations" noindex />
      {isReady && <Panel key={recipient} />}
    </WsShell>
  );
}
