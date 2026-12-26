/**
 * Cookie consent banner for the public site.
 *
 * Not a modal: it never traps focus or blocks the page. Accept and Reject use the same button
 * variant and size, so neither choice is visually favoured. The choice is stored by lib/consent.ts
 * and the banner can be reopened by dispatching CONSENT_OPEN_EVENT (see openConsentSettings).
 * On mount it restores a stored grant (loading the pixels) and shows itself
 * only when no valid choice exists. Render it only on tracked public routes.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Button from './ui/Button';
import {
  CONSENT_OPEN_EVENT,
  isUntrackedRoute,
  loadAdPixels,
  readConsent,
  setConsent,
  type ConsentStatus,
} from '../lib/consent';

const ConsentBanner: React.FC = () => {
  const router = useRouter();
  const [ open, setOpen ] = useState( false );
  const headingRef = useRef<HTMLHeadingElement>( null );
  const returnFocusTo = useRef<HTMLElement | null>( null );
  const untracked = isUntrackedRoute( router.pathname );

  useEffect( () => {
    if ( untracked ) return;
    // Read storage after hydration (it is not available during the static export), outside the effect body.
    const timer = window.setTimeout( () => {
      const stored = readConsent();
      if ( stored?.status === 'granted' ) loadAdPixels();
      if ( !stored ) setOpen( true );
    }, 0 );
    return () => window.clearTimeout( timer );
  }, [ untracked ] );

  useEffect( () => {
    if ( untracked ) return;
    const reopen = () => {
      returnFocusTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen( true );
    };
    window.addEventListener( CONSENT_OPEN_EVENT, reopen );
    return () => window.removeEventListener( CONSENT_OPEN_EVENT, reopen );
  }, [ untracked ] );

  // When reopened on request, move focus to the banner so keyboard and screen-reader users land on it.
  useEffect( () => {
    if ( open && returnFocusTo.current ) headingRef.current?.focus();
  }, [ open ] );

  const choose = useCallback( ( status: ConsentStatus ) => {
    setConsent( status );
    setOpen( false );
    const target = returnFocusTo.current;
    returnFocusTo.current = null;
    if ( target && document.contains( target ) ) target.focus();
  }, [] );

  if ( untracked || !open ) return null;

  const isNanoClimate = router.pathname === '/atmos/nano-climate';

  return (
    <section className={ isNanoClimate ? 'cb cb-nano-climate' : 'cb' } role="region" aria-labelledby="cb-title" aria-describedby="cb-desc" data-consent-banner>
      <h2 id="cb-title" className="cb-title" tabIndex={ -1 } ref={ headingRef }>Cookies</h2>
      <p id="cb-desc" className="cb-text">
        Cookies show how you reach us. Nothing loads unless you accept.{ ' ' }
        <Link href="/privacy/">Privacy policy</Link>
      </p>
      <div className="cb-actions">
        <Button variant="primary" glyph={ false } onClick={ () => choose( 'denied' ) }>Reject</Button>
        <Button variant="primary" glyph={ false } onClick={ () => choose( 'granted' ) }>Accept</Button>
      </div>
      <style jsx>{`
        .cb{position:fixed;left:16px;bottom:80px;z-index:2147483000;max-width:380px;box-sizing:border-box;
          padding:16px;background:var(--public-bg);color:var(--public-body);
          border:var(--public-home-surface-border);border-radius:var(--public-home-surface-radius);box-shadow:var(--public-lift-shadow);
          margin-bottom:env(safe-area-inset-bottom);
          animation:cb-in var(--motion-duration-slow) var(--ease-out) both}
        @media(min-width:981px){.cb-nano-climate{left:auto;right:16px;bottom:80px}}
        .cb-title{margin:0 0 6px;font-size:var(--public-body-size);line-height:var(--public-card-leading);font-weight:var(--public-card-weight);color:var(--public-heading)}
        .cb-title:focus-visible{outline:var(--public-focus-outline);outline-offset:var(--public-focus-gap)}
        .cb-text{margin:0 0 12px;font-size:var(--public-supporting-size);line-height:var(--public-body-leading);color:var(--public-body)}
        @media(max-width:767px){.cb-text{font-size:18px}}
        .cb-text :global(a){color:var(--public-brand-green);text-decoration:underline;padding-block:12px;margin-block:-12px}
        .cb-text :global(a:focus-visible){outline:var(--public-focus-outline);outline-offset:var(--public-focus-gap)}
        .cb-actions{display:flex;gap:8px}
        .cb-actions :global(button){flex:1 1 0}
        @keyframes cb-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        @media(prefers-reduced-motion:reduce){.cb{animation:none}}
        @media(max-width:560px){.cb{left:8px;right:8px;bottom:60px;max-width:none}}
      `}</style>
    </section>
  );
};

export default ConsentBanner;
