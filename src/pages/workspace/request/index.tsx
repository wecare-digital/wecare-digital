/** Request is an authenticated operational index, not a second data store.
 * Existing Orders, Flow, document, Vault and invoice API contracts remain authoritative.
 */
import React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/router';
import SEO from '../../../components/SEO';
import PageShell from '../../../components/PageShell';
import { useUserRole } from '../../../hooks/useUserRole';

interface PageProps { signOut?: () => void; user?: any; }
const Orders = dynamic(() => import('../../../components/workspace/commerce/Orders'), { ssr: false });
const Submissions = dynamic(() => import('../../../components/workspace/whatsapp/flow-hub'), { ssr: false });
const DropDocs = dynamic(() => import('../../../components/workspace/service/CustomerDropDocs'), { ssr: false });
const Vault = dynamic(() => import('../../../components/workspace/pay/VaultWorkbench'), { ssr: false });
const Invoices = dynamic(() => import('../../../components/workspace/pay/InvoiceRecords'), { ssr: false });
const TABS = [
  { id: 'orders', label: 'Orders & responses' },
  { id: 'submissions', label: 'Form submissions' },
  { id: 'drop-docs', label: 'Drop Docs' },
  { id: 'vault', label: 'Vault files' },
  { id: 'invoices', label: 'Invoices' },
];

export default function RequestWorkspace ({ signOut, user }: PageProps) {
  const router = useRouter();
  const { role, loading } = useUserRole();
  // Keep write-capable legacy panels off Viewer and Partner surfaces. Each
  // existing API must still independently validate staff role and ownership.
  const operator = role === 'Admin' || role === 'Operator';
  const tabs = operator ? TABS : TABS.filter(tab => tab.id === 'submissions');
  const requested = typeof router.query.view === 'string' ? router.query.view : '';
  const view = tabs.some(tab => tab.id === requested) ? requested : tabs[0].id;
  return <>
    <SEO title="Request" description="Order requests, responses, documents and invoices." noindex />
    { loading ? <p role="status">Checking staff access…</p> : !operator && role !== 'Viewer'
      ? <p role="alert">You do not have access to Request operations.</p>
      : <PageShell title="Request" subtitle="Review order requests, publish customer responses and work with existing document and invoice records."
          tabs={ tabs } activeTab={ view }
          onTabChange={ next => { if (tabs.some(tab => tab.id === next)) void router.push({ pathname: '/workspace/request', query: { view: next } }); } }>
        { () => view === 'submissions' ? <Submissions key={ view } signOut={ signOut } user={ user } embedded responsesOnly />
          : view === 'orders' ? <Orders key={ view } signOut={ signOut } user={ user } embedded />
          : view === 'drop-docs' ? <DropDocs key={ view } />
          : view === 'vault' ? <section key={ view }><p><Link href="/workspace/vault">Upload and publish a private file in Vault</Link></p><Vault embedded workspaceView="display" /></section>
          : <Invoices key={ view } signOut={ signOut } user={ user } embedded /> }
      </PageShell> }
  </>;
}
