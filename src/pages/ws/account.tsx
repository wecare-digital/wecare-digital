/**
 * /ws/account: the Partner's own tenant-scoped account.
 *
 * This is the only /ws route a Partner may open (WsShell redirects every other /ws route here and
 * renders no staff-wide content for them). The shared MyAccount implementation calls only
 * server-scoped /partners/* endpoints (scoped by the caller's custom:partner_waba_id) and
 * renders no staff account directory. Staff can open it too; they see the same self-view.
 * The legacy route /workspace/engage/whatsapp/my-account stays until its callers are migrated.
 */
import React from 'react';
import SEO from '../../components/SEO';
import WsShell from '../../components/ws/WsShell';
import MyAccount from '../../components/workspace/whatsapp/my-account';
import Button from '../../components/ui/Button';
export default function WsAccount( { signOut, user }: { signOut?: () => void; user?: unknown } ) {
  return (
    <>
      <SEO title="My account" description="Your WECARE.DIGITAL partner account." noindex />
      <WsShell active="account" user={ user } signOut={ signOut }>
        <MyAccount embedded />
        <Button variant="secondary" onClick={() => signOut?.()} disabled={!signOut}>Sign out</Button>
      </WsShell>
    </>
  );
}
