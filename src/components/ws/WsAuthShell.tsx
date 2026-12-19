/**
 * Homepage-aligned /ws sign-in.
 *
 * The user sees the site's existing BrandBadge: a transparent inline SVG
 * mark to the left of WECARE.DIGITAL in the exact homepage lime typography,
 * above Cognito's real credential form. Header, share and footer are shared.
 * No simulated workspace, marketing panel or second auth implementation.
 * When Cognito authenticates, the public chrome unmounts and the /ws page
 * continues rendering through its existing WsShell.
 */
import type React from 'react';
import { Fragment, useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Button from '../ui/Button';
import { useUserRole } from '../../hooks/useUserRole';
import { getWsRouteAccess, PARTNER_WS_HOME } from '../../lib/wsStaffAccess';
import '../../lib/amplifyConfig';
import { Authenticator, ThemeProvider, type Theme, useAuthenticator } from '@aws-amplify/ui-react';
import Header from '../Header';
import BrandBadge from '../BrandBadge';
import Footer from '../Footer';
import PublicShare from '../PublicShare';
import { ActionFeedbackSlot } from '../../contexts/ActionFeedbackSlot';
import WsNotionTheme from './WsNotionTheme';
import StaffSessionRenewal from '../security/StaffSessionRenewal';

/* Use the SAME BrandBadge as the public product heroes and legacy sign-in.
   Its BrandMark is the original S3 vector path with the embedded white
   rectangle removed and viewBox tightly cropped: transparent, no icon fetch,
   no white-square workaround. It already uses the canonical Inter text style. */
const WsBrandHeader = (): React.JSX.Element => (
  <h1 className="wsauth-eyebrow">
    <BrandBadge label="WECARE.DIGITAL" />
  </h1>
);

/* Visual-only Amplify tokens; the shared /ws theme owns fields and buttons. */
const wsAuthTheme: Theme = {
  name: 'ws-homepage-lime-auth',
  tokens: {
    colors: {
      brand: {
        primary: {
          10: { value: '#faffec' },
          20: { value: '#f0fad5' },
          40: { value: '#dff6a1' },
          60: { value: '#d1f470' },
          80: { value: '#1a1a1a' },
          90: { value: '#1a1a1a' },
          100: { value: '#1a1a1a' },
        },
      },
      font: { interactive: { value: '#1a1a1a' } },
      background: {
        primary: { value: '#ffffff' },
        secondary: { value: '#f5f6f3' },
      },
    },
    components: {
      authenticator: {
        router: { borderWidth: { value: '0' }, boxShadow: { value: 'none' } },
      },
      fieldcontrol: {
        borderWidth: { value: '0px' },
        borderColor: { value: 'transparent' },
        borderRadius: { value: '13px' },
        fontSize: { value: '16px' },
      },
    },
    fonts: {
      default: {
        variable: { value: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
        static: { value: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
      },
    },
  },
};

const WsAuthGate: React.FC<{ children: React.ReactNode }> = ( { children } ) => {
  const { authStatus, route } = useAuthenticator( ( ctx ) => [ ctx.authStatus, ctx.route ] );
  if ( authStatus === 'authenticated' ) return <>{ children }</>;

  return (
    <div className="wsauth-shell ws-notion-auth" data-wsauth-signin={ route === 'signIn' ? 'true' : undefined }>
      <WsNotionTheme />
      <>
        <Header />
        <div className="wsauth-site">
          <main className="wsauth-login-main" aria-label="WECARE.DIGITAL workspace sign in">
            <div className="wsauth-form">
              <ActionFeedbackSlot />
              { children }
            </div>
          </main>
          {/* Share the public homepage, never a protected workspace URL. */}
          <div className="wsauth-public-share">
            <PublicShare url="https://wecare.digital/" title="WECARE.DIGITAL" />
          </div>
          <Footer />
        </div>
      </>
    </div>
  );
};

// Resolve the Cognito role before invoking the protected route renderer. Never
// mount staff navigation, data loaders or widgets for Partner/unknown sessions.
// Partners may render only the canonical tenant-scoped account. The legacy
// route remains available for rollback until tenant acceptance is verified.
function WsStaffAccessGate({ render, signOut }: {
  render: () => React.ReactNode;
  signOut: () => void;
}) {
  const { role, loading } = useUserRole();
  const router = useRouter();
  const access = getWsRouteAccess(role, loading, router.pathname);
  useEffect(() => {
    if (router.isReady && access === 'partner-redirect') {
      void router.replace(PARTNER_WS_HOME).catch(() => { /* keep the explicit account link available */ });
    }
  }, [access, router]);
  if (access === 'staff' || access === 'partner') return <>{render()}</>;

  return (
    <main className="wsauth-shell ws-notion-auth" aria-label="Workspace access">
      <WsNotionTheme />
      <div className="wsauth-login-main">
        <div className="wsauth-form">
          {access === 'loading' ? <p role="status">Checking workspace access…</p> :
            access === 'partner-redirect' ? (
              <>
                <h1>Partner account</h1>
                <p>Open your own WhatsApp account. Staff workspace tools are restricted.</p>
                <Link href={PARTNER_WS_HOME}>Open my account</Link>
              </>
            ) : <p role="alert">Staff access could not be verified. Sign out and try again, or contact your administrator.</p>}
          <Button variant="secondary" onClick={signOut}>Sign out</Button>
        </div>
      </div>
    </main>
  );
}

// Activate only in an authenticated-route shell, not on public pages.
import { activateStaffPersistence, logoutStaffSession } from '../../lib/staffPersistentSession';
activateStaffPersistence();

const WsAuthShell: React.FC<{
  children: ( props: { signOut?: () => void; user?: unknown } ) => React.ReactNode;
}> = ( { children } ) => (
  <ThemeProvider theme={ wsAuthTheme }>
    <Authenticator.Provider>
      <WsAuthGate>
        <Authenticator hideSignUp={ true } components={ { Header: WsBrandHeader } }>
          { ( { signOut, user } ) => {
            const handleSignOut = async () => {
              const revoked = await logoutStaffSession(signOut);
              if (!revoked) console.warn('Staff session revocation unconfirmed; browser restoration blocked.');
            };
            return <Fragment key={user?.userId}>
              <StaffSessionRenewal />
              <WsStaffAccessGate signOut={handleSignOut} render={() => children({ signOut: handleSignOut, user })} />
            </Fragment>;
          } }
        </Authenticator>
      </WsAuthGate>
    </Authenticator.Provider>
  </ThemeProvider>
);

export default WsAuthShell;
