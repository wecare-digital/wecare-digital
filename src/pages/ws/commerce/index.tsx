/**
 * /ws/commerce — Notion-inspired, mobile-first workspace for Orders and a
 * text-only, server-priced Catalog. The authenticated shell and proven Orders
 * logic are unchanged.
 *
 * The pricing catalog stays read-only. Admin-only Manage Catalog embeds the
 * existing native product editor; server-owned price/authorization stay unchanged.
 */
import React, { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/router';
import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import { useUserRole } from '../../../hooks/useUserRole';
import { resolveWsCommerceView, canManageWsCatalog } from '../../../lib/wsCommerceView';
import { searchReference } from '../../../lib/searchReference';

interface PageProps { signOut?: () => void; user?: any; }
interface PanelProps { signOut?: () => void; user?: any; embedded?: boolean; }

const Orders = dynamic<PanelProps>(
  () => import('../../../components/workspace/commerce/Orders'), { ssr: false },
);
const TravelRecords = dynamic(() => import('../../../components/workspace/commerce/TravelRecords'), { ssr: false });
const PriceCatalog = dynamic(
  () => import('../../../components/ws/commerce/PriceCatalogPanel'), { ssr: false },
);

const CatalogManager = dynamic<PanelProps>(
  () => import('../../../components/workspace/commerce/Catalog'), { ssr: false },
);

const RECORD_KIND: Record<string, 'search' | 'booking_request' | 'activity_search' | 'activity_request'> = {
  searches: 'search', bookings: 'booking_request', 'activity-searches': 'activity_search', 'activity-requests': 'activity_request',
};
const RECORD_PRODUCT: Record<string, 'flight' | 'activities'> = {
  searches: 'flight', bookings: 'flight', 'activity-searches': 'activities', 'activity-requests': 'activities',
};
const WsCommerce: React.FC<PageProps> = ({ signOut, user }) => {
  const router = useRouter();
  const { role, loading } = useUserRole();
  const canManage = canManageWsCatalog(role, loading);
  const view = resolveWsCommerceView(router.query.view);
  const searchId = searchReference(router.query.search);
  const ready = router.isReady && !loading;

  return (
    <>
      <SEO title="Commerce" description="WECARE workspace orders and verified price catalog." noindex />
      <WsShell active="commerce" user={user} signOut={signOut}>
        <section className="wsx">
          <header className="wsx-head">
            <p className="wsx-eyebrow">Workspace / Commerce</p>
            <h1 className="wsx-title">Commerce</h1>
            <p className="wsx-sub">Orders, itemised pricing and catalog management.</p>
          </header>

          <nav className="wsx-tabs" aria-label="Commerce sections">
            <Link href="/ws/commerce" className={view === 'orders' ? 'wsx-tab on' : 'wsx-tab'}
              aria-current={view === 'orders' ? 'page' : undefined}>All orders</Link>
            <Link href="/ws/commerce?view=searches" className={view === 'searches' ? 'wsx-tab on' : 'wsx-tab'} aria-current={view === 'searches' ? 'page' : undefined}>Flight searches</Link>
            <Link href="/ws/commerce?view=bookings" className={view === 'bookings' ? 'wsx-tab on' : 'wsx-tab'} aria-current={view === 'bookings' ? 'page' : undefined}>Booking requests</Link>
            <Link href="/ws/commerce?view=activity-searches" className={view === 'activity-searches' ? 'wsx-tab on' : 'wsx-tab'} aria-current={view === 'activity-searches' ? 'page' : undefined}>Activity searches</Link>
            <Link href="/ws/commerce?view=activity-requests" className={view === 'activity-requests' ? 'wsx-tab on' : 'wsx-tab'} aria-current={view === 'activity-requests' ? 'page' : undefined}>Activity requests</Link>
            <Link href="/ws/commerce?view=catalog" className={view === 'catalog' ? 'wsx-tab on' : 'wsx-tab'}
              aria-current={view === 'catalog' ? 'page' : undefined}>Pricing catalog</Link>
            {canManage && <Link href="/ws/commerce?view=manage" className={view === 'manage' ? 'wsx-tab on' : 'wsx-tab'}
              aria-current={view === 'manage' ? 'page' : undefined}>Manage catalog</Link>}
            <Link href="/ws/request" className="wsx-tab">Request</Link>
          </nav>

          <div className={view === 'orders' ? 'wsx-panel wsx-orders' : 'wsx-panel'}>
            <Suspense fallback={<p className="wsx-loading">Loading workspace…</p>}>
              {!ready ? <p role="status">Checking access…</p>
                : view === 'manage' ? (canManage ? <CatalogManager signOut={signOut} user={user} embedded />
                  : <p role="alert">Catalog management is restricted to administrators.</p>)
                : view === 'orders' ? <Orders signOut={signOut} user={user} embedded />
                 : view in RECORD_KIND ? <TravelRecords key={view + searchId} kind={RECORD_KIND[view]} product={RECORD_PRODUCT[view]} searchId={view === 'bookings' || view === 'activity-requests' ? searchId : undefined} />
                : <PriceCatalog />}
            </Suspense>
          </div>
        </section>

        <style jsx>{`
          .wsx{width:100%;min-width:0;display:grid;gap:18px}
          .wsx-head{display:grid;gap:5px}
          .wsx-eyebrow{margin:0;font-size:11px;font-weight:750;letter-spacing:.07em;text-transform:uppercase;color:var(--text-muted,#6b7280)}
          .wsx-title{margin:0;font-size:clamp(26px,3vw,33px);font-weight:750;letter-spacing:-.04em;color:var(--text,#1a1a1a)}
          .wsx-sub{margin:0;font-size:13px;line-height:1.6;color:var(--text-muted,#6b7280)}
          .wsx-tabs{display:flex;flex-wrap:wrap;gap:3px;width:max-content;max-width:100%;padding:4px;border:1px solid var(--border,#e5e7eb);border-radius:10px;background:var(--bg-secondary,#f9fafb)}
          .wsx-tabs :global(.wsx-tab){min-height:44px;display:inline-flex;align-items:center;justify-content:center;padding:8px 18px;box-sizing:border-box;border-radius:7px;text-decoration:none;color:var(--text-muted,#6b7280);font-weight:650;font-size:13px}
          .wsx-tabs :global(.wsx-tab:hover){color:var(--text,#1a1a1a)}
          .wsx-tabs :global(.wsx-tab.on){background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.07);color:var(--accent,#1a1a1a)}
          .wsx-tabs :global(.wsx-tab:focus-visible){outline:2px solid var(--accent,#1a1a1a);outline-offset:1px}
          .wsx-panel{min-width:0;max-width:100%}
          .wsx-orders{overflow-x:auto;-webkit-overflow-scrolling:touch}
          .wsx-loading{margin:0;padding:48px 12px;text-align:center;color:var(--text-muted,#6b7280)}
          @media(max-width:460px){.wsx-tabs{width:100%}.wsx-tabs :global(.wsx-tab){flex:1 1 0;padding:9px 12px}}
        `}</style>
      </WsShell>
    </>
  );
};

export default WsCommerce;
