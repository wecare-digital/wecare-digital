/**
 * /ws/settings — signed-in identity and existing device controls (FEAT-004).
 * Desktop Sign out now lives in the authenticated sidebar. This page keeps
 * a mobile-only Sign out fallback, because phones use bottom navigation.
 * No backend settings are invented here.
 *
 * Auth is automatic via AuthShell (see src/pages/_app.tsx); this page receives { signOut, user }.
 * Sign out is wired to the `signOut` prop, which already calls Cognito signOut then
 * router.push('/'). The one extra surface is PushOptIn — a self-contained control that registers a
 * device push token through an existing authenticated endpoint and renders NOTHING on web /
 * unsupported platforms, so it never shows an empty or dead section in a browser.
 * Sign-in & MFA is a direct search destination within Settings.
 * Fresh start (Admin only) deletes customer/chat/order data while keeping every paid customer;
 * see components/ws/settings/FreshStartPanel.tsx and operations/system-cleanup mode=fresh-start.
 */
import React from 'react';
import Link from 'next/link';
import {useRouter} from 'next/router';
import {resolveWsPlatformView, canAccessWsPlatform} from '../../../lib/wsPlatformAccess';
import { useUserRole } from '../../../hooks/useUserRole';
import SEO from '../../../components/SEO';
import WsShell from '../../../components/ws/WsShell';
import PushOptIn from '../../../components/PushOptIn';
import FreshStartPanel from '../../../components/ws/settings/FreshStartPanel';
import dynamic from 'next/dynamic';
import Button from '../../../components/ui/Button';
import { glyphs } from '../../../lib/iconGlyphs';
// Loaded only on this page and only in the browser: it calls Cognito with the signed-in user's
// own tokens, so there is nothing to prerender.
const TotpSetup = dynamic( () => import( '../../../components/security/TotpSetup' ), { ssr: false } );

const Architecture = dynamic(() => import('../../../components/workspace/platform/SystemArchitecture'), {ssr:false});
const LambdaInventory = dynamic(() => import('../../../components/workspace/platform/LambdaFunctions'), {ssr:false});
const CodeRepo = dynamic(() => import('../../../components/workspace/platform/CodeRepo'), {ssr:false});
const AiApprovals = dynamic(() => import('../../../components/ws/ai/AiApprovals'), {ssr:false});
const AdminOperations = dynamic(() => import('../../../components/ws/settings/WsAdminOperations'), {ssr:false});
const PLATFORM_VIEWS = [
  {id:'settings',label:'Account settings'},
  {id:'architecture',label:'Architecture snapshot'},
  {id:'lambda-inventory',label:'Lambda inventory'},
  {id:'code-repo',label:'Code Repo'},
  {id:'automation',label:'Automation'},
  {id:'content',label:'Content'},
  {id:'ai-approvals',label:'AI approvals'},
] as const;

interface PageProps { signOut?: () => void; user?: any; }

