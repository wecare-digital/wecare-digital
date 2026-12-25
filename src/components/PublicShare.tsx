import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useActionCopy } from '../hooks/useActionCopy';
import { usePublicMotionReveal } from '../hooks/usePublicMotionReveal';
import { CUSTOMER_MENU_HREFS } from '../lib/customerMenuActions';
import { requestHref } from '../lib/orderActionRoute';
import { whatsappShareHref } from '../config/share';
import { whatsappServiceLink, whatsappKeywordLink } from '../config/whatsappServiceEntries';
import { PUBLIC_CONTROL_SELECTION_EVENT, publicControlShareUrl } from '../lib/publicControlRoutes';
import { CopyAnnouncer } from './ui/ContextualFeedback';
import { FieldGlyph } from './ui/FieldFeedback';
import Button from './ui/Button';

import { glyphs } from '../lib/iconGlyphs';
/**
 * The compact page-tail action dock.
 *
 * _app renders this once for every public HTML surface, including Home.
 * Preserve the owner-approved Stay connected layout and Contribute dropdown.
 * Contribute enters the existing server-priced website checkout. Only the
 * explicit checkout review/payment controls can modify a cart or initiate payment.
 * Subscribe uses the existing WhatsApp chat entry, never a retired web form or draft Flow.
 * Review and sharing retain their existing behavior.
 */
export interface PublicShareProps {
  /** Override the shared URL. Defaults to the clean current URL after hydration. */
  url?: string;
  /** Override the shared title. Defaults to document.title after hydration. */
  title?: string;
  /** Share dropdown title / tooltip. Defaults to Share. */
  label?: string;
  /** Home coordinates the dock with the full scroll pass. */
  managedMotion?: boolean;
}

type OpenMenu = 'contribute' | 'share' | null;
type DockAction = 'contribute' | 'subscribe' | 'review' | 'share';

const cleanUrl = ( href: string ): string => {
  try {
    const u = new URL( href );
    return `${u.origin}${u.pathname}`;
  } catch {
    return href;
  }
};

