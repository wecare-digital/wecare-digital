import React, { useEffect } from 'react';
import { useRouter } from 'next/compat/router';
import { observeHeroReturn } from '../../hooks/observeHeroReturn';
import { observePublicSectionMotion } from '../../hooks/observePublicSectionMotion';
import useMainContentShortcut from '../../hooks/useMainContentShortcut';

/** Route-lifetime public-only design foundation. Also mounted by the owner-checked Vault. */
export default function PublicPageFoundation(): React.ReactElement {
  const route = useRouter()?.asPath.split( /[?#]/ )[ 0 ];
  useMainContentShortcut();
  useEffect( () => observePublicSectionMotion(), [ route ] );
  // Home already coordinates its return with the rest of its sections.
  useEffect( () => {
    if ( document.querySelector( '.home-shell' ) ) return;
    const root = document.querySelector<HTMLElement>( '.rh-shell,[data-visa-hero]' );
    if ( !root ) return;
    return observeHeroReturn( root );
  }, [ route ] );
  useEffect( () => {
    // Browser scrolling can otherwise leave keyboard focus behind the fixed
    // header or dock. Do not intervene inside a modal or move pointer focus.
    let frame = 0;
    const revealTarget = ( target: EventTarget | null, keyboardResize = false ) => {
      if ( !( target instanceof HTMLElement ) || ( !keyboardResize && !target.matches( ':focus-visible' ) ) ) return;
      cancelAnimationFrame( frame );
      frame = requestAnimationFrame( () => {
        if ( document.activeElement !== target || target.closest( 'header.hdr,.wc-langbar,.lgd-return-to-contents,dialog,[role="dialog"]' ) ) return;
        const r = target.getBoundingClientRect();
        const visual = window.visualViewport;
        const top = visual?.offsetTop || 0;
        const height = visual?.height || window.innerHeight;
        if ( r.height > height / 2 || height < 180 ) return;
        const overlaps = ( node: Element ) => {
          const b = node.getBoundingClientRect();
          return b.width > 0 && b.height > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
        };
        if ( r.top < top || r.bottom > top + height || Array.from( document.querySelectorAll( 'header.hdr,.wc-langbar .wc-pill,.lgd-return-to-contents' ) ).some( overlaps ) ) {
          target.scrollIntoView( { block: 'center', inline: 'nearest', behavior: 'instant' } );
        }
      } );
    };
    const reveal = ( event: FocusEvent ) => revealTarget( event.target );
    let lastHeight = window.visualViewport?.height || window.innerHeight;
    const keyboardResize = () => {
      const height = window.visualViewport?.height || window.innerHeight;
      const shrank = height < lastHeight - 40;
      lastHeight = height;
      const active = document.activeElement;
      // Touch keyboard opening can obscure an editable even when focus-visible is false.
      if ( shrank && active?.matches( 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),textarea,[contenteditable=true]' ) ) revealTarget( active, true );
    };
    document.addEventListener( 'focusin', reveal );
    window.visualViewport?.addEventListener( 'resize', keyboardResize );
    return () => { cancelAnimationFrame( frame ); document.removeEventListener( 'focusin', reveal ); window.visualViewport?.removeEventListener( 'resize', keyboardResize ); };
  }, [] );
  return <>
    <style jsx global>{`
          /* The rotating word and badge keep their own independent clocks. */
          @media(min-width:1025px) and (pointer:fine){
            .home-layout > .home-hero,
            .rh-layout > :first-child:not(:last-child){
              margin-block-end:calc(var(--public-hero-next-gap) - var(--public-hero-section-gap))
            }
            .nc-v15-hero-frame,.mc-hero .rh-layout{--public-hero-section-gap:var(--public-hero-next-gap)}
            .nc-v13-hero-copy .rh-layout > :first-child{margin-block-end:0}
          }
          @media(max-width:767px),(min-width:1025px) and (pointer:fine){
            /* Hilos splits the gap between its hero and the next section. */
            .rh-shell:has(+ #touchpoint) .rh-layout:has(> .rh-split:only-child){
              padding-bottom:calc(var(--public-hero-next-gap) - var(--public-hero-section-gap) / 2)
            }
          }
          @media(prefers-reduced-motion:no-preference){
            [data-home-motion-replay="alternate"]{--hero-rise:home-readable-rise-replay}
            [data-home-motion-static]{--hero-rise:none}
            .home-head-line,.rh-head-line:not(.rh-head-rotate),.rh-title,[data-visa-hero] h1{
              animation:var(--hero-rise,home-readable-rise) .48s cubic-bezier(.16,1,.3,1) backwards
            }
            .home-sub,.rh-sub,[data-visa-hero] [data-hero-description]{
              animation:var(--hero-rise,home-readable-rise) .45s cubic-bezier(.16,1,.3,1) .12s backwards
            }
            @keyframes home-readable-rise{from{opacity:.75;transform:translateY(10px)}to{opacity:1;transform:none}}
            @keyframes home-readable-rise-replay{from{opacity:.75;transform:translateY(10px)}to{opacity:1;transform:none}}
          }
          /* Section text is always present and readable. Only an eligible
             offscreen heading gets a finite, compositor-friendly entrance. */
          @media screen and (prefers-reduced-motion:no-preference) and (forced-colors:none){
            [data-public-section-reveal]:not(:focus-within){
              animation:public-section-arrive var(--motion-duration-slow) var(--ease-out) backwards;
            }
            @keyframes public-section-arrive{from{opacity:.88;translate:0 4px}to{opacity:1;translate:none}}
          }
          :where(main){min-inline-size:0;max-inline-size:100%;overflow-wrap:anywhere;scroll-margin-block-start:0}
      #public-content-start{display:block;block-size:0}
      html:has(#public-content-start){scroll-padding-block-start:128px;scroll-padding-block-end:calc(92px + var(--safe-bottom,0px))}
      @media(max-height:360px){html:has(#public-content-start){scroll-padding-block-start:80px;scroll-padding-block-end:52px}}
          :where(main img,main video){max-inline-size:100%}
          :where(main input,main select,main textarea){min-inline-size:0;max-inline-size:100%}
          @media(max-width:767px){h1,h2,h3{text-wrap:balance}}
          /* Public route-lifetime styles: no private root, UA check or layout wrapper.
             The common token values are also available to the isolated staff theme. */
          /* Phone and coarse-pointer type roles are owned by src/styles/tokens.css. */

          /* One responsive shelf foundation; cards keep their own content and palette. */
          [data-public-shelf-track]{
            display:flex;flex-wrap:nowrap;gap:16px;align-items:stretch;
            box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:4px;
            list-style:none;overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;
            scroll-padding-inline:4px;-webkit-overflow-scrolling:touch;
          }
          [data-public-shelf-track][data-progress-ready="true"]{scrollbar-width:none}
          [data-public-shelf-track][data-progress-ready="true"]::-webkit-scrollbar{display:none}
          [data-public-shelf-track]:focus-visible{outline:2px solid var(--public-control-focus);outline-offset:2px;border-radius:13px}
          [data-public-shelf-card]{
            --public-shelf-card-padding:18px;
            display:flex;flex:0 0 min(100%,224px);min-width:0;max-width:100%;min-height:274px;
            box-sizing:border-box;border-radius:var(--public-editorial-card-radius);overflow-wrap:anywhere;box-shadow:none;
          }
          /* Existing five-colour palette; consumers retain their stable per-card assignments. */
          [data-public-shelf-card][data-public-shelf-palette="editorial"]{
            background:var(--blog-card-fill,var(--public-home-surface));border:1px solid var(--blog-card-accent,var(--public-brand-lime));
          }
          [data-public-shelf-card][data-public-shelf-palette="commerce"]{
            background:var(--shop-card-fill,var(--public-home-surface));border:1px solid var(--shop-card-accent,var(--public-brand-lime));
          }
          @media(forced-colors:active){[data-public-shelf-card][data-public-shelf-palette]{border:1px solid CanvasText}}
          [data-public-shelf-progress]{--public-progress-height:6px;min-width:0;width:100%}
          @media(max-width:279px){[data-public-shelf-card]{--public-shelf-card-padding:10px}}
          @media(forced-colors:active){[data-public-shelf-track]:focus-visible{outline-color:Highlight}}

          /* A continuous unfolded screen uses its full responsive width. A real
             occluded hinge is different: keep shared chrome and ordinary page
             content in the leading physical pane, without changing desktop,
             cover-screen or print geometry. Existing Home, rotating hero and
             connected climate layouts already own their pane placement. */
          @media screen and (horizontal-viewport-segments:2){
            html:has([data-public-fold-foundation]){
              --public-fold-pane-width:env(viewport-segment-width 0 0,100vw);
              --public-fold-trailing-width:env(viewport-segment-width 1 0,100vw);
            }
            html:has([data-public-fold-foundation]):is([dir="rtl"],:has(body[dir="rtl"]),:has(#__next[dir="rtl"])){
              --public-fold-pane-width:env(viewport-segment-width 1 0,100vw);
              --public-fold-trailing-width:env(viewport-segment-width 0 0,100vw);
            }
            html:has([data-public-fold-foundation]) :is(.hdr-in,.ft-in,.public-policy-tail,.public-action-tail,.vault-public-action-tail,main.rh-shell > .rh-layout,main:not(.home-shell,.rh-shell,.vl-page)){
              width:min(100%,var(--public-fold-pane-width));
              max-width:min(var(--public-content-max),var(--public-fold-pane-width));
              margin-inline:0 auto;
              box-sizing:border-box;
              min-inline-size:0;
            }
            /* A hero embedded in an already constrained main must not apply the
               viewport segment's width or RTL offset for a second time. */
            html:has([data-public-fold-foundation]) main:not(.home-shell,.rh-shell,.vl-page) .rh-layout{
              width:100%;max-width:100%;margin-inline:0;
            }
            html:has([data-public-fold-foundation]) .rh-layout .rh-split{
              grid-template-columns:minmax(0,1fr);
            }
            html:has([data-public-fold-foundation]) .pdp-wrap.has-aside{
              display:block;
            }
            html:has([data-public-fold-foundation]) .pdp-wrap.has-aside .pdp-aside{
              position:static;
            }
            /* The support pill stays on the trailing pane, and its expanded
               language chooser cannot bridge the physical hinge. */
            html:has([data-public-fold-foundation]) .wc-langbar{
              max-inline-size:min(var(--wc-panel-width,100vw),max(0px,calc(var(--public-fold-trailing-width) - 2 * var(--wc-inset,20px))));
            }
            html:has([data-public-fold-foundation]) .wc-langbar .wc-panel{
              max-inline-size:100%;
            }
          }

          /* The normal and secure-file shells share the same responsive action rail. */
          :is(.public-action-tail,.vault-public-action-tail){
            width:100%;max-width:var(--public-content-max);margin:0 auto;
            padding:0 var(--public-responsive-gutter) var(--public-page-bottom);
            padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);
            box-sizing:border-box;font-family:var(--font-sans);color:var(--public-text);
            min-width:0;overflow-x:hidden;overflow-x:clip;
          }
        `}</style>
    <span hidden aria-hidden="true" data-public-type-scale="unified-v2" data-public-fold-foundation="v1" data-public-motion-foundation="v1" />
  </>;
}
