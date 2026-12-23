/**
 * Cookie consent banner. Small, bottom, non-blocking: it never traps focus and never dims the page.
 *
 * - Mounted once by _app.tsx in the public shell; renders nothing on staff and sign-in routes
 *   (lib/consent.ts isUntrackedRoute), because those routes load no trackers.
 * - Appears after the window `load` event, in idle time, as a fixed overlay, so it takes no
 *   space in the document flow (no layout shift) and cannot become the page's LCP element.
 * - Choices: Accept all, Reject non-essential, or Preferences (analytics and advertising switches).
 *   Essential storage (sign-in, cart, this choice) is not optional and is not listed as a switch.
 * - Re-open from anywhere with window.dispatchEvent(new Event(CONSENT_OPEN_EVENT)); the privacy
 *   page has a "Cookie settings" button for it. The footer stays minimal on owner instruction.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Button from './ui/Button';
import Switch from './ui/Switch';
import { CONSENT_OPEN_EVENT, isUntrackedRoute, readConsent, saveConsent } from '../lib/consent';
export default function CookieConsent () {
  const router = useRouter();
  const [ open, setOpen ] = useState( false );
  const [ view, setView ] = useState<'summary' | 'prefs'>( 'summary' );
  const [ analytics, setAnalytics ] = useState( false );
  const [ advertising, setAdvertising ] = useState( false );
  const panelRef = useRef<HTMLDivElement>( null );
  const opener = useRef<HTMLElement | null>( null );
  const userOpened = useRef( false );
  const untracked = isUntrackedRoute( router.pathname );
  // First visit (or a stored record from an older version): ask once the page has settled.
  useEffect( () => {
    if ( untracked ) return undefined;
    if ( readConsent() ) return undefined;
    let cancelled = false;
    const show = () => {
      const run = () => { if ( !cancelled ) setOpen( true ); };
      if ( 'requestIdleCallback' in window ) window.requestIdleCallback( run, { timeout: 2000 } ); else setTimeout( run, 200 );
    };
    if ( document.readyState === 'complete' ) show(); else window.addEventListener( 'load', show, { once: true } );
    return () => { cancelled = true; window.removeEventListener( 'load', show ); };
  }, [ untracked ] );
  // Re-open request (privacy page link): preferences view, focus moves in and returns on close.
  useEffect( () => {
    if ( untracked ) return undefined;
    const onOpen = () => {
      const stored = readConsent();
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      userOpened.current = true;
      setAnalytics( stored?.analytics ?? false );
      setAdvertising( stored?.advertising ?? false );
      setView( 'prefs' );
      setOpen( true );
    };
    window.addEventListener( CONSENT_OPEN_EVENT, onOpen );
    return () => window.removeEventListener( CONSENT_OPEN_EVENT, onOpen );
  }, [ untracked ] );
  useEffect( () => {
    if ( open && userOpened.current ) panelRef.current?.focus();
  }, [ open, view ] );
  const close = useCallback( () => {
    setOpen( false );
    setView( 'summary' );
    if ( userOpened.current ) { userOpened.current = false; opener.current?.focus?.(); }
  }, [] );
  const choose = useCallback( ( a: boolean, d: boolean ) => {
    saveConsent( { analytics: a, advertising: d } );
    setAnalytics( a );
    setAdvertising( d );
    close();
  }, [ close ] );
  if ( untracked || !open ) return null;
  return (
    <div
      ref={ panelRef }
      className="cc"
      role="dialog"
      aria-modal="false"
      aria-labelledby="cc-title"
      aria-describedby="cc-desc"
      tabIndex={ -1 }
      onKeyDown={ ( e ) => { if ( e.key === 'Escape' && ( userOpened.current || readConsent() ) ) { e.stopPropagation(); close(); } } }
    >
      <p id="cc-title" className="cc-title">Cookies and measurement</p>
      <p id="cc-desc" className="cc-text">
        We use essential storage to run the site. With your permission we also measure visits (analytics) and
        advertising performance. You can change this any time.{ ' ' }
        <Link href="/privacy/" className="cc-link">Privacy policy</Link>
      </p>
      { view === 'prefs' ? (
        <div className="cc-prefs">
          <p className="cc-note">Essential: always on (sign-in, cart, your choice here).</p>
          <Switch checked={ analytics } onChange={ setAnalytics }>Analytics</Switch>
          <Switch checked={ advertising } onChange={ setAdvertising }>Advertising</Switch>
        </div>
      ) : null }
      <div className="cc-actions">
        { view === 'prefs'
          ? <Button variant="primary" size="sm" onClick={ () => choose( analytics, advertising ) }>Save choices</Button>
          : <Button variant="primary" size="sm" onClick={ () => choose( true, true ) }>Accept all</Button> }
        { view === 'prefs'
          ? <Button variant="secondary" size="sm" onClick={ () => choose( true, true ) }>Accept all</Button>
          : <Button variant="secondary" size="sm" onClick={ () => choose( false, false ) }>Reject non-essential</Button> }
        { view === 'prefs'
          ? <Button variant="ghost" size="sm" onClick={ () => choose( false, false ) }>Reject non-essential</Button>
          : <Button variant="ghost" size="sm" onClick={ () => setView( 'prefs' ) }>Preferences</Button> }
      </div>
      <style jsx>{`
        .cc{position:fixed;z-index:1400;inset-inline:12px;bottom:max(12px,env(safe-area-inset-bottom,0px));max-inline-size:460px;box-sizing:border-box;
          padding:14px 16px;background:var(--public-bg);color:var(--public-text);border:1.5px solid var(--public-brand-lime);border-radius:16px;
          box-shadow:0 6px 22px rgba(16,32,24,.18);font-family:var(--font-sans);max-block-size:calc(100dvh - 24px);overflow:auto}
        .cc:focus-visible{outline:var(--public-focus-outline);outline-offset:var(--public-focus-gap)}
        .cc-title{margin:0 0 4px;font-weight:700;font-size:1rem;line-height:1.3}
        .cc-text,.cc-note{margin:0 0 10px;font-size:.875rem;line-height:1.5;color:var(--public-muted)}
        .cc :global(.cc-link){color:inherit;text-decoration:underline;text-underline-offset:2px}
        .cc :global(.cc-link):focus-visible{outline:var(--public-focus-outline);outline-offset:var(--public-focus-gap)}
        .cc-prefs{display:grid;gap:8px;margin-block-end:10px}
        .cc-actions{display:flex;flex-wrap:wrap;gap:8px}
        .cc-actions :global(.btn){inline-size:auto;flex:1 1 auto;justify-content:space-between}
        @media (min-width:640px){.cc{inset-inline-start:20px;inset-inline-end:auto;bottom:max(20px,env(safe-area-inset-bottom,0px))}}
        @media (prefers-reduced-motion:no-preference){.cc{animation:cc-in .18s ease-out}@keyframes cc-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}}
      `}</style>
    </div>
  );
}
