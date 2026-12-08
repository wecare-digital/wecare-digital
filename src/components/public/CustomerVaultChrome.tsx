/**
 * Shared public chrome for the private, exact-file Vault handoff.
 *
 * /vault intentionally bypasses _app's public branch: invalid/missing targets,
 * authentication handoffs and expired or foreign files must redirect silently.
 * GetPage mounts this only after owner-scoped verification or a failed lookup
 * needs a retry action. It must not mount a floating or inline notice surface.
 */
import React from 'react';
import Header from '../Header';
import Footer from '../Footer';
import PublicShare from '../PublicShare';
import SupportWidget from '../SupportWidget';
import PublicPolicyDetails from './PublicPolicyDetails';
import PublicPageFoundation from './PublicPageFoundation';
import { SITE_ORIGIN } from '../../config/share';

// Never share /vault/?file=<id>. Its opaque identifier identifies a private file;
// the shared public action dock may advertise only a general, non-file URL.
const SAFE_VAULT_SHARE_URL = `${ SITE_ORIGIN }/orders/`;

export default function CustomerVaultChrome ( { children }: { children: React.ReactNode } ): React.ReactElement {
  return (
    <>
      <PublicPageFoundation />
      <Header />
      <span id="public-content-start" tabIndex={ -1 } />
      { children }
      <PublicPolicyDetails />
      <div className="vault-public-action-tail" data-public-auth-button-theme="active">
        <PublicShare
          url={ SAFE_VAULT_SHARE_URL }
          title="WECARE.DIGITAL Orders"
          label="Share Orders"
        />
        <p className="vault-share-note">
          Sharing opens Orders, not this private document.
        </p>
      </div>
      <Footer />
      <SupportWidget />
      <style jsx>{`
        .vault-share-note{
          max-width:var(--public-reading-max);margin:12px 0 0;
          font-size:var(--public-supporting-size);line-height:1.5;
          color:var(--public-muted);
        }
      `}</style>
    </>
  );
}
