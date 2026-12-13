import { useEffect } from 'react';
import '../../lib/amplifyConfig';
import { fetchAuthSession } from 'aws-amplify/auth';

/** Keep active staff tabs usable without moving credentials into localStorage.
 * Amplify refreshes expired tokens using the existing revocable refresh token.
 * Refresh slightly before expiration, only while visible and authenticated.
 * No signOut on transient failures, no signIn, no synthetic auth or MFA bypass. */
export default function StaffSessionRenewal() {
  useEffect(() => {
    let active = true;
    let checking = false;
    const renew = async () => {
      if (!active || checking || document.visibilityState !== 'visible') return;
      checking = true;
      try {
        const session = await fetchAuthSession();
        if (!active) return;
        const expiry = session.tokens?.accessToken?.payload.exp;
        if (typeof expiry === 'number' && expiry * 1000 - Date.now() < 5 * 60 * 1000) {
          await fetchAuthSession({forceRefresh:true});
        }
      } catch { /* the SDK and server decide when reauthentication is required */ }
      finally { checking = false; }
    };
    void renew();
    const timer = window.setInterval(() => void renew(), 2 * 60 * 1000);
    const resume = () => void renew();
    window.addEventListener('focus',resume);
    window.addEventListener('online',resume);
    document.addEventListener('visibilitychange',resume);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus',resume);
      window.removeEventListener('online',resume);
      document.removeEventListener('visibilitychange',resume);
    };
  },[]);
  return null;
}
