import { observeHeroReturn } from './observeHeroReturn';
import { useEffect, type RefObject } from 'react';

/** Home only: each visible entrance plays once per complete downward pass.
 * The pill and terminal remain mounted and run independently. */
export function useHomeMotionReplay ( ref: RefObject<HTMLElement | null> ): void {
  useEffect( () => {
    const root = ref.current;
    if ( !root ) return;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    const closing = root.querySelector<HTMLElement>( '.home-close' );
    const dock = document.querySelector<HTMLElement>( '.public-action-tail .public-share' );
    const footer = document.querySelector<HTMLElement>( 'footer.ft-footer' );
    const tagline = footer?.querySelector<HTMLElement>( '.ft-tagline' );
    const dash = footer?.querySelector<HTMLElement>( '.ft-dash' );
    const items = [
      ...Array.from( root.querySelectorAll<HTMLElement>( '.home-who-title,.home-principles > div,.home-everything-title,.home-flow-intro-title,.home-flow-intro-lead,.home-flow-title,.home-flow-lead,.home-flow-list > li,.home-close .cb-eyebrow,.home-close .cb-rule,.home-close .cb-points > li,.home-close .cb-cta' ) ),
      ...Array.from( dock?.querySelectorAll<HTMLElement>( '.ps-kicker,.ps-action[data-public-dock-action]' ) || [] ),
    ];
    const targets = tagline && dash ? [ ...items, tagline ] : items;
    const played = new Set<HTMLElement>();
    let observer: IntersectionObserver | undefined;
    let movingUp = false;
    let suspended = Boolean( media?.matches );
    const clearFooter = () => {
      footer?.removeAttribute( 'data-home-footer-wait' );
      for ( const node of [ tagline, dash ] ) node?.classList.remove( 'is-armed', 'is-in' );
      if ( tagline ) ( tagline.firstElementChild as HTMLElement ).style.animationDelay = '';
    };
    const armFooter = () => {
      if ( !tagline || !dash || !footer ) return;
      const rect = tagline.getBoundingClientRect();
      if ( rect.bottom > 0 && rect.top < window.innerHeight ) return;
      footer.setAttribute( 'data-home-footer-wait', '' );
      for ( const node of [ tagline, dash ] ) {
        node.classList.add( 'is-armed' );
        node.classList.remove( 'is-in' );
      }
      ( tagline.firstElementChild as HTMLElement ).style.animationDelay = '';
    };
    const playFooter = () => {
      if ( !tagline || !dash ) return;
      footer?.removeAttribute( 'data-home-footer-wait' );
      ( tagline.firstElementChild as HTMLElement ).style.animationDelay = '';
      for ( const node of [ tagline, dash ] ) node.classList.add( 'is-armed', 'is-in' );
    };
    const settle = () => {
      observer?.disconnect();
      observer = undefined;
      items.forEach( item => item.removeAttribute( 'data-home-motion-in' ) );
      clearFooter();
    };
    const observe = () => {
      observer?.disconnect();
      if ( suspended || media?.matches || typeof IntersectionObserver === 'undefined' ) return;
      const thresholds = new Map( targets.map( target => {
        const height = Math.max( 1, target.getBoundingClientRect().height );
        // Fully visible footer on ordinary screens; adaptive for extreme zoom.
        const threshold = target === tagline ? Math.min( 1, window.innerHeight / height * .8 ) : Math.min( .35, window.innerHeight / height / 2 );
        return [ target, threshold ] as const;
      } ) );
      observer = new IntersectionObserver( entries => {
        for ( const entry of entries ) {
          const target = entry.target as HTMLElement;
          if ( !entry.isIntersecting ) {
            // Cancel pending motion on fast exit, but do not rearm this pass.
            if ( target !== tagline ) target.removeAttribute( 'data-home-motion-in' );
            continue;
          }
          if ( played.has( target ) || entry.intersectionRatio < ( thresholds.get( target ) ?? 1 ) ) continue;
          played.add( target );
          if ( movingUp || target.contains( document.activeElement ) ) {
            if ( target === tagline ) clearFooter();
            continue;
          }
          if ( target === tagline ) playFooter();
          else target.setAttribute( 'data-home-motion-in', '' );
        }
      }, { threshold: Array.from( new Set( [ 0, ...thresholds.values() ] ) ).sort( ( a, b ) => a - b ) } );
      targets.forEach( target => observer?.observe( target ) );
    };
    const arm = () => {
      if ( suspended || media?.matches || typeof IntersectionObserver === 'undefined' ) return;
      played.clear();
      armFooter();
      observe();
    };
    const onFocus = ( event: FocusEvent ) => {
      const node = event.target as Node | null;
      if ( !node ) return;
      const group = closing?.contains( node ) ? closing : dock?.contains( node ) ? dock : null;
      for ( const item of items ) {
        if ( group ? group.contains( item ) : item.contains( node ) ) {
          played.add( item );
          item.removeAttribute( 'data-home-motion-in' );
        }
      }
    };
    const stop = observeHeroReturn( root, {
      direction: up => { movingUp = up; },
      replay: () => { settle(); arm(); },
      resize: observe,
      settle: () => { suspended = true; settle(); },
    } );
    arm();
    document.addEventListener( 'focusin', onFocus );
    return () => {
      stop();
      settle();
      document.removeEventListener( 'focusin', onFocus );
    };
  }, [ ref ] );
}

