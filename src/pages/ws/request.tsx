import SEO from '../../components/SEO';
import WsShell from '../../components/ws/WsShell';
import RequestWorkspace from '../../components/workspace/service/RequestWorkspace';

export default function WsRequest({signOut,user}: {signOut?: () => void; user?: unknown}) {
  return <><SEO title="Request" description="Order responses, applications and private document operations." noindex />
    <WsShell active="request" user={user} signOut={signOut}><RequestWorkspace compact /></WsShell>
  </>;
}