const WsSettings: React.FC<PageProps> = ( { signOut, user } ) => {
  const router = useRouter();
  const platformView = resolveWsPlatformView(router.query.view);
  const loginId = user?.signInDetails?.loginId || user?.email || '';
  const { role, loading } = useUserRole();
  const canViewPlatform = router.isReady && canAccessWsPlatform(role, loading);
  const canViewDesign = !loading && (role === 'Admin' || role === 'Operator' || role === 'Viewer');

  return (
    <>
      <SEO title="Settings" description="WECARE workspace settings." noindex />
      <WsShell active="settings" user={ user } signOut={ signOut }>
        <section className="ws-page">
          <header className="ws-page-head">
            <p className="ws-page-eyebrow">Workspace / Settings</p>
            <h1 className="ws-page-title">Settings</h1>
          </header>

          {canViewPlatform && <nav className="ws-platform-nav" aria-label="Platform and account settings">
            {PLATFORM_VIEWS.map(item => <Link key={item.id} aria-current={platformView===item.id?'page':undefined} href={{pathname:'/ws/settings',query:{view:item.id}}}>{item.label}</Link>)}
          </nav>}
          {platformView !== 'settings' && (!router.isReady || loading ? <p role="status">Checking access…</p> : !canViewPlatform ? <p role="alert">Platform diagnostics require administrator access.</p> : <>
            {platformView==='architecture' && <Architecture embedded user={user} signOut={signOut} />}
            {platformView==='lambda-inventory' && <LambdaInventory embedded user={user} signOut={signOut} />}
            {platformView==='code-repo' && <CodeRepo embedded user={user} signOut={signOut} />}
            {platformView==='ai-approvals' && <AiApprovals />}
            {(platformView==='automation'||platformView==='content') && <AdminOperations section={platformView} user={user} signOut={signOut} />}
          </>)}
          {platformView === 'settings' && <>
          <div className="ws-settings-card" data-wc-no-translate="true">
            <span className="ws-settings-label">Signed in as</span>
            <span className="ws-settings-id">{ loginId || 'Account' }</span>
          </div>

          <nav aria-label="Staff operations" className="ws-operations">
            <Link prefetch={false} href="/ws/operations/overview" className="ws-settings-card">Operations overview</Link>
            {!loading && role === 'Admin' && <Link prefetch={false} href="/ws/operations/request" className="ws-settings-card">Request workbench</Link>}
            <Link prefetch={false} href="/ws/operations/communications" className="ws-settings-card">Communications</Link>
            <Link prefetch={false} href="/ws/operations/customers" className="ws-settings-card">Customer records</Link>
            <Link prefetch={false} href="/ws/operations/commerce" className="ws-settings-card">Orders and catalog</Link>
            <Link prefetch={false} href="/ws/operations/payments" className="ws-settings-card">Payments and ledger</Link>
            <Link prefetch={false} href="/ws/operations/collect" className="ws-settings-card">Invoice workbench</Link>
            <Link prefetch={false} href="/ws/operations/vault" className="ws-settings-card">Vault</Link>
            <Link prefetch={false} href="/ws/operations/service" className="ws-settings-card">Service records</Link>
            {!loading && (role === 'Admin' || role === 'Operator') && <Link prefetch={false} href="/ws/operations/task" className="ws-settings-card">Tasks</Link>}
            {canViewPlatform && <Link prefetch={false} href="/ws/operations/content" className="ws-settings-card">Publishing</Link>}
            {canViewPlatform && <Link prefetch={false} href="/ws/operations/automation" className="ws-settings-card">Automation</Link>}
            {canViewPlatform && <Link prefetch={false} href="/ws/operations/platform" className="ws-settings-card">Platform</Link>}
            <Link prefetch={false} href="/ws/operations/engage-inbox" className="ws-settings-card">Unified inbox</Link>
            <Link prefetch={false} href="/ws/operations/engage-channels" className="ws-settings-card">Channels</Link>
            <Link prefetch={false} href="/ws/operations/engage-broadcast" className="ws-settings-card">Broadcast</Link>
            <Link prefetch={false} href="/ws/operations/engage-logs" className="ws-settings-card">Message logs</Link>
            <Link prefetch={false} href="/ws/operations/engage-settings" className="ws-settings-card">Channel settings</Link>
          </nav>
          {canViewDesign && <Link href="/ws/design-reference" className="ws-settings-card">Design Reference</Link>}

          {/* Self-contained: renders nothing on web/unsupported, so no empty section appears. */}
          <div className="ws-settings-push">
            <PushOptIn />
          </div>
          <section className="ws-settings-mfa" aria-labelledby="ws-settings-mfa-title">
            <h2 id="ws-settings-mfa-title" className="ws-settings-heading">Sign-in &amp; MFA</h2>
            <TotpSetup />
          </section>
          {/* Admin only (renders nothing otherwise); the server enforces Admin + MFA again. */}
          <FreshStartPanel />

          {/* Mobile fallback: on desktop Sign out is always in the sidebar foot. */}
          <Button data-wcs="pages-ws-settings-index" variant="ghost" glyph={ false } className="ws-settings-signout" onClick={ () => signOut?.() } disabled={ !signOut }>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{glyphs.signOut}</svg>
            Sign out
          </Button>
          </>}
        </section>

        <style jsx>{`
          .ws-page{ width:100%; min-width:0; }
          .ws-platform-nav{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px;padding:4px;border:1px solid var(--border);border-radius:10px;background:var(--bg-secondary);}
          .ws-platform-nav :global(a){display:inline-flex;align-items:center;padding:8px 14px;min-height:44px;border-radius:7px;text-decoration:none;color:var(--text-muted);}
          .ws-platform-nav :global(a[aria-current="page"]){background:var(--surface);color:var(--text-primary);font-weight:700;}
          .ws-platform-nav :global(a:focus-visible){outline:2px solid var(--accent);outline-offset:2px;}
          .ws-page-head{ display:grid; gap:4px; margin-bottom:16px; }
          .ws-page-eyebrow{
            margin:0;
            font-size:11px;
            font-weight:700;
            text-transform:uppercase;
            letter-spacing:0.6px;
            color:var(--text-muted,#6b7280);
          }
          .ws-page-title{
            margin:0;
            font-size:24px;
            font-weight:700;
            letter-spacing:-0.5px;
            color:var(--text,#1a1a1a);
          }
          .ws-operations{
            display:grid;
            grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));
            gap:8px;
            margin-bottom:16px;
          }
          .ws-page :global(a.ws-settings-card){
            display:flex;
            align-items:center;
            min-height:44px;
            padding:10px 14px;
            border:1px solid var(--border);
            border-radius:var(--radius-xl,14px);
            background:var(--surface);
            color:var(--text-primary);
            overflow-wrap:anywhere;
            text-decoration:none;
          }
          .ws-page :global(a.ws-settings-card:hover){background:var(--bg-secondary)}
          .ws-page :global(a.ws-settings-card:focus-visible){outline:2px solid currentColor;outline-offset:2px}
          .ws-settings-card{
            display:flex;
            flex-direction:column;
            gap:4px;
            padding:16px;
            margin-bottom:16px;
            border:1px solid var(--border,#e5e7eb);
            border-radius:var(--radius-xl,14px);
            background:var(--surface,#fff);
          }
          .ws-settings-label{
            font-size:12px;
            font-weight:700;
            text-transform:uppercase;
            letter-spacing:0.4px;
            color:var(--text-muted,#6b7280);
          }
          .ws-settings-id{
            font-size:16px;
            color:var(--text,#1a1a1a);
            overflow-wrap:anywhere;
          }
          /* PushOptIn draws its own top border; give it the card frame so it reads as a setting. */
          .ws-settings-push{
            margin-bottom:16px;
            border:1px solid var(--border,#e5e7eb);
            border-radius:var(--radius-xl,14px);
            background:var(--surface,#fff);
            overflow:hidden;
          }
          .ws-settings-push :global(.push-optin){ border-top:0; }
          .ws-settings-mfa{ margin-bottom:16px; min-width:0; }
          .ws-settings-heading{
            margin:0 0 8px;
            font-size:15px;
            font-weight:700;
            color:var(--text,#1a1a1a);
          }
          .ws-settings-signout{
            display:inline-flex;
            align-items:center;
            justify-content:center;
            gap:8px;
            min-height:var(--tap-min,44px);
            padding:12px 20px;
            border:1px solid var(--border,#e5e7eb);
            border-radius:var(--radius-md,8px);
            background:var(--surface,#fff);
            color:var(--text-muted,#6b7280);
            font-size:15px;
            font-weight:600;
            cursor:pointer;
            transition:border-color var(--transition-normal,0.15s ease),color var(--transition-normal,0.15s ease),background var(--transition-normal,0.15s ease);
          } :global([data-wcs="pages-ws-settings-index"].ws-settings-signout){
            display:inline-flex;
            align-items:center;
            justify-content:center;
            gap:8px;
            min-height:var(--tap-min,44px);
            padding:12px 20px;
            border:1px solid var(--border,#e5e7eb);
            border-radius:var(--radius-md,8px);
            background:var(--surface,#fff);
            color:var(--text-muted,#6b7280);
            font-size:15px;
            font-weight:600;
            cursor:pointer;
            transition:border-color var(--transition-normal,0.15s ease),color var(--transition-normal,0.15s ease),background var(--transition-normal,0.15s ease);
          }
          .ws-settings-signout:hover:not(:disabled){
            border-color:var(--danger,#374151);
            color:var(--danger,#374151);
            background:var(--danger-light,#f5f5f5);
          } :global([data-wcs="pages-ws-settings-index"].ws-settings-signout:hover:not(:disabled)){
            border-color:var(--danger,#374151);
            color:var(--danger,#374151);
            background:var(--danger-light,#f5f5f5);
          }
          .ws-settings-signout:disabled{opacity:.55;cursor:not-allowed} :global([data-wcs="pages-ws-settings-index"].ws-settings-signout:disabled){opacity:.55;cursor:not-allowed}
          .ws-settings-signout:focus-visible{
            outline:2px solid var(--accent,#1a1a1a);
            outline-offset:2px;
          } :global([data-wcs="pages-ws-settings-index"].ws-settings-signout:focus-visible){
            outline:2px solid var(--accent,#1a1a1a);
            outline-offset:2px;
          }
          /* Desktop uses the persistent sidebar Sign out, so don't duplicate it. */
          @media(min-width:768px){
            .ws-settings-signout{display:none} :global([data-wcs="pages-ws-settings-index"].ws-settings-signout){display:none}
          }
        `}</style>
      </WsShell>
    </>
  );
};

export default WsSettings;