const PublicShare: React.FC<PublicShareProps> = ( {
  url,
  title,
  label = 'Share',
  managedMotion = false,
} ) => {
  const copyAction = useActionCopy();
  const [ resolvedUrl, setResolvedUrl ] = useState( url || '' );
  const [ resolvedTitle, setResolvedTitle ] = useState( title || '' );
  const [ openMenu, setOpenMenu ] = useState<OpenMenu>( null );
  const [ hoveredAction, setHoveredAction ] = useState<DockAction | null>( null );
  const [ focusedAction, setFocusedAction ] = useState<DockAction | null>( null );
  const [ pressedAction, setPressedAction ] = useState<DockAction | null>( null );
  const pressPointerRef = useRef<number | null>( null );
  const tipAction = openMenu ? null : hoveredAction || focusedAction;
  const tipLabel = tipAction === 'contribute' ? 'Contribute' : tipAction === 'subscribe' ? 'Subscribe' : tipAction === 'review' ? 'Review' : tipAction === 'share' ? label : '';
  const [ canNativeShare, setCanNativeShare ] = useState( false );
  const [ canCopy, setCanCopy ] = useState( false );

  const rootRef = useRef<HTMLElement | null>( null );
  usePublicMotionReveal( rootRef, true, !managedMotion );
  const contributeTriggerRef = useRef<HTMLButtonElement | null>( null );
  const shareTriggerRef = useRef<HTMLButtonElement | null>( null );

  // Native :active is inconsistent on touch browsers during a held gesture.
  // Track the primary touch/pen pointer without capturing it or preventing
  // native scrolling, link activation, or menu behavior.
  const endDockPress = useCallback( ( pointerId?: number ) => {
    if ( pointerId !== undefined && pressPointerRef.current !== pointerId ) return;
    pressPointerRef.current = null;
    setPressedAction( null );
  }, [] );
  const startDockPress = useCallback( ( event: React.PointerEvent<HTMLDivElement> ) => {
    if ( !event.isPrimary || event.button !== 0 || ( event.pointerType !== 'touch' && event.pointerType !== 'pen' ) ) return;
    const action = ( event.target as Element ).closest<HTMLElement>( '[data-public-dock-action]' )?.dataset.publicDockAction;
    if ( action !== 'contribute' && action !== 'subscribe' && action !== 'review' && action !== 'share' ) return;
    pressPointerRef.current = event.pointerId;
    setPressedAction( action );
  }, [] );
  useEffect( () => {
    const end = ( event: PointerEvent ) => endDockPress( event.pointerId );
    const clear = () => endDockPress();
    document.addEventListener( 'pointerup', end, true );
    document.addEventListener( 'pointercancel', end, true );
    window.addEventListener( 'blur', clear );
    document.addEventListener( 'visibilitychange', clear );
    return () => {
      document.removeEventListener( 'pointerup', end, true );
      document.removeEventListener( 'pointercancel', end, true );
      window.removeEventListener( 'blur', clear );
      document.removeEventListener( 'visibilitychange', clear );
    };
  }, [ endDockPress ] );

  useEffect( () => {
    if ( typeof window === 'undefined' ) return;
    const sync = () => {
      const canonical = document.querySelector<HTMLLinkElement>( 'link[rel="canonical"]' )?.href || '';
      const ogTitle = document.querySelector<HTMLMetaElement>( 'meta[property="og:title"]' )?.content || '';
      const nextUrl = url || publicControlShareUrl(cleanUrl(canonical || window.location.href), window.location.href);
      const nextTitle = title || ogTitle || document.title || window.location.hostname;
      setResolvedUrl( nextUrl );
      setResolvedTitle( nextTitle );

      const payload = { title: nextTitle, text: nextTitle, url: nextUrl };
      const native =
        typeof navigator !== 'undefined'
        && typeof navigator.share === 'function'
        && ( typeof navigator.canShare !== 'function' || navigator.canShare( payload ) );

      setCanNativeShare( native );
      setCanCopy(
        typeof navigator !== 'undefined'
        && !!navigator.clipboard
        && window.isSecureContext
      );
    };
    sync();
    window.addEventListener(PUBLIC_CONTROL_SELECTION_EVENT, sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener(PUBLIC_CONTROL_SELECTION_EVENT, sync);
      window.removeEventListener('popstate', sync);
    };
  }, [ url, title ] );

  useEffect( () => {
    if ( !openMenu || typeof document === 'undefined' ) return undefined;

    const onOutsideClick = ( event: MouseEvent ) => {
      const target = event.target;
      if ( !( target instanceof Node ) ) return;
      const panel = rootRef.current?.querySelector<HTMLElement>(
        openMenu === 'contribute' ? '#ps-contribute-menu' : '#ps-share-menu'
      );
      // Exclude only the active panel and the two menu triggers, not the
      // entire dock. Trigger clicks retain their own toggle/switch behaviour.
      if ( panel?.contains( target ) || contributeTriggerRef.current?.contains( target ) || shareTriggerRef.current?.contains( target ) ) return;
      setOpenMenu( null );
    };

    const onKeyDown = ( event: KeyboardEvent ) => {
      if ( event.key !== 'Escape' || event.isComposing ) return;
      const closing = openMenu;
      setOpenMenu( null );
      if ( closing === 'contribute' ) contributeTriggerRef.current?.focus();
      if ( closing === 'share' ) shareTriggerRef.current?.focus();
    };

    // Click (including a tap) is handled after the pointer gesture completes.
    // Avoid shifting the in-flow phone menu before the outside target activates.
    document.addEventListener( 'click', onOutsideClick, true );
    document.addEventListener( 'keydown', onKeyDown );
    return () => {
      document.removeEventListener( 'click', onOutsideClick, true );
      document.removeEventListener( 'keydown', onKeyDown );
    };
  }, [ openMenu ] );

  const toggleMenu = useCallback( ( menu: Exclude<OpenMenu, null> ) => {
    setOpenMenu( current => current === menu ? null : menu );
  }, [] );

  const onNativeShare = useCallback( () => {
    if ( typeof navigator === 'undefined' || typeof navigator.share !== 'function' ) return;
    setOpenMenu( null );
    navigator.share( {
      title: resolvedTitle,
      text: resolvedTitle,
      url: resolvedUrl,
    } ).catch( () => {
      /* Cancellation is a normal outcome of the system share sheet. */
    } );
  }, [ resolvedTitle, resolvedUrl ] );

  const onCopy = useCallback( () => {
    if ( !resolvedUrl ) return;
    // Exactly one result, after the clipboard write settles. No local Copied
    // state or second toast and never a false success on permission refusal.
    void copyAction( resolvedUrl );
  }, [ resolvedUrl, copyAction ] );

  const shareMenuClass = 'ps-menu ps-share-menu has-contribute';

  return (
    <section
      className="public-share has-contribute"
      aria-label="Contribute, subscribe, review and share"
      ref={ rootRef }
      data-dock-menu-open={ openMenu ? 'true' : 'false' }
    >
      {/* "Stay connected" eyebrow kept on top of the dock (owner request). Carried over from the
          retired PublicFooterBand so the app-owned dock keeps the same visible label on every public route. */}
      <span className="ps-kicker">Stay connected</span>
      <div className="ps-row"
        onPointerDown={ startDockPress }
        onLostPointerCapture={ event => endDockPress( event.pointerId ) }
        onPointerOver={ event => { if ( event.pointerType !== 'mouse' && event.pointerType !== 'pen' ) return; const action = ( event.target as HTMLElement ).closest<HTMLElement>( '[data-public-dock-action]' )?.dataset.publicDockAction; if ( action === 'contribute' || action === 'subscribe' || action === 'review' || action === 'share' ) setHoveredAction( action ); } }
        onPointerLeave={ () => setHoveredAction( null ) }
        onFocus={ event => { const action = ( event.target as HTMLElement ).closest<HTMLElement>( '[data-public-dock-action]' )?.dataset.publicDockAction; if ( action === 'contribute' || action === 'subscribe' || action === 'review' || action === 'share' ) setFocusedAction( action ); } }
        onBlur={ () => setFocusedAction( null ) }>
        <section className="contribute" aria-labelledby="ps-contribute-heading">
            <h2 className="ps-sr-only" id="ps-contribute-heading">Contribute</h2>
            <Button data-wcs="components-publicshare" variant="bare"
              ref={ contributeTriggerRef }
              className="ps-action ps-contribute" data-public-dock-action="contribute" data-public-ui="" data-dock-pressed={ pressedAction === 'contribute' ? 'true' : undefined }
              aria-label="Contribute"
              aria-expanded={ openMenu === 'contribute' }
              aria-controls="ps-contribute-menu"
              onClick={ () => toggleMenu( 'contribute' ) }
            >
              <svg className="ps-vector" viewBox="0 0 24 24" width="25" height="25" aria-hidden="true" focusable="false"><path d="M6 4h12M6 8h12M7 4c7 0 7 8 0 8H6l10 8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </Button>
        </section>

        <a
          className="ps-action ps-subscribe" data-public-dock-action="subscribe" data-public-ui="" data-dock-pressed={ pressedAction === 'subscribe' ? 'true' : undefined }
          href={ whatsappServiceLink( 'subscribe' ) || whatsappKeywordLink( 'Subscribe' ) }
          aria-label="Subscribe"
        >
          <svg className="ps-vector" viewBox="0 0 24 24" width="25" height="25" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 0 0-12 0c0 7-2 7-2 9h16c0-2-2-2-2-9M10 20h4M3 9a9 9 0 0 1 2-5m16 5a9 9 0 0 0-2-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </a>

        <a
          className="ps-action ps-review" data-public-dock-action="review" data-public-ui="" data-dock-pressed={ pressedAction === 'review' ? 'true' : undefined }
          href={ requestHref( { action: 'leave-review' } ) }
          aria-label="Review"
        >
          {/* Google Material Symbols Outlined: star, FILL 0, wght 400, GRAD 0, opsz 24 (Apache-2.0). */}
          <svg className="ps-vector" viewBox="0 -960 960 960" width="25" height="25" aria-hidden="true" focusable="false"><path fill="currentColor" d="m354-287 126-76 126 77-33-144 111-96-146-13-58-136-58 135-146 13 111 97-33 143ZM233-120l65-281L80-590l288-25 112-265 112 265 288 25-218 189 65 281-247-149-247 149Zm247-350Z" /></svg>
        </a>

        <Button data-wcs="components-publicshare" variant="bare"
          ref={ shareTriggerRef }
          className="ps-action ps-share-trigger" data-public-dock-action="share" data-public-ui="" data-dock-pressed={ pressedAction === 'share' ? 'true' : undefined }
          aria-label={ label === 'Share' ? 'Share this page' : label }
          aria-expanded={ openMenu === 'share' }
          aria-controls="ps-share-menu"
          onClick={ () => toggleMenu( 'share' ) }
        >
          <svg className="ps-vector" viewBox="0 0 24 24" width="25" height="25" aria-hidden="true" focusable="false"><path d="M8 12l8-5m-8 5 8 5M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm14-7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm0 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Button>
      </div>
      <div className="ps-tip-slot" aria-hidden="true" hidden={ Boolean( openMenu ) } data-tip-action={ tipAction || undefined }>
        <span className="ps-tip" data-visible={ tipAction ? 'true' : 'false' }>{ tipLabel || '\u00a0' }</span>
      </div>

      <div
          className={ openMenu === 'contribute' ? 'ps-menu ps-contribute-menu is-open' : 'ps-menu ps-contribute-menu' }
          id="ps-contribute-menu"
          hidden={ openMenu !== 'contribute' }
        >
          <div className="ps-menu-head">
            <div className="ps-menu-title contribute-label">
              Contribute
            </div>
            <p className="ps-menu-sub">Give back</p>
          </div>

          <div className="ps-menu-list">
            <a
              href={ CUSTOMER_MENU_HREFS.contribute }
              className="ps-menu-item"
            >
              <span className="ps-menu-icon" aria-hidden="true">
                <svg className="ps-vector" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M2 3h3l2.7 12H19l2-7h-8M8 11l3-3-3-3m3 3H6m3 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm9 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className="ps-menu-copy">
                <span className="ps-menu-name">Checkout</span>
                <span className="ps-menu-note">A gesture of appreciation</span>
              </span>
              <svg className="ps-vector ps-chevron" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </a>
          </div>
      </div>

      <div
        className={ openMenu === 'share' ? `${shareMenuClass} is-open` : shareMenuClass }
        id="ps-share-menu"
        hidden={ openMenu !== 'share' }
      >
        <div className="ps-menu-head">
          <div className="ps-menu-title">{ label }</div>
          <p className="ps-menu-sub">Send or copy this page.</p>
        </div>

        <div className="ps-menu-list">
          <a
            className="ps-menu-item"
            href={ whatsappShareHref( resolvedTitle, resolvedUrl ) }
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="ps-menu-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false">{glyphs.whatsapp}</svg>
            </span>
            <span className="ps-menu-copy">
              <span className="ps-menu-name">WhatsApp</span>
              <span className="ps-menu-note">Share on WhatsApp</span>
            </span>
            <svg className="ps-vector ps-chevron" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </a>

          { canNativeShare && (
            <Button data-wcs="components-publicshare" variant="bare"
              className="ps-menu-item"
              onClick={ onNativeShare }
            >
              <span className="ps-menu-icon" aria-hidden="true">
                <svg className="ps-vector" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 15V3m-4 4 4-4 4 4M6 11H4v10h16V11h-2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className="ps-menu-copy">
                <span className="ps-menu-name">More apps</span>
                <span className="ps-menu-note">Choose another app</span>
              </span>
              <svg className="ps-vector ps-chevron" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </Button>
          ) }

          { canCopy && (
            <Button data-wcs="components-publicshare" variant="bare"
              className="ps-menu-item"
              onClick={ onCopy }
            >
              <span className="ps-menu-icon" aria-hidden="true">
                <svg className="ps-vector" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M10 13a4 4 0 0 0 6 .5l4-4a4 4 0 0 0-6-5.7l-2 2m2 5.2a4 4 0 0 0-6-.5l-4 4a4 4 0 0 0 6 5.7l2-2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className="ps-menu-copy">
                <span className="ps-menu-name">Copy link</span>
                <span className="ps-menu-note">Copy page link</span>
              </span>
              { copyAction.isCopied( resolvedUrl ) || copyAction.isFailed( resolvedUrl )
                ? <span className="ps-chevron" aria-hidden="true"><FieldGlyph state={ copyAction.isCopied( resolvedUrl ) ? 'valid' : 'invalid' } size={ 20 } /></span>
                : <svg className="ps-vector ps-chevron" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg> }
              <CopyAnnouncer copied={ copyAction.isCopied( resolvedUrl ) } failed={ copyAction.isFailed( resolvedUrl ) } />
            </Button>
          ) }
        </div>
      </div>

      <style jsx>{`
        .public-share{
          position:relative;width:100%;margin-top:32px;padding:12px 0 0;
          box-sizing:border-box;
          font-family:var(--font-sans);
        }
        .public-share.has-contribute{margin-top:32px}
        .public-share[data-dock-menu-open='true']{padding-block-end:28px}
        /* "Stay connected" eyebrow, on top of the dock. Same green lime pill the retired
           PublicFooterBand used. 17px/700 so the label matches the prominence of the eyebrows on
           Home / Grahak OS / the closing band, rather than reading smaller than them. */
        .ps-kicker{
          /* flex (not inline-flex) + width:max-content keeps the pill shrink-wrapped to its
             text while forcing it onto its own line, so the margin below reliably opens a gap
             between the eyebrow and the Contribute/Subscribe/Review/Share icon row. */
          display:flex;width:max-content;max-width:100%;align-items:center;
          min-height:32px;padding:0 14px;margin:0 0 18px;
          border-radius:999px;background:var(--public-brand-lime);color:var(--public-brand-green);
          font-size:17px;font-weight:700;line-height:1;
        }
        /* Four 48px buttons retain their touch targets and wrap rather than overflow
           on narrow or highly zoomed viewports. */
        .ps-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;width:max-content;max-width:100%}
        .contribute{margin:0;padding:0;border:0;position:static}
        .ps-action{
          position:relative;width:48px;height:48px;box-sizing:border-box;border-radius:50%;
          color:var(--public-brand-green);
          display:inline-flex;align-items:center;justify-content:center;padding:0;flex:0 0 auto;
          cursor:pointer;text-decoration:none;
          transition:background-color .18s,border-color .18s,transform .18s,translate .18s,scale .18s,box-shadow .18s;
        } :global([data-wcs="components-publicshare"].ps-action){
          position:relative;width:48px;height:48px;box-sizing:border-box;border-radius:50%;
          color:var(--public-brand-green);
          display:inline-flex;align-items:center;justify-content:center;padding:0;flex:0 0 auto;
          cursor:pointer;text-decoration:none;
          transition:background-color .18s,border-color .18s,transform .18s,translate .18s,scale .18s,box-shadow .18s;
        }
        /* The shared dock action role owns surface, border and focus in every state. */
        /* One finite, viewport-managed entrance; never hide first paint. */
        @media(prefers-reduced-motion:no-preference) and (forced-colors:none){
          .public-share .ps-kicker[data-home-motion-in],.public-share[data-public-motion-in] .ps-kicker{animation:ps-eyebrow-enter .48s cubic-bezier(.16,1,.3,1) backwards;transform-origin:left center}
          .public-share .ps-action[data-home-motion-in],.public-share[data-public-motion-in] .ps-action{animation:ps-icon-enter .45s cubic-bezier(.16,1,.3,1) .12s backwards} .public-share :global([data-wcs="components-publicshare"].ps-action[data-home-motion-in]), .public-share[data-public-motion-in] :global([data-wcs="components-publicshare"].ps-action){animation:ps-icon-enter .45s cubic-bezier(.16,1,.3,1) .12s backwards}
          .public-share .ps-subscribe[data-home-motion-in],.public-share[data-public-motion-in] .ps-subscribe{animation-delay:.24s}
          .public-share .ps-review[data-home-motion-in],.public-share[data-public-motion-in] .ps-review{animation-delay:.36s}
          .public-share .ps-share-trigger[data-home-motion-in],.public-share[data-public-motion-in] .ps-share-trigger{animation-delay:.48s} .public-share :global([data-wcs="components-publicshare"].ps-share-trigger[data-home-motion-in]), .public-share[data-public-motion-in] :global([data-wcs="components-publicshare"].ps-share-trigger){animation-delay:.48s}
          @keyframes ps-eyebrow-enter{from{opacity:.75;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}
          @keyframes ps-icon-enter{from{opacity:.75;transform:translateY(8px) scale(.94)}to{opacity:1;transform:none}}
        }
        .ps-menu-item:focus-visible{
          outline:3px solid var(--public-control-focus);outline-offset:3px;
        } :global([data-wcs="components-publicshare"].ps-menu-item:focus-visible){
          outline:3px solid var(--public-control-focus);outline-offset:3px;
        }
        /* Decorative vectors never expose ligature words when webfonts are blocked
           or delayed. Keep the icon's box stable, including on the smallest layout. */
        .ps-vector{display:block;flex:0 0 auto;max-width:100%;pointer-events:none}
        /* Bottom labels consume the existing dock tail, never the heading-to-icon gap. */
        .ps-tip-slot{display:flex;align-items:flex-start;inline-size:min(228px,100%);min-block-size:32px;min-inline-size:0;max-inline-size:100%;padding-block-start:5px;box-sizing:border-box}
        .ps-tip-slot[hidden]{display:none}
        .ps-tip-slot[data-tip-action='subscribe'],.ps-tip-slot[data-tip-action='review']{justify-content:center}
        .ps-tip-slot[data-tip-action='subscribe'] .ps-tip{margin-inline-end:60px}
        .ps-tip-slot[data-tip-action='review'] .ps-tip{margin-inline-start:60px}
        .ps-tip-slot[data-tip-action='share']{justify-content:flex-end}
        .ps-tip{
          display:block;max-inline-size:100%;min-inline-size:0;box-sizing:border-box;
          padding:5px 9px;border:0;border-radius:8px;background:var(--public-form-active-surface);color:var(--public-forest-ink);
          overflow-wrap:anywhere;font-size:max(12px,var(--public-phone-text-floor));font-weight:650;line-height:1.2;
          visibility:hidden;pointer-events:none;
        }
        .ps-tip[data-visible='true']{visibility:visible}
        @media(prefers-reduced-motion:no-preference){.ps-tip[data-visible='true']{animation:ps-tip-in .18s ease-out both}@keyframes ps-tip-in{from{opacity:0;translate:0 -3px}to{opacity:1;translate:0 0}}}

        /* ANCHORED TO THE BOTTOM OF THE BUTTON ROW, not a fixed offset. top was 82px (78px on
           phones), set before #761 put the "Stay connected" eyebrow above the row and pushed the
           row down 50px, so every menu opened over the lower ~30px of the button that opened it -
           measured on the live site at 320-430px. 100% of this padding box is the bottom of the
           row plus the block's bottom padding (28px, 24px on phones), so 100% - 18px is 10px
           below the row, and it follows the row when the buttons wrap at 200% zoom. */
        .ps-menu{
          position:absolute;top:calc(100% - 18px);inset-inline-start:0;z-index:30;
          width:min(340px,100%);padding:8px;
          background:#fff;border:1px solid var(--public-hairline);border-radius:18px;
          box-shadow:0 18px 46px rgba(0,0,0,.13);box-sizing:border-box;
        }
        .ps-menu[hidden]{display:none}
        .ps-menu::before{
          content:'';position:absolute;top:-6px;width:12px;height:12px;
          background:#fff;border-inline-start:1px solid var(--public-hairline);border-top:1px solid var(--public-hairline);
          transform:rotate(45deg);
        }
        .ps-contribute-menu::before{inset-inline-start:18px}
        .ps-share-menu::before{inset-inline-start:78px}
        .ps-share-menu.has-contribute::before{inset-inline-start:198px}
        .ps-menu-head{padding:9px 11px 10px;border-bottom:1px solid #f0f1ed}
        .ps-menu-title{margin:0;color:var(--public-heading);font-size:var(--public-data-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading)}
        .ps-menu-sub{margin:4px 0 0;color:var(--public-muted);font-size:var(--public-supporting-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading)}
        .ps-menu-list{padding-top:6px}
        .ps-menu-item{
          width:100%;min-height:56px;display:grid;
          grid-template-columns:38px minmax(0,1fr) 20px;gap:10px;align-items:center;
          padding:7px 10px;border:0;border-radius:12px;background:#fff;color:var(--public-brand-green);
          text-decoration:none;cursor:pointer;text-align:start;box-sizing:border-box;
          font:inherit;
        } :global([data-wcs="components-publicshare"].ps-menu-item){
          width:100%;min-height:56px;display:grid;
          grid-template-columns:38px minmax(0,1fr) 20px;gap:10px;align-items:center;
          padding:7px 10px;border:0;border-radius:12px;background:#fff;color:var(--public-brand-green);
          text-decoration:none;cursor:pointer;text-align:start;box-sizing:border-box;
          font:inherit;
        }
        .ps-menu-item:hover{background:var(--public-hover-surface);border-radius:var(--public-hover-radius)} :global([data-wcs="components-publicshare"].ps-menu-item:hover){background:var(--public-hover-surface);border-radius:var(--public-hover-radius)}
        .ps-menu-item:disabled{opacity:.55;cursor:default} :global([data-wcs="components-publicshare"].ps-menu-item:disabled){opacity:.55;cursor:default}
        /* The Contribute Checkout action retains the approved dock layout.
           Authentication and any future payment request belong to Orders. */
        .ps-menu-icon{
          width:38px;height:38px;border-radius:50%;
          display:inline-flex;align-items:center;justify-content:center;
          background:#eef7d6;color:var(--public-brand-green);
        }
        .ps-menu-icon svg{width:18px;height:18px;display:block}
        .ps-menu-copy{min-width:0;overflow-wrap:anywhere}
        .ps-menu-name{display:block;color:var(--public-brand-green);font-size:17px;font-weight:700;line-height:1.25}
        .ps-menu-note{display:block;margin-top:3px;color:var(--public-muted);font-size:max(15px,var(--public-phone-text-floor));font-weight:500;line-height:1.35}
        .ps-chevron{display:inline-block;font-size:20px;color:var(--public-muted);transform:scaleX(1);transform-origin:center}

        .ps-sr-only{
          position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;
          clip:rect(0,0,0,0);white-space:nowrap;border:0;
        }

        @media(max-width:767px),(horizontal-viewport-segments:2){
          .public-share{padding:10px 0 0}
          .public-share[data-dock-menu-open='true']{padding-block-end:24px}
          /* In-flow on phones: long copy cannot overlap the footer. */
          .ps-menu{position:relative;top:auto;inset-inline-start:auto;width:min(330px,100%);margin-top:10px}
          .ps-menu::before{display:none}
        }
        /* F2: at 359px and narrower the fixed chat pill sits over the share icon. 24px of room under
           the row lifts it clear (about 14px) without moving the pill. */
        @media(max-width:359px){
          .public-share{padding-block-end:24px}
        }
        @media(max-width:390px){
          .ps-row{gap:8px}
          .ps-tip-slot{inline-size:min(216px,100%)}
          .ps-tip-slot[data-tip-action='subscribe'] .ps-tip{margin-inline-end:56px}
          .ps-tip-slot[data-tip-action='review'] .ps-tip{margin-inline-start:56px}
          .ps-menu{width:100%}
        }
        @media(max-width:279px){
          .ps-tip-slot[data-tip-action='subscribe'] .ps-tip,.ps-tip-slot[data-tip-action='review'] .ps-tip{margin-inline:0}
          .ps-menu-item{grid-template-columns:28px minmax(0,1fr);gap:6px;padding:7px 4px} :global([data-wcs="components-publicshare"].ps-menu-item){grid-template-columns:28px minmax(0,1fr);gap:6px;padding:7px 4px}
          .ps-menu-icon{width:28px;height:28px}
          .ps-chevron{display:none}
          .ps-menu-head{padding-inline:4px}
          .ps-kicker{min-width:0;box-sizing:border-box;padding-inline:8px;overflow-wrap:anywhere}
        }
        /* Extremely narrow layouts wrap the action row; hide fixed menu arrows
           rather than pointing past the edge. The menu opens below the wrapping row. */
        @media(max-width:191.98px){
          .ps-menu::before{display:none}
        }
        @media(forced-colors:active){.ps-menu-item:focus-visible{outline-color:Highlight} :global([data-wcs="components-publicshare"].ps-menu-item:focus-visible){outline-color:Highlight}.ps-tip{background:Canvas;color:CanvasText;border:1px solid CanvasText}}
        @media(prefers-reduced-motion:reduce){
          .ps-action,.ps-tip{transition:none} :global([data-wcs="components-publicshare"].ps-action){transition:none}
        }
      `}</style>
      <style jsx global>{`
        /* Keep icon motion independent of the 48px button and its entrance transform.
           The hover media guard prevents sticky hover on touch / foldable screens. */
        @media(prefers-reduced-motion:no-preference) and (forced-colors:none){
          .public-share .ps-row [data-public-dock-action] > .ps-vector{transition:transform .25s ease;transform-origin:center}
          .public-share .ps-row [data-public-dock-action]:focus-visible{translate:0 -3px}
          .public-share .ps-row [data-public-dock-action]:active,.public-share .ps-row [data-public-dock-action][data-dock-pressed="true"]{scale:.94;translate:none}
        }
        @media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference) and (forced-colors:none){
          .public-share .ps-row [data-public-dock-action]:hover:not(:active):not([data-dock-pressed="true"]){translate:0 -3px}
          .public-share .ps-row [data-public-dock-action]:hover:not(:active):not([data-dock-pressed="true"]) > .ps-vector{transform:scale(1.12)}
          .public-share .ps-row [data-public-dock-action="subscribe"]:hover:not(:active):not([data-dock-pressed="true"]) > .ps-vector{animation:ps-bell-swing .5s ease;transform:none}
          .public-share .ps-row [data-public-dock-action="review"]:hover:not(:active):not([data-dock-pressed="true"]) > .ps-vector{transform:rotate(12deg) scale(1.14)}
          @keyframes ps-bell-swing{0%,100%{transform:rotate(0)}25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}
        }
        @media(prefers-reduced-motion:reduce){
          .public-share .ps-row [data-public-dock-action] > .ps-vector{animation:none;transition:none;transform:none}
          .public-share .ps-row [data-public-dock-action]{transform:none;translate:none;scale:none}
        }
        /* Direction is a document-level state owned by SupportWidget. Keep this selector global:
           scoped styled-jsx :global([dir]) did not match the shipped ancestor rule, so Chromium
           computed transform:none even though the source declaration existed. */
        html[dir='rtl'] .public-share .ps-chevron{transform:scaleX(-1)}
      `}</style>
    </section>
  );
};

export default PublicShare;
