import Link from 'next/link';
import dynamic from 'next/dynamic';
import {useRouter} from 'next/router';
import SEO from '../../components/SEO';
import WsShell from '../../components/ws/WsShell';
import RequestWorkspace from '../../components/workspace/service/RequestWorkspace';
import {wsFlightSubmissionPath} from '../../lib/recordIdentity';
import {useUserRole} from '../../hooks/useUserRole';
import {resolveWsRequestView,canAccessWsRequestTools} from '../../lib/wsRequestAccess';

const CustomerDropDocs = dynamic(() => import('../../components/workspace/service/CustomerDropDocs'), {ssr:false});
const ShipmentTrackingPanel = dynamic(() => import('../../components/workspace/service/ShipmentTrackingPanel'), {ssr:false});
const WhatsAppServiceLogs = dynamic(() => import('../../components/workspace/service/WhatsAppServiceLogs'), {ssr:false});
const VIEWS = [
  {id:'requests',label:'Requests'},
  {id:'flow-docs',label:'Customer uploads'},
  {id:'shipments',label:'Shipments'},
  {id:'whatsapp-logs',label:'WhatsApp service logs'},
] as const;

export default function WsRequest({signOut,user}: {signOut?: () => void; user?: unknown}) {
  const router=useRouter();
  const {role,loading}=useUserRole();
  const view=resolveWsRequestView(router.query.view);
  const permitted=router.isReady && canAccessWsRequestTools(role,loading);
  return <><SEO title="Request" description="Order responses, applications and private document operations." noindex />
    <WsShell active="request" user={user} signOut={signOut}>
      {!router.isReady || loading ? <p role="status">Checking access…</p> : !permitted ? <p role="alert">Request operations require administrator access.</p> : <>
        <nav className="ws-request-tools" aria-label="Request sections">
          {VIEWS.map(item=><Link key={item.id} aria-current={view===item.id?'page':undefined} href={{pathname:'/ws/request',query:{view:item.id}}}>{item.label}</Link>)}
          <Link href={wsFlightSubmissionPath('')}>Flight responses</Link>
        </nav>
        {view==='requests' && <RequestWorkspace compact />}
        {view==='flow-docs' && <CustomerDropDocs />}
        {view==='shipments' && <ShipmentTrackingPanel />}
        {view==='whatsapp-logs' && <WhatsAppServiceLogs inboxHref="/ws/inbox" />}
      </>}
      <style jsx>{`
        .ws-request-tools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px;padding:4px;border:1px solid var(--border);border-radius:10px;background:var(--bg-secondary)}
        .ws-request-tools :global(a){display:inline-flex;align-items:center;min-height:44px;padding:8px 14px;border-radius:7px;text-decoration:none;color:var(--text-muted)}
        .ws-request-tools :global(a[aria-current="page"]){background:var(--surface);color:var(--text-primary);font-weight:700}
        .ws-request-tools :global(a:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
      `}</style>
    </WsShell>
  </>;
}
