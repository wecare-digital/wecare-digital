import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import BrandLockup from './BrandLockup';
import HeaderCart from './HeaderCart';
import { publicMenuGeometry } from '../lib/publicMenuGeometry';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import { isPrimaryMenuActivation, takeCustomerMenuAction } from '../lib/customerMenuActions';
import { menuAuthHref, resolveMenuNavigation } from '../lib/customerMenuDestination';
import { PUBLIC_NAV_COLUMNS as COLUMNS, type NavLink } from '../lib/publicNavigation';
import { rankMenuNavigation, groupNavigationResults, NAV_DISCOVERY, contentSearchText } from '../lib/navigationSearch';
import { localSearchState } from '../lib/searchCoordinator';
import SearchMatchText from './SearchMatchText';
import { orderRequestMenuHref, takeOrderRequest } from '../lib/orderRequestSelection';
import {
  NAV_ICON_PATHS, SECTION_ICON_PATHS, FILLED_NAV_ICON_LABELS, BOLD_NAV_ICON_LABELS, MATERIAL_SECTION_ICON_LABELS,
  navIconViewBox, sectionIconViewBox, FALLBACK_NAV_ICON_PATH,
  SUBNAV_ICON_PATH, SUBNAV_DOT_PATH, SUBNAV_ICON_VIEW_BOX, ROW_CHEVRON_PATH, ROW_CHEVRON_VIEW_BOX,
} from '../lib/publicNavigationIcons';
import Button from './ui/Button';
import { SearchResultCopy, SearchResultArrow, searchResultPaint } from './SearchResultPresentation';

/**
 * No props.
 *
 * There was one - `homeBrand?: boolean` - passed from _app.tsx as
 * `homeBrand={ router.pathname === '/' }` and used to add an `hdr-home` class to the
 * <header>. NO CSS RULE ANYWHERE KEYED OFF THAT CLASS. Four references across two files
 * threading a boolean down to set a class name nothing read, so the home page and every
 * other public page rendered an identical header either way.
 *
 * Removed rather than given a rule, because there is no brief for what a home-specific
 * header should look like, and an unused hook that looks load-bearing is worse than no
 * hook: the next person to touch _app.tsx has to prove it does nothing before they can
 * safely ignore it. If the home header should differ later, the prop is two lines.
 */
interface SearchableNavLink extends NavLink {
  href: string;
  searchText: string;
  group: string;
  description?: string;
  nested?: boolean;
}

const flattenMenuLinks = (): SearchableNavLink[] => {
  const result: SearchableNavLink[] = [];
  const push = ( link: NavLink, inheritedTerms: string[], group: string, nested = false ) => {
    const terms = [ ...inheritedTerms, ...( link.searchTerms || [] ) ];
    if ( link.href ) {
      result.push( {
        ...link,
        href: link.href,
        nested,
        group,
        description: NAV_DISCOVERY[ link.label ]?.[0],
        searchText: contentSearchText( [ link.label, ...terms, ...( NAV_DISCOVERY[ link.label ] || [] ) ] ),
      } );
    }
    for ( const child of link.children || [] ) push( child, [ ...terms, link.label ], link.label, true );
  };

  for ( const column of COLUMNS ) {
    for ( const section of column.sections ) {
      if ( section.headingHref ) {
        result.push( {
          label: section.heading,
          href: section.headingHref,
          match: section.headingMatch,
          searchText: section.heading.toLocaleLowerCase(),
          group: section.heading || 'Pages',
        } );
      }
      for ( const link of section.links ) push( link, section.heading ? [ section.heading ] : [], section.heading || 'Pages', section.nestedLinks === true );
    }
  }

  const seen = new Set<string>();
  return result.filter( link => {
    const key = link.href + '\n' + link.label;
    if ( seen.has( key ) ) return false;
    seen.add( key );
    return true;
  } );
};

// Derive the same searchable catalogue only when a visitor actually searches.
// Keep one immutable-by-convention cache; rendering the closed or unfiltered menu
// continues to use COLUMNS, including the crawlable server-rendered links.
let menuSearchLinks: SearchableNavLink[] | undefined;
export const getMenuSearchLinks = (): SearchableNavLink[] => ( menuSearchLinks ??= flattenMenuLinks() );
const menuSearchKey = ( link: Pick<NavLink, 'label' | 'href'> ) => `${link.href || ''}\n${link.label}`;


const PUBLIC_NAV_ID = 'public-navigation-menu';

const Header: React.FC = () => {
  const [ open, setOpen ] = useState( false );
  const [ closing, setClosing ] = useState( false );
  const [ menuColumns, setMenuColumns ] = useState( 3 );
  const [ categoryOverrides, setCategoryOverrides ] = useState<Record<string, boolean>>( {} );
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>( null );
  const paintMenu = open || closing;
  const [ query, setQuery ] = useState( '' );
  const [ familyOverrides, setFamilyOverrides ] = useState<Record<string, boolean>>( {} );
  // undefined follows the current page; null explicitly closes every product family.
  const [ productFamilyOverride, setProductFamilyOverride ] = useState<string | null | undefined>( undefined );
  const [ showProductsMore, setShowProductsMore ] = useState( false );
  const [ productsOverflowing, setProductsOverflowing ] = useState( false );
  const [ localizedSearchText, setLocalizedSearchText ] = useState<Record<string, string>>( {} );
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement | null>( null );
  const navigationRevision = useRef( 0 );
  const triggerRef = useRef<HTMLButtonElement | null>( null );
  const menuRef = useRef<HTMLElement | null>( null );
  const menuContentRef = useRef<HTMLDivElement | null>( null );
  const productScrollAnchorRef = useRef<{ frame: number } | null>( null );
  const productPointerAnchorRef = useRef<{ button: HTMLButtonElement; top: number; time: number } | null>( null );

  const stopProductAnchor = useCallback( () => {
    const anchor = productScrollAnchorRef.current;
    if ( anchor ) window.cancelAnimationFrame( anchor.frame );
    productScrollAnchorRef.current = null;
  }, [] );

  // Capture the tapped row before the browser's default focus reveal. Focus
  // without scrolling for mouse/compatibility mouse events; leave touch pan
  // gestures and keyboard focus navigation native.
  const rememberProductPointer = ( event: React.PointerEvent<HTMLButtonElement> ) => {
    if ( event.isPrimary && event.button === 0 ) {
      productPointerAnchorRef.current = { button: event.currentTarget, top: event.currentTarget.getBoundingClientRect().top, time: performance.now() };
    }
  };
  const focusProductWithoutScroll = ( event: React.MouseEvent<HTMLButtonElement> ) => {
    if ( event.button !== 0 ) return;
    event.preventDefault();
    event.currentTarget.focus( { preventScroll: true } );
  };
  const clearProductPointer = () => { productPointerAnchorRef.current = null; };

  // A closing sibling above the tapped row can move it by several screen heights.
  // Keep that row at its current position (or nearest visible edge) during the
  // disclosure animation; a new gesture always takes priority over compensation.
  const anchorProductDisclosure = useCallback( ( event: React.MouseEvent<HTMLButtonElement>, toggle: () => void ) => {
    const button = event.currentTarget;
    const pointer = productPointerAnchorRef.current;
    productPointerAnchorRef.current = null;
    stopProductAnchor();
    const rail = button.closest<HTMLElement>( '.nav-products-scroll' );
    if ( !rail ) { toggle(); return; }
    const content = menuContentRef.current;
    const panel = menuRef.current;
    const heading = rail.closest( '.nav-group-products' )?.querySelector<HTMLElement>( '.nav-group-label' );
    // Anchor to the actual screen position, not merely to the inner rail. The
    // menu body can scroll independently at short heights or on fold covers.
    const initialTop = event.detail > 0 && pointer?.button === button && performance.now() - pointer.time < 1000
      ? pointer.top : button.getBoundingClientRect().top;
    const anchor = { frame: 0 };
    productScrollAnchorRef.current = anchor;
    toggle();
    const duration = window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ? 0 : 340;
    const started = performance.now();
    let settleFrames = 0;
    const sync = ( now: number ) => {
      if ( productScrollAnchorRef.current !== anchor ) return;
      if ( !button.isConnected || button.closest( '[inert]' ) ) { stopProductAnchor(); return; }
      const row = button.getBoundingClientRect();
      const railBox = rail.getBoundingClientRect();
      const contentBox = content?.getBoundingClientRect();
      const panelBox = panel?.getBoundingClientRect();
      const headingBox = heading?.getBoundingClientRect();
      const visibleTop = Math.max( railBox.top + rail.clientTop, contentBox?.top ?? 0, panelBox?.top ?? 0, headingBox?.bottom ?? 0 );
      const visibleBottom = Math.min( railBox.bottom, contentBox?.bottom ?? window.innerHeight, panelBox?.bottom ?? window.innerHeight );
      // A partially clipped row is a valid pointer target. Preserve its exact
      // screen position when the centre remains visible instead of snapping it
      // to an edge just to reveal the entire row in a short landscape rail.
      const half = row.height / 2;
      const target = visibleBottom > visibleTop + 2
        ? Math.max( visibleTop - half + 1, Math.min( initialTop, visibleBottom - half - 1 ) ) : initialTop;
      const delta = row.top - target;
      if ( Math.abs( delta ) > .5 ) rail.scrollTop += delta;
      // If the rail reaches its native bounds, compensate the remaining screen
      // displacement with the outer scrollport, even when the row is still visible.
      const remainder = button.getBoundingClientRect().top - target;
      if ( content && Math.abs( remainder ) > .5 ) content.scrollTop += remainder;
      if ( now - started >= duration ) {
        if ( settleFrames === 0 ) {
          // Commit the More products cue only once the accordion is settled;
          // otherwise it appears/disappears as the scroll range animates.
          const overflow = rail.scrollHeight - rail.clientHeight > 2;
          setProductsOverflowing( overflow );
          setShowProductsMore( overflow && rail.scrollHeight - rail.scrollTop - rail.clientHeight > 2 );
        }
        if ( ++settleFrames >= 3 ) { productScrollAnchorRef.current = null; return; }
      }
      anchor.frame = window.requestAnimationFrame( sync );
    };
    anchor.frame = window.requestAnimationFrame( sync );
  }, [ stopProductAnchor ] );

  useEffect( () => stopProductAnchor, [ stopProductAnchor ] );

  const term = query.trim().toLocaleLowerCase();
  const searching = term.length > 0;
  if ( ( !open && !closing ) || searching ) {
    if ( showProductsMore ) setShowProductsMore( false );
    if ( productsOverflowing ) setProductsOverflowing( false );
  }

  // Search results come only from the menu graph. Family and section names are inherited
  // search terms, so "Elsewhere" returns Visa, Trip and Activities without a dead parent link.
  const filtered = useMemo( () => (
    searching
      ? rankMenuNavigation( getMenuSearchLinks(), term, link => localizedSearchText[ menuSearchKey( link ) ] || '' )
      : []
  ), [ localizedSearchText, searching, term ] );
  const resultGroups = useMemo( () => groupNavigationResults( filtered, term ), [ filtered, term ] );
  const compactSearchResults = filtered.length <= 4;

  // SupportWidget translates the public menu in-place after render. The canonical search graph
  // above deliberately stays English, so harvest the CURRENT rendered labels just before a query
  // changes the menu into its flat-results view. This makes translated destination, family and
  // section labels searchable without duplicating translations in navigation data or calling the
  // translation API from Header. data-nav-search-key remains stable because data attributes are
  // intentionally outside SupportWidget's translation allowlist.
  const syncLocalizedSearchText = useCallback( () => {
    const root = rootRef.current;
    if ( !root ) return;
    const aliases: Record<string, string> = {};
    for ( const anchor of Array.from( root.querySelectorAll<HTMLAnchorElement>( 'a[data-nav-search-key]' ) ) ) {
      const key = anchor.dataset.navSearchKey;
      if ( !key ) continue;
      const pieces = [ anchor.textContent || '' ];
      const family = anchor.closest<HTMLElement>( '.nav-tree-item[aria-label]' )?.getAttribute( 'aria-label' );
      if ( family ) pieces.push( family );
      const heading = anchor.closest<HTMLElement>( '.nav-group' )
        ?.querySelector<HTMLElement>( '.nav-group-label,.nav-section-toggle,.nav-group-link' )?.textContent;
      if ( heading ) pieces.push( heading );
      aliases[ key ] = pieces.join( ' ' ).toLocaleLowerCase();
    }
    setLocalizedSearchText( previous => {
      let next = previous;
      for ( const [ key, value ] of Object.entries( aliases ) )
      {
        const prior = next[ key ] || '';
        // Preserve aliases harvested before the menu switched into flat search results.
        // Otherwise a translated family term (for example Elsewhere) is lost when a
        // translated child is searched first and React re-renders that child in English.
        if ( prior.includes( value ) ) continue;
        if ( next === previous ) next = { ...previous };
        next[ key ] = ( prior ? `${prior} ${value}` : value ).slice( -512 );
      }
      return next;
    } );
  }, [] );

  const applySearchQuery = useCallback( ( value: string ) => {
    stopProductAnchor();
    syncLocalizedSearchText();
    if ( menuContentRef.current ) menuContentRef.current.scrollTop = 0;
    setQuery( value.slice( 0, 120 ) );
  }, [ syncLocalizedSearchText, stopProductAnchor ] );

  const resetMenu = useCallback( () => {
    setQuery( '' );
    setFamilyOverrides( {} );
    setProductFamilyOverride( undefined );
    setLocalizedSearchText( {} );
    setShowProductsMore( false );
    setProductsOverflowing( false );
    setCategoryOverrides( {} );
  }, [] );

  const close = useCallback( ( restoreFocus = false ) => {
    stopProductAnchor();
    if ( restoreFocus ) triggerRef.current?.focus( { preventScroll: true } );
    setOpen( false );
    if ( closeTimer.current !== null ) clearTimeout( closeTimer.current );
    if ( window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
      setClosing( false ); resetMenu(); closeTimer.current = null; return;
    }
    setClosing( true );
    closeTimer.current = setTimeout( () => {
      setClosing( false ); resetMenu(); closeTimer.current = null;
    }, 180 );
  }, [ resetMenu, stopProductAnchor ] );
  useEffect( () => () => { if ( closeTimer.current !== null ) clearTimeout( closeTimer.current ); }, [] );

  // Measure the visible viewport, not just window.innerWidth/innerHeight. Mobile
  // browser chrome, WebView keyboards, pinch zoom and orientation can all change
  // visualViewport without changing the layout viewport. No user-agent sniffing.
  const syncMenuGeometry = useCallback( () => {
    if ( typeof window === 'undefined' ) return;
    const root = rootRef.current;
    const inner = root?.closest<HTMLElement>( '.hdr-in' );
    const header = inner?.closest<HTMLElement>( '.hdr' );
    const trigger = triggerRef.current;
    if ( !root || !inner || !header || !trigger ) return;
    const visual = window.visualViewport;
    const viewport = visual
      ? { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height }
      : { left: 0, top: 0, width: document.documentElement.clientWidth, height: window.innerHeight };
    if ( viewport.width <= 0 || viewport.height <= 0 ) return;
    const innerStyle = window.getComputedStyle( inner );
    const number = ( value: string ) => Number.parseFloat( value ) || 0;
    // Shared public menu: position the popup inside the actual visible fold pane.
    // CSS env values are resolved by the browser; invalid or unavailable values fall back safely.
    const horizontalSegments = window.matchMedia( '(horizontal-viewport-segments: 2)' ).matches
      ? [ 0, 1 ].map( i => ( {
        left: Number.parseFloat( innerStyle.getPropertyValue( '--home-menu-pane-left-' + i ) ),
        width: Number.parseFloat( innerStyle.getPropertyValue( '--home-menu-pane-width-' + i ) ),
      } ) ) : undefined;
    const verticalSegments = window.matchMedia( '(vertical-viewport-segments: 2)' ).matches
      ? [ 0, 1 ].map( i => ( {
        top: Number.parseFloat( innerStyle.getPropertyValue( '--menu-pane-top-' + i ) ),
        height: Number.parseFloat( innerStyle.getPropertyValue( '--menu-pane-height-' + i ) ),
      } ) ) : undefined;
    const geometry = publicMenuGeometry( {
      viewport, horizontalSegments, verticalSegments, anchor: trigger.getBoundingClientRect(), headerBottom: header.getBoundingClientRect().bottom,
      direction: innerStyle.direction,
      safeLeft: number( innerStyle.paddingLeft ), safeRight: number( innerStyle.paddingRight ),
      safeBottom: number( innerStyle.getPropertyValue( '--safe-bottom' ) ),
    } );
    root.style.setProperty( '--nav-panel-left', `${geometry.left}px` );
    root.style.setProperty( '--nav-panel-top', `${geometry.top}px` );
    root.style.setProperty( '--nav-panel-width', `${geometry.width}px` );
    root.style.setProperty( '--nav-panel-max-height', `${geometry.maxHeight}px` );
    root.style.setProperty( '--nav-columns', String( geometry.columns ) );
    root.dataset.navTight = String( geometry.tight );
    root.dataset.navColumns = String( geometry.columns );
    setMenuColumns( geometry.columns );
  }, [] );

  useEffect( () => {
    if ( !open || typeof window === 'undefined' ) return undefined;
    syncMenuGeometry();
    // Initial opening is still synchronous. Coalesce overlapping viewport,
    // resize, direction and fold signals into one measurement per frame.
    let frame = 0;
    const scheduleGeometry = () => {
      if ( frame ) return;
      frame = window.requestAnimationFrame( () => { frame = 0; syncMenuGeometry(); } );
    };
    const visual = window.visualViewport;
    window.addEventListener( 'resize', scheduleGeometry );
    visual?.addEventListener( 'resize', scheduleGeometry );
    visual?.addEventListener( 'scroll', scheduleGeometry );
    const foldQuery = window.matchMedia( '(horizontal-viewport-segments: 2)' );
    const stackedQuery = window.matchMedia( '(vertical-viewport-segments: 2)' );
    stackedQuery.addEventListener?.( 'change', scheduleGeometry );
    foldQuery.addEventListener?.( 'change', scheduleGeometry );
    const observed = rootRef.current?.closest<HTMLElement>( '.hdr-in' ) || rootRef.current;
    const observer = typeof ResizeObserver !== 'undefined' && observed
      ? new ResizeObserver( scheduleGeometry ) : null;
    if ( observer && observed ) observer.observe( observed );
    const directionObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver( scheduleGeometry ) : null;
    directionObserver?.observe( document.documentElement, { attributes: true, attributeFilter: [ 'dir', 'lang' ] } );
    return () => {
      window.cancelAnimationFrame( frame );
      window.removeEventListener( 'resize', scheduleGeometry );
      visual?.removeEventListener( 'resize', scheduleGeometry );
      visual?.removeEventListener( 'scroll', scheduleGeometry );
      stackedQuery.removeEventListener?.( 'change', scheduleGeometry );
      foldQuery.removeEventListener?.( 'change', scheduleGeometry );
      observer?.disconnect();
      directionObserver?.disconnect();
    };
  }, [ open, syncMenuGeometry, router.pathname ] );

  // Escape closes from anywhere, an outside pointerdown dismisses, AND the menu closes
  // when the mouse LEAVES it (hover-out), on owner request. None of these existed
  // originally: the menu could only be closed by clicking the trigger again or following
  // a link. Matches the language widget, so both menus answer to the same keys.
  useEffect( () => {
    if ( !open ) return undefined;
    const onKeyDown = ( event: KeyboardEvent ) => { if ( !event.isComposing && event.key === 'Escape' ) close( true ); };
    const onPointerDown = ( event: PointerEvent ) => {
      if ( rootRef.current && !rootRef.current.contains( event.target as Node ) ) close();
    };

    // HOVER-OUT CLOSE, mouse only. When the pointer leaves the dropdown the menu closes
    // after a short grace period. The grace (180ms) forgives a pointer that clips a
    // corner or crosses the 8px gap between the trigger and the panel - without it the
    // menu snaps shut on the smallest wobble and feels twitchy. A re-entry cancels the
    // pending close.
    // GUARDED TO FINE POINTERS (mouse/trackpad). On a touch screen there is no hover, and
    // a synthetic mouseleave fires on the tap that dismisses the on-screen keyboard or on
    // a scroll fling - closing the menu then would fight the user. matchMedia('(hover:hover)
    // and (pointer:fine)') is the standard capability query for "has a real hovering
    // pointer", and it is read at event time so a hybrid device that switches input modes
    // is handled correctly.
    let hoverCloseTimer = 0;
    const canHover = () =>
      typeof window.matchMedia === 'function'
      && window.matchMedia( '(hover: hover) and (pointer: fine)' ).matches;
    const hasMenuFocus = () => Boolean( menuRef.current?.contains( document.activeElement ) || triggerRef.current?.matches( ':focus-visible' ) );
    const onMouseLeave = () => {
      if ( !canHover() || hasMenuFocus() ) return;
      window.clearTimeout( hoverCloseTimer );
      hoverCloseTimer = window.setTimeout( () => { if ( !hasMenuFocus() ) close(); }, 180 );
    };
    const onMouseEnter = () => window.clearTimeout( hoverCloseTimer );
    const root = rootRef.current;
    // Tab can leave this non-modal navigation disclosure. Do not steal focus
    // from a deliberate outside click or from the next control in tab order.
    const onFocusOut = ( event: FocusEvent ) => {
      if ( event.relatedTarget instanceof Node && !root?.contains( event.relatedTarget ) ) close();
    };

    document.addEventListener( 'keydown', onKeyDown );
    document.addEventListener( 'pointerdown', onPointerDown );
    root?.addEventListener( 'mouseleave', onMouseLeave );
    root?.addEventListener( 'mouseenter', onMouseEnter );
    root?.addEventListener( 'focusout', onFocusOut );
    return () => {
      window.clearTimeout( hoverCloseTimer );
      document.removeEventListener( 'keydown', onKeyDown );
      document.removeEventListener( 'pointerdown', onPointerDown );
      root?.removeEventListener( 'mouseleave', onMouseLeave );
      root?.removeEventListener( 'mouseenter', onMouseEnter );
      root?.removeEventListener( 'focusout', onFocusOut );
    };
  }, [ close, open ] );

  // Escape and the trigger explicitly restore focus; outside pointer and Tab
  // dismissal preserve the destination's own focus. Route navigation stays native.

  // Exact selection uses the concrete browser URL when Next.js exposes it. Dynamic
  // /shop/[slug] pages share one router.pathname, so pathname alone can select more than
  // one menu row. asPath distinguishes Guided Resolution, Case Submission and Paperwork.
  const normalizePath = ( value?: string ) => {
    if ( !value || /^[a-z][a-z0-9+.-]*:/i.test( value ) ) return '';
    const path = value.split( /[?#]/, 1 )[ 0 ] || '/';
    return path === '/' ? '/' : ( path.replace( /\/+$/, '' ) || '/' );
  };
  const concretePath = normalizePath( router.asPath );
  const currentPath = concretePath || normalizePath( router.pathname );
  const isActive = ( link: NavLink ): boolean => {
    if ( link.children && !link.href ) return link.children.some( isActive );
    if ( !link.href ) return false;
    // Orders is the only navigation destination. Customer template links are
    // actions even though their destination is the same clean /orders/ URL.
    if ( link.href === '/orders/' && link.label !== 'Orders' ) return false;
    const destination = normalizePath( link.href );
    if ( !destination ) return false;
    if ( concretePath ) return destination === currentPath;
    return link.match ? router.pathname === link.match : destination === currentPath;
  };

  // When the current page is low in the capped Products rail, opening the menu reveals it
  // immediately on every viewport. Desktop and mobile both show seven product rows now.
  useEffect( () => {
    if ( !open || searching || typeof window === 'undefined' ) return;
    const scroller = rootRef.current?.querySelector<HTMLElement>( '.nav-products-scroll' );
    const active = Array.from( scroller?.querySelectorAll<HTMLElement>( '.nav-item.active' ) || [] ).find( item => !item.closest( '[inert]' ) );
    if ( !scroller || !active ) return;
    const box = scroller.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if ( row.top < box.top ) scroller.scrollTop -= box.top - row.top;
    else if ( row.bottom > box.bottom ) scroller.scrollTop += row.bottom - box.bottom;
  }, [ currentPath, open, searching ] );

  // The Products rail is intentionally capped at seven rows on desktop and mobile. A scrollbar
  // alone is easy to miss inside the menu, so expose the labelled continuation cue while
  // content remains below the fold. The cue is derived from real scroll geometry, not product
  // count, so it stays correct if row heights or the catalogue hierarchy change.
  useEffect( () => {
    if ( !open || searching || typeof window === 'undefined' ) {
      return undefined;
    }
    const scroller = rootRef.current?.querySelector<HTMLElement>( '.nav-products-scroll' );
    if ( !scroller ) {
      return undefined;
    }

    const content = menuContentRef.current;
    const panel = menuRef.current;
    const update = () => {
      // Keep the scrollport and continuation cue stable throughout a disclosure.
      if ( productScrollAnchorRef.current || scroller.closest( '[inert]' ) ) return;
      // Fit the rail and its continuation into the visible menu budget, while
      // keeping the existing seven-row ceiling. Use the panel's max-height,
      // not its current content height, so shrinking the rail cannot feed back
      // into the next measurement. At very short heights the outer body scrolls.
      if ( content && panel ) {
        const style = window.getComputedStyle( panel );
        const limit = Number.parseFloat( style.maxHeight );
        if ( Number.isFinite( limit ) ) {
          const panelBox = panel.getBoundingClientRect();
          const contentBox = content.getBoundingClientRect();
          const railOffset = scroller.getBoundingClientRect().top - contentBox.top + content.scrollTop;
          const chrome = contentBox.top - panelBox.top + panel.scrollTop + Number.parseFloat( style.paddingBottom ) + Number.parseFloat( style.borderBottomWidth );
          const cue = panel.querySelector<HTMLElement>( '.nav-products-cue-row:not(.is-hidden)' );
          const cueHeight = cue ? cue.getBoundingClientRect().height + Number.parseFloat( window.getComputedStyle( cue ).marginTop ) : 60;
          const budget = Math.max( 0, Math.floor( limit - chrome - railOffset - Math.max( 60, cueHeight ) - 8 ) );
          // Use a stable viewport budget, not the animated positions of child rows.
          // Partial rows may be visible while scrolling; the seven-row ceiling remains.
          const mobile = menuColumns === 1;
          const limitPx = Math.min( mobile ? 208 : 322, Math.max( mobile ? 104 : 92, budget + 6 ) );
          scroller.style.setProperty( '--nav-products-fit-height', `${limitPx}px` );
        }
      }
      const overflow = scroller.scrollHeight - scroller.clientHeight > 2;
      const remaining = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      setProductsOverflowing( overflow );
      setShowProductsMore( overflow && remaining > 2 );
    };

    const frame = window.requestAnimationFrame( () => {
      update();
      // The existing active-row reveal must use the fitted rail, not the old ceiling.
      const active = Array.from( scroller.querySelectorAll<HTMLElement>( '.nav-item.active' ) ).find( item => !item.closest( '[inert]' ) );
      if ( active && !productScrollAnchorRef.current && productFamilyOverride === undefined && Object.keys( familyOverrides ).length === 0 ) {
        const box = scroller.getBoundingClientRect();
        const row = active.getBoundingClientRect();
        if ( row.top < box.top ) scroller.scrollTop -= box.top - row.top;
        else if ( row.bottom > box.bottom ) scroller.scrollTop += row.bottom - box.bottom;
      }
    } );
    scroller.addEventListener( 'scroll', update, { passive: true } );
    const resize = () => { stopProductAnchor(); update(); };
    window.addEventListener( 'resize', resize );
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver( update ) : null;
    if ( content ) observer?.observe( content );
    if ( panel ) observer?.observe( panel );
    scroller.querySelectorAll( '.nav-item,[data-nav-product-panel]' ).forEach( item => observer?.observe( item ) );
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame( frame );
      scroller.removeEventListener( 'scroll', update );
      window.removeEventListener( 'resize', resize );
    };
  }, [ currentPath, familyOverrides, productFamilyOverride, categoryOverrides, menuColumns, open, searching, stopProductAnchor ] );

  const scrollProductsForward = useCallback( () => {
    if ( typeof window === 'undefined' ) return;
    stopProductAnchor();
    const scroller = rootRef.current?.querySelector<HTMLElement>( '.nav-products-scroll' );
    if ( !scroller ) return;

    const reduceMotion = typeof window.matchMedia === 'function'
      && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
    const rowHeight = window.matchMedia( '(max-width: 767px)' ).matches ? 52 : 46;
    scroller.scrollBy( {
      top: Math.max( rowHeight, scroller.clientHeight - rowHeight ),
      behavior: reduceMotion ? 'auto' : 'smooth',
    } );
  }, [ stopProductAnchor ] );

  // Owner-approved: public product, information and shop navigation stays public.
  // Only owned transaction menu destinations use the verified session/profile gate.
  // Internal destinations stay inside the site/WebView. In a Capacitor shell an external
  // destination is handed to the native browser instead of being trapped inside the WebView.
  const handleNavClick = useCallback( ( event: React.MouseEvent<HTMLAnchorElement>, link: NavLink ) => {
    const primary = isPrimaryMenuActivation( event );
    const revision = primary ? ++navigationRevision.current : navigationRevision.current;
    if ( primary && link.href === '/orders/' ) {
      // The exact destination URL now preserves selection. Clear obsolete
      // one-time intents; navigation itself is never permission to send.
      void takeCustomerMenuAction();
      void takeOrderRequest();
    }
    if ( primary && link.href && !link.external ) {
      const signIn = menuAuthHref( orderRequestMenuHref( link.label, link.href ) );
      if ( signIn ) {
        event.preventDefault();
        close();
        const from = window.location.href;
        const destination = orderRequestMenuHref( link.label, link.href );
        void resolveMenuNavigation( destination, signIn ).then( target => {
          if ( navigationRevision.current === revision && window.location.href === from ) window.location.assign( target );
        } );
        return;
      }
    }
    const capacitor = typeof window !== 'undefined'
      ? ( window as typeof window & { Capacitor?: { isNativePlatform?: () => boolean } } ).Capacitor
      : undefined;
    if ( link.external && link.href && capacitor?.isNativePlatform?.() ) {
      event.preventDefault();
      close();
      void import( '@capacitor/browser' )
        .then( ( { Browser } ) => Browser.open( { url: link.href! } ) )
        .catch( () => { window.location.href = link.href!; } );
      return;
    }
    close();
  }, [ close ] );

  // NO renderLink() HELPER. The anchor markup is duplicated inline in both branches
  // below, on purpose, and it must stay that way.
  //
  // It was briefly a shared renderLink( link, extraClass ) helper, which silently
  // unstyled the entire menu. styled-jsx only attaches its scoping class to JSX it
  // can see statically inside the return tree; markup produced by a separate function
  // gets a different hash, so none of the .nav-item rules in the style block below
  // matched, and every row fell through to the unscoped global .nav-item in
  // Layout.css:659 - 15px at weight 560 with no lime hover and no active tint.
  //
  // This is the first trap in the design contract, and it is invisible to the tests:
  // 112 browser assertions passed while every row was unstyled, because they assert
  // text, href and aria-current and never read computed style. Only
  // CSS.getMatchedStylesForNode showed that the jsx rules were not matching at all.
  // menucheck.js asserts computed font-size, weight and the active background in Chromium,
  // Firefox and WebKit so this cannot recur silently.

  return (
    <header className={ `hdr${open ? ' is-nav-open' : ''}` }>
      <div className="hdr-in">
        <div className="logo-nav">
          {/* Plain <a>, not next/link, for the same styled-jsx reason as Footer's lockup:
              styled-jsx does not scope capitalised components, so `<Link className="logo">`
              renders with no styles at all. Recorded in
              `.kiro/steering/hilos-design.md` (retired 2026-10-09, af7858fa). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="logo" aria-label="WECARE.DIGITAL home">
            <BrandLockup className="public-header" />
          </a>
          <div className="nav-dropdown" ref={ rootRef }>
            {/* This must stay the FIRST button in the header. Header.test.tsx reaches
                the trigger with container.querySelector('button') to assert the chevron
                is drawn rather than typed, so the search field below is an input and no
                control is added ahead of this element. */}
            <Button data-wcs="components-header" variant="bare"
              ref={ triggerRef }
              className="nav-trigger"
              aria-label="Open navigation"
              aria-expanded={ open }
              aria-controls={ PUBLIC_NAV_ID }
              aria-keyshortcuts="Enter Space Escape"
              onClick={ () => {
                if ( open ) close( true );
                else {
                  if ( closeTimer.current !== null ) clearTimeout( closeTimer.current );
                  closeTimer.current = null;
                  setClosing( false );
                  resetMenu();
                  syncMenuGeometry();
                  setOpen( true );
                }
              } }
            >
              <svg className="nav-trigger-icon" viewBox="5.45 5.75 13.1 13.1" aria-hidden="true" focusable="false">
                <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
              </svg>
            </Button>
            <nav ref={ menuRef } id={ PUBLIC_NAV_ID } className={ `nav-menu ${open ? 'open' : closing ? 'closing' : ''}` } inert={ !open } aria-label="Public navigation" data-public-nav-scale="unified-v1">
              {/* The closed menu retains its crawlable links and translation text.
                  Decorative SVG paths mount only while open; content-visibility skips
                  closed-panel layout/paint without changing the open design. */}
              {/* Not autofocused. The language panel autofocuses its search because
                  searching is the only way to use it, but this menu is readable at a
                  glance - popping the on-screen keyboard over the whole catalogue on a
                  phone would cost more than it saves. */}
              <div className="nav-search-header">
              <div className="nav-search-field" data-public-search-field="compact">
                <PublicSearchLabel>{ 'Search products and services' }</PublicSearchLabel>
                <input
                  className="nav-search"
                  type="search"
                  value={ query }
                  placeholder="What do you need today?"
                  maxLength={ 120 }
                  aria-label="Search navigation"
                  onFocus={ syncLocalizedSearchText }
                  onChange={ event => applySearchQuery( event.target.value ) }
                  onKeyDown={ event => {
                    if ( event.nativeEvent.isComposing ) return;
                    if ( event.key === 'Escape' && query ) { event.preventDefault(); event.stopPropagation(); applySearchQuery( '' ); }
                    else if ( event.key === 'ArrowDown' && searching ) {
                      const first = menuRef.current?.querySelector<HTMLAnchorElement>( '.nav-results a[href]' );
                      if ( first ) { event.preventDefault(); first.focus(); }
                    }
                  } }
                />
                <PublicSearchAccessories query={ query } onClear={ () => applySearchQuery( '' ) } onTranscript={ applySearchQuery } />
              </div>
              </div>
              <div className="nav-content" ref={ menuContentRef } onWheel={stopProductAnchor} onTouchStart={stopProductAnchor} onPointerDown={stopProductAnchor} onKeyDown={ event => {
                stopProductAnchor();
                if ( !searching || !['ArrowDown','ArrowUp'].includes( event.key ) ) return;
                const links = Array.from( event.currentTarget.querySelectorAll<HTMLAnchorElement>( '.nav-results a[href]' ) );
                const index = links.indexOf( document.activeElement as HTMLAnchorElement );
                if ( index < 0 ) return;
                event.preventDefault();
                if ( index === 0 && event.key === 'ArrowUp' ) menuRef.current?.querySelector<HTMLInputElement>( '.nav-search' )?.focus();
                else links[ Math.max( 0, Math.min( links.length - 1, index + ( event.key === 'ArrowDown' ? 1 : -1 ) ) ) ]?.focus();
              } }>
              {/* Rank real destinations first, then group the matches by their source family. */}
              { searching && (
                <>
                  
                  <div className="nav-results" data-public-search-results="" data-compact={ compactSearchResults ? 'true' : undefined }>
                  { resultGroups.map( group => <div key={ group.key } className="nav-result-group" role="group" aria-label={ group.heading }>
                    <p className="nav-result-group-heading" data-public-search-result-status="">{ group.heading }</p>
                    { group.items.map( link => {
                      const resultId = PUBLIC_NAV_ID + '-result-' + filtered.indexOf( link );
                      const hasMetadata = Boolean( link.description );
                      return (
                    <a
                      key={ link.label + link.href }
                      href={ orderRequestMenuHref( link.label, link.href ) }
                      data-nav-search-key={ menuSearchKey( link ) }
                      data-public-search-result-row="" data-public-search-result-layout="stacked" style={ searchResultPaint(Math.max(0,filtered.indexOf(link))) }
                      className={ `nav-item ${isActive( link ) ? 'active' : ''} ${group.key === 'best' ? 'nav-result-best' : ''}`.trim() }
                      aria-current={ isActive( link ) ? 'page' : undefined }
                      aria-labelledby={ resultId + '-title' }
                      aria-describedby={ resultId + '-family' + ( hasMetadata ? ' ' + resultId + '-metadata' : '' ) }
                      onClick={ event => handleNavClick( event, link ) }
                    >
                      <SearchResultCopy>
                      <span className="nav-result-title" data-public-search-result-title="" id={ resultId + '-title' }><SearchMatchText text={ link.label } query={ query } /></span>
                      <span className="nav-result-family" data-public-search-result-detail="" id={ resultId + '-family' }>{ link.group }</span>
                      { hasMetadata && <span hidden id={ resultId + '-metadata' }>{ link.description }</span> }
                      </SearchResultCopy>
                      <SearchResultArrow className="nav-result-arrow" />
                    </a>
                  ); } ) }</div> ) }
                  { !filtered.length && <div className="nav-empty" data-data-state={ localSearchState( filtered.length, term ) }><p>No matching page.</p></div> }
                  </div>
                  <p className="nav-search-status" data-public-search-result-status="" role="status" aria-live="polite" aria-atomic="true">{ filtered.length } { filtered.length === 1 ? 'result' : 'results' }</p>
                </>
              ) }

              { !searching && (
                <div className="nav-cols">
                  { COLUMNS.map( ( column, columnIndex ) => (
                    <div key={ columnIndex } className="nav-col">
                      { column.sections.map( ( section, sectionIndex ) => {
                        const isProducts = section.heading === 'Products';
                        const headingActive = Boolean(
                          section.headingHref && section.headingMatch && router.pathname === section.headingMatch
                        );
                        const sectionIconPath = SECTION_ICON_PATHS[ section.heading ];
                        const sectionId = `nav-section-${columnIndex}-${sectionIndex}`;
                        const sectionOpen = familyOverrides[ sectionId ] ?? section.links.some( isActive );
                        const mobileCategory = menuColumns === 1 && Boolean( section.heading && !section.headingHref && !section.collapsible );
                        const categoryOpen = !mobileCategory || ( categoryOverrides[ sectionId ] ?? ( isProducts || section.links.some( isActive ) ) );
                        const label = section.heading && ( section.headingHref
                          ? (
                            <a
                              href={ section.headingHref }
                              data-nav-search-key={ menuSearchKey( { label: section.heading, href: section.headingHref } ) }
                              className={ `nav-item nav-group-link ${headingActive ? 'active' : ''}`.trim() }
                              aria-current={ headingActive ? 'page' : undefined }
                              onClick={ event => handleNavClick( event, { label: section.heading, href: section.headingHref } ) }
                            >
                              { sectionIconPath ? (
                                <svg
                                  className={ `nav-section-icon ${MATERIAL_SECTION_ICON_LABELS.has( section.heading ) ? 'nav-section-icon-material' : ''}`.trim() }
                                  viewBox={ sectionIconViewBox( section.heading ) }
                                  aria-hidden="true"
                                  focusable="false"
                                >
                                  { paintMenu && <path d={ sectionIconPath } /> }
                                </svg>
                              ) : null }
                              <span className="nav-item-label">{ section.heading }</span>
                            </a>
                          )
                          : section.collapsible || mobileCategory ? (
                            <Button data-wcs="components-header" variant="bare" className={ mobileCategory ? 'nav-group-label nav-category-disclosure' : 'nav-item nav-family-label nav-section-toggle' }
                              aria-expanded={ mobileCategory ? categoryOpen : sectionOpen } aria-controls={ sectionId }
                              onClick={ () => {
                                if ( mobileCategory ) { stopProductAnchor(); setCategoryOverrides( previous => ( { ...previous, [ sectionId ]: !categoryOpen } ) ); }
                                else setFamilyOverrides( previous => ( { ...previous, [ sectionId ]: !sectionOpen } ) );
                              } }>
                              { sectionIconPath ? (
                                <svg
                                  className={ `nav-section-icon ${MATERIAL_SECTION_ICON_LABELS.has( section.heading ) ? 'nav-section-icon-material' : ''}`.trim() }
                                  viewBox={ sectionIconViewBox( section.heading ) }
                                  aria-hidden="true"
                                  focusable="false"
                                >
                                  { paintMenu && <path d={ sectionIconPath } /> }
                                </svg>
                              ) : null }
                              <span className={ mobileCategory ? undefined : "nav-item-label" }>{ section.heading }</span>
                              <svg className="nav-row-chevron" viewBox={ ROW_CHEVRON_VIEW_BOX } aria-hidden="true" focusable="false">
                                { paintMenu && <path d={ ROW_CHEVRON_PATH } /> }
                              </svg>
                            </Button>
                          ) : (
                            <span className="nav-group-label">
                              { sectionIconPath ? (
                                <svg
                                  className={ `nav-section-icon ${MATERIAL_SECTION_ICON_LABELS.has( section.heading ) ? 'nav-section-icon-material' : ''}`.trim() }
                                  viewBox={ sectionIconViewBox( section.heading ) }
                                  aria-hidden="true"
                                  focusable="false"
                                >
                                  { paintMenu && <path d={ sectionIconPath } /> }
                                </svg>
                              ) : null }
                              <span>{ section.heading }</span>
                            </span>
                          )
                        );

                        const selectedProductFamily = isProducts
                          ? ( productFamilyOverride === undefined ? section.links.find( link => link.children?.some( isActive ) )?.label : productFamilyOverride )
                          : undefined;
                        const renderPanel = ( id: string, expanded: boolean, children: React.ReactNode, nested = false ) => (
                          <div id={id} className="nav-family-children nav-product-panel"
                            data-nav-product-panel={isProducts ? '' : undefined}
                            data-expanded={expanded} inert={!expanded}
                            aria-hidden={!expanded} style={nested ? {paddingInlineStart: 12} : undefined}>
                            <div className="nav-product-panel-inner">{children}</div>
                          </div>
                        );
                        const items = section.links.map( link => {
                          const familyOpen = isProducts ? selectedProductFamily === link.label : ( familyOverrides[ link.label ] ?? Boolean( link.children?.some( isActive ) ) );
                          const familyId = `nav-family-${columnIndex}-${sectionIndex}-${link.label.toLowerCase().replace( /[^a-z0-9]+/g, '-' )}`;
                          return (
                          <div
                            key={ link.label + ( link.href || '' ) }
                            className={ `nav-tree-item ${link.children?.length ? 'has-children' : ''}`.trim() }
                            role={ link.children?.length ? 'group' : undefined }
                            aria-label={ link.children?.length ? link.label : undefined }
                          >
                            { link.href ? (
                              <a
                                href={ orderRequestMenuHref( link.label, link.href ) }
                                data-nav-search-key={ menuSearchKey( link ) }
                                className={ `nav-item ${section.nestedLinks ? 'nav-child' : ''} ${isActive( link ) ? 'active' : ''}`.trim() }
                                aria-current={ isActive( link ) ? 'page' : undefined }
                                onClick={ event => handleNavClick( event, link ) }
                              >
                                { section.nestedLinks ? (
                                  <svg className="nav-sub-icon" viewBox={ SUBNAV_ICON_VIEW_BOX } aria-hidden="true" focusable="false">
                                    { paintMenu && <path d={ SUBNAV_ICON_PATH } /> }
                                    { paintMenu && <path className="nav-sub-dots" d={ SUBNAV_DOT_PATH } /> }
                                  </svg>
                                ) : (
                                  <svg
                                    className={ `nav-row-icon ${FILLED_NAV_ICON_LABELS.has( link.label ) ? 'nav-row-icon-material' : ''} ${BOLD_NAV_ICON_LABELS.has( link.label ) ? 'nav-row-icon-bold' : ''}`.trim() }
                                    viewBox={ navIconViewBox( link.label ) }
                                    aria-hidden="true"
                                    focusable="false"
                                  >
                                    { paintMenu && <path d={ NAV_ICON_PATHS[ link.label ] || FALLBACK_NAV_ICON_PATH } /> }
                                  </svg>
                                ) }
                                <span className="nav-item-label">{ link.label }</span>
                                { link.children?.length ? (
                                  <svg className="nav-row-chevron" viewBox={ ROW_CHEVRON_VIEW_BOX } aria-hidden="true" focusable="false">
                                    { paintMenu && <path d={ ROW_CHEVRON_PATH } /> }
                                  </svg>
                                ) : null }
                              </a>
                            ) : (
                              <Button data-wcs="components-header" variant="bare" className="nav-item nav-family-label"
                                aria-expanded={ familyOpen } aria-controls={ familyId }
                                onPointerDown={isProducts ? rememberProductPointer : undefined}
                                onPointerCancel={isProducts ? clearProductPointer : undefined}
                                onMouseDown={isProducts ? focusProductWithoutScroll : undefined}
                                onClick={ event => isProducts
                                  ? anchorProductDisclosure( event, () => setProductFamilyOverride( familyOpen ? null : link.label ) )
                                  : setFamilyOverrides( previous => ( { ...previous, [ link.label ]: !familyOpen } ) ) }>
                                { (
                                  <svg
                                    className={ `nav-row-icon ${FILLED_NAV_ICON_LABELS.has( link.label ) ? 'nav-row-icon-material' : ''} ${BOLD_NAV_ICON_LABELS.has( link.label ) ? 'nav-row-icon-bold' : ''}`.trim() }
                                    viewBox={ navIconViewBox( link.label ) }
                                    aria-hidden="true"
                                    focusable="false"
                                  >
                                    { paintMenu && <path d={ NAV_ICON_PATHS[ link.label ] || FALLBACK_NAV_ICON_PATH } /> }
                                  </svg>
                                ) }
                                <span className="nav-item-label">{ link.label }</span>
                                { link.children?.length ? (
                                  <svg className="nav-row-chevron" viewBox={ ROW_CHEVRON_VIEW_BOX } aria-hidden="true" focusable="false">
                                    { paintMenu && <path d={ ROW_CHEVRON_PATH } /> }
                                  </svg>
                                ) : null }
                              </Button>
                            ) }

                            { link.children?.length ? renderPanel( familyId, familyOpen, link.children.map( function renderChild( child: NavLink ): React.ReactNode {
                              if ( child.children ) {
                                const id = familyId + '-' + child.label;
                                const expanded = familyOverrides[id] ?? isActive(child);
                                return <div className="nav-tree-item has-children" key={id}>
                                  <Button data-wcs="components-header" variant="bare" className="nav-item nav-child nav-family-label"
                                    aria-expanded={expanded} aria-controls={id}
                                    onPointerDown={isProducts ? rememberProductPointer : undefined}
                                    onPointerCancel={isProducts ? clearProductPointer : undefined}
                                    onMouseDown={isProducts ? focusProductWithoutScroll : undefined}
                                    onClick={ event => {
                                      const toggle = () => setFamilyOverrides( prev => ( { ...prev, [id]: !expanded } ) );
                                      if ( isProducts ) anchorProductDisclosure( event, toggle );
                                      else toggle();
                                    } }>
                                    <span className="nav-item-label">{child.label}</span>
                                    <svg className="nav-row-chevron" viewBox={ROW_CHEVRON_VIEW_BOX} aria-hidden="true">
                                      <path d={ROW_CHEVRON_PATH} />
                                    </svg>
                                  </Button>
                                  {renderPanel(id, expanded, child.children.map(renderChild), true)}
                                </div>;
                              }
                              if (child.pending && !child.href) return (
                                <span key={child.label} className="nav-item nav-child" role="link" aria-disabled="true"
                                  aria-label={child.label + ' — not available yet'} title="Not available yet"
                                  style={{cursor: 'default', opacity: 0.65}}>
                                  <svg className="nav-sub-icon" viewBox={SUBNAV_ICON_VIEW_BOX} aria-hidden="true" focusable="false">
                                    {paintMenu && <path d={SUBNAV_ICON_PATH} />}
                                    {paintMenu && <path className="nav-sub-dots" d={SUBNAV_DOT_PATH} />}
                                  </svg>
                                  <span className="nav-item-label">{child.label}</span>
                                </span>
                              );
                              if (!child.href) return <span key={child.label} className="nav-item nav-child" aria-disabled="true">
                                <span className="nav-item-label">{child.label} · Later</span>
                              </span>;
                              return (
                              <a
                                key={ child.label + child.href }
                                href={ orderRequestMenuHref( child.label, child.href ) }
                                data-nav-search-key={ menuSearchKey( child ) }
                                className={ `nav-item nav-child ${isActive( child ) ? 'active' : ''}`.trim() }
                                aria-current={ isActive( child ) ? 'page' : undefined }
                                onClick={ event => handleNavClick( event, child ) }
                              >
                                <svg className="nav-sub-icon" viewBox={ SUBNAV_ICON_VIEW_BOX } aria-hidden="true" focusable="false">
                                  { paintMenu && <path d={ SUBNAV_ICON_PATH } /> }
                                  { paintMenu && <path className="nav-sub-dots" d={ SUBNAV_DOT_PATH } /> }
                                </svg>
                                <span className="nav-item-label">{ child.label }</span>
                              </a>
                              );
                            } ) ) : null }
                          </div>
                          );
                        } );

                        const sectionItems = isProducts
                              ? (
                                <>
                                  <div className="nav-products-scroll">{ items }</div>
                                  { productsOverflowing && (
                                    <div className={ `nav-products-cue-row ${showProductsMore ? '' : 'is-hidden'}`.trim() }>
                                      <Button data-wcs="components-header" variant="bare"
                                        className="nav-products-more"
                                        data-wc-action="secondary"
                                        aria-label="Scroll to more products"
                                        aria-hidden={ !showProductsMore }
                                        tabIndex={ showProductsMore ? 0 : -1 }
                                        onClick={ scrollProductsForward }
                                      >
                                        <span className="nav-products-more-label">More products</span>
                                        <span className="nav-products-more-glyph" data-wc-action-glyph="" aria-hidden="true">
                                          <svg
                                            className="nav-products-more-icon"
                                            viewBox={ ROW_CHEVRON_VIEW_BOX }
                                            aria-hidden="true"
                                            focusable="false"
                                          >
                                            { paintMenu && <path d={ ROW_CHEVRON_PATH } /> }
                                          </svg>
                                        </span>
                                      </Button>
                                    </div>
                                  ) }
                                </>
                              )
                              : section.collapsible ? renderPanel( sectionId, sectionOpen, items ) : items;
                        return (
                          <div key={ section.heading || sectionIndex } className={ `nav-group ${isProducts ? 'nav-group-products' : ''}`.trim() }>
                            { label }
                            { mobileCategory ? <div className="nav-category-panel nav-product-panel" id={ sectionId } data-expanded={ categoryOpen } inert={ !categoryOpen } aria-hidden={ !categoryOpen }><div className="nav-product-panel-inner">{ sectionItems }</div></div> : sectionItems }
                          </div>
                        );
                      } ) }
                    </div>
                  ) ) }
                </div>
              ) }
              </div>
            </nav>
          </div>
        </div>

        {/* THE SHOPPING BAG, AND IT MUST STAY AFTER .logo-nav IN THE DOM.
            Header.test.tsx reaches the menu trigger with container.querySelector('button') to
            assert the chevron is drawn rather than typed, so the trigger has to remain the FIRST
            button in this header. This control is an anchor, like the logo and every nav row, so
            it adds no button at all - but putting it earlier in the tree would still move the
            reading and tab order ahead of the brand.
            It paints itself: styled-jsx cannot scope a capitalised component, so the <style jsx>
            block below cannot reach it and HeaderCart owns its CSS, including the
            margin-inline-start:auto that pushes it to the end of this flex row. */}
        <HeaderCart />
      </div>
      <style jsx>{`
        /* OPAQUE BY DEFAULT, translucent only where the blur actually works.
           It was rgba(255,255,255,.97) with backdrop-filter:blur(20px) unconditionally.
           Measured, backdrop-filter computes to the keyword none in environments that
           do not support it - and without the blur the 3% translucency is not a frosted
           effect, it is just bleed-through. On the marketing pages that is invisible
           because almost nothing scrolls under the header; on /terms/ and /privacy/,
           which are 40,000 characters of dense prose, lines were faintly legible
           through it and behind the logo.
           So the base rule is a solid #fff, and the translucent treatment is restored
           inside @supports where the blur it depends on is real. */
        /* THE TYPEFACE IS DECLARED HERE, not inherited, and that is the whole point of the
           line. The brand lockup had no font-family of its own: it took body's, which is set
           in src/styles/Layout.css. Nothing was visibly wrong - both stacks begin with Inter
           and measure identically (195.59px vs 195.59px at 800/23px, with Inter present AND
           with it blocked), and font-feature-settings is inherited so both already get Inter's
           cv02/cv03/cv04/cv11 variants. The reason to own it is that the brand mark's typeface
           should not depend on a global stylesheet a refactor could move: with that body rule
           absent the lockup falls to a serif at 98px while the h1 stays Inter at 106px,
           because the h1 declares its own stack. Observed, not imagined.

           This is index.tsx:797's declaration, byte for byte. A shared token both files
           reference would be better still, and is deliberately not done here - it is wider
           than this change. */
        /* inset-inline:0 for the symmetric left/right pair - identical in ltr, and it stops
           the bar being anchored to physical sides in a mirrored document. */
        .hdr{position:fixed;top:0;inset-inline:0;z-index:1001;background:#fff;padding-top:var(--safe-top,0px);
          font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
        /* A popup may cover the floating support dock while open; the dock is
           available again on dismissal. No support functionality is changed. */
        .hdr.is-nav-open{z-index:1400}
        /* A backdrop-filter on an ancestor establishes a containing block for
           position:fixed descendants. Put the visual layer on a pseudo-element
           so the menu is genuinely viewport-relative, including in WebKit. */
        @supports ((backdrop-filter:blur(20px)) or (-webkit-backdrop-filter:blur(20px))){
          .hdr{background:transparent;isolation:isolate}
          .hdr::before{content:'';position:absolute;inset:0;z-index:-1;pointer-events:none;background:rgba(255,255,255,.97);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
        }
        /* overflow-x:clip is ZOOM CONTAINMENT (unified-mobile Phase 1). The header is position:
           fixed, so its content is NOT clipped by html's overflow-x guard - at a 200%-zoom reflow
           to a ~160 CSS-px layout viewport the nowrap brand lockup (WECARE.DIGITAL ~158px) plus the
           46px menu trigger overflow the bar and let the PAGE scroll ~18px horizontally. Clipping
           on the x axis only (overflow-y stays visible, so this is not a scroll container) contains
           that without reflowing the lockup. The desktop mega-menu is position:absolute and
           width:min(760px,...), which fits inside this 1300px box, so it is not clipped; at
           max-width:767px it is position:fixed and escapes this box entirely. Normal-zoom layout is
           unchanged - nothing reaches the clip there. overflow-x:hidden is the clip fallback. NO
           backtick in this comment. */
        .hdr-in{max-width:var(--public-content-max);margin:0 auto;padding:18px 24px;display:flex;align-items:center;box-sizing:border-box;height:108px;min-width:0;overflow-x:hidden;overflow-x:clip}
        /* min-width:0 for the same reason as .logo-nav below: the brand lockup inside is nowrap,
           so this flex item would otherwise hold its full intrinsic width and keep the cluster
           from compressing at a 200%-zoom reflow. The overflow is absorbed by .hdr-in's
           overflow-x:clip, not reflowed onto the page. */
        .logo{display:flex;align-items:center;text-decoration:none;min-width:0}
        /* min-width:0 is the ZOOM-CONTAINMENT floor (unified-mobile Phase 1, unit 3). A flex item
           defaults to min-width:auto, which refuses to shrink below the intrinsic width of its
           content - here the nowrap brand lockup (WECARE.DIGITAL ~158px) plus the 46px menu
           trigger. Without this, .logo-nav keeps its full intrinsic width at a 200%-zoom reflow to
           a ~160 CSS-px layout viewport and, because .hdr-cart is pushed to the end with
           margin-inline-start:auto, the cart glyph's right edge is driven past the viewport
           (measured ~265px at a 160 CSS-px reflow) and the PAGE scrolls horizontally. min-width:0
           lets this cluster compress so the overflow lands inside .hdr-in's overflow-x:clip
           instead of reaching the page. max-width:100% keeps it from ever exceeding the row.
           Normal-zoom layout is unchanged - nothing reaches this floor there. */
        .logo-nav{display:flex;align-items:center;gap:10px;min-width:0;max-width:100%}
        .nav-dropdown{position:relative;min-width:0}
        /* SOFT NEUTRAL CHIP at rest, not a bare invisible button. It was
           background:none, so the chevron floated with no target - it read as
           decoration rather than a control. A soft #f4f7ee fill with a #e3ecc9
           hairline gives it a visible, tappable chip while staying quieter than the
           lime hover state below it. Hover/focus/expanded still brighten to the lime
           tint, so the interaction feedback is unchanged. */
        .nav-trigger{min-width:46px;min-height:46px;background:var(--public-menu-trigger);border:0;border-radius:10px;cursor:pointer;padding:8px;display:flex;align-items:center;justify-content:center;
          transition:background-color .18s ease} :global([data-wcs="components-header"].nav-trigger){min-width:46px;min-height:46px;background:var(--public-menu-trigger);border:0;border-radius:10px;cursor:pointer;padding:8px;display:flex;align-items:center;justify-content:center;
          transition:background-color .18s ease}
        /* THE HOVER STATE INVERTS NOW, because the old one was not a state change at all.
           rgba(209,244,112,.22) over the white header composites to rgb(245,253,224), which
           measures 1.032:1 against this chip's own #f4f7ee - an RGB move of 15 out of a possible
           441. That is not a hover effect, it is a rounding error, and it is why the owner
           reported the menu icon as having none.

           WHY IT CANNOT SIMPLY BE MORE LIME. Lime is a LIGHT colour, so no lime fill can carry a
           state change on a near-white chip. Measured against #f4f7ee:
             rgba(209,244,112,.22)   1.03:1   (move 15)    <- what shipped
             solid #d1f470           1.15:1   (move 131)
             #1a3a2a                11.52:1  (move 349)
           Only an inversion produces a luminance step. Solid lime is a hue move: fine for most
           people, close to nothing for anyone with reduced colour discrimination.

           AND WHY NOT RECOLOUR THE CHEVRON ALONE, which was the narrower reading. On a chip this
           pale the glyph can only go to a colour that clears 3:1 on it - lime 1.15:1, amber
           1.88:1 and green 2.94:1 all fail, leaving blue 4.77:1, purple 4.35:1 or red 4.46:1.
           None of those mean anything in this palette and red reads as an error on a menu button,
           so a glyph-only colour change would have had to invent a hue. Inverting the chip lets
           the pairing that already exists - lime on dark green - do the work.

           The chip's resting border also firms up from #e3ecc9 (1.23:1 on white) to #cfe0a6, so
           the control reads as a button before it is touched; the fill is unchanged at 1.08:1,
           which is deliberate - this is chrome beside a wordmark, not a call to action.

           This icon-only iteration did not change the panel. The separate lime top border
           and rounded corners requested later live on .nav-menu below. */
        /* ROUND TWO: LIME FILL WITH A DARK EDGE, not a solid dark-green block.
           The inversion above was correct about the measurement and wrong about the mass. The
           owner's words on the shipped result were "on select too much green": filling all
           2116px² of a 46x46 chip with #1a3a2a makes the control the heaviest thing in a header
           whose other elements are a wordmark and text.

           Everything round one measured still holds and is why this is not a return to a tint.
           Against the #f4f7ee rest fill: rgba(209,244,112,.22) is 1.03:1 (RGB move 21/441) and
           solid #d1f470 is 1.15:1. A lime FILL cannot carry the state on its own.

           So the state is carried by the EDGE instead, and the fill is free to be lime - which is
           what "on" looks like everywhere else on this site. #1a3a2a against the resting #cfe0a6
           border measures 8.84:1, and it goes to 2px so the edge has weight to match the brighter
           fill. Three independent signals now say "open": the border darkens, the fill brightens,
           and the chevron rotates 45deg -> 225deg. Round one's objection to a hue-only move was
           that it says nothing to a visitor with reduced colour discrimination; a 8.84:1 edge and
           a rotation both survive that.

           Dark area drops from 2116px² to 352px², 16.6% of what shipped. The five options and
           their computed numbers are in docs/menu-icon-options.md, rendered by
           tools/browser/menuiconshots.js - this is G4.

           border-width IS transitioned. Without it the 1px -> 2px step snaps while the colours
           glide, which reads as two events. box-sizing is border-box (measured, not assumed:
           computed 46x46 outer at rest, hover and open), so the thicker border changes nothing
           outside the chip - the header stays 108px and the chip stays at x=210.34. */
        /* Match the Cart's deliberate strong lime hover; the menu's resting,
           focus and expanded treatments remain independently owned. */
        @media (hover:hover) and (pointer:fine){
          .nav-trigger:hover{background:var(--public-brand-lime);border-radius:var(--public-hover-radius)} :global([data-wcs="components-header"].nav-trigger:hover){background:var(--public-brand-lime);border-radius:var(--public-hover-radius)}
        }
        .nav-trigger:focus-visible,.nav-trigger[aria-expanded='true']{
          background:var(--public-brand-lime);outline:none;
        } :global([data-wcs="components-header"].nav-trigger:focus-visible), :global([data-wcs="components-header"].nav-trigger[aria-expanded='true']){
          background:var(--public-brand-lime);outline:none;
        }
        /* A TWO-TONE RING, because this control inverts on focus and a single-colour ring
           cannot work against both of its states.
           The ring was rgba(26,58,42,.2), which composites to rgb(200,209,199) over the
           header and measures 1.44:1 against it - under the 3:1 WCAG 1.4.11 asks of a focus
           indicator. Note the rule above also sets outline:none, so that faint shadow was
           the only ring present.
           Going opaque #1a3a2a alone does not fix it either: the :focus-visible rule above
           fills this chip with #1a3a2a, so a dark green ring drawn tight against a dark
           green chip has no edge at all - it just reads as a slightly bigger chip.
           So: a 2px white spacer first, then 3px of opaque #1a3a2a outside it. The white
           separates the ring from the inverted chip, and the dark green measures 12.48:1
           against the white header behind it. The same pair works if the chip is ever
           returned to its pale resting fill, which is what makes it the durable answer.
           The chip's own inversion still carries the state; this makes the ring carry it
           too, rather than relying on a colour change a low-vision visitor may not catch. */
        .nav-trigger:focus-visible{box-shadow:0 0 0 2px #fff,0 0 0 5px var(--public-brand-green)} :global([data-wcs="components-header"].nav-trigger:focus-visible){box-shadow:0 0 0 2px #fff,0 0 0 5px var(--public-brand-green)}
        /* THE CHEVRON NO LONGER CHANGES COLOUR, and that is the simplification the lime fill
           buys. It had to flip to lime because the chip went dark underneath it; on a lime chip
           #1a3a2a measures 10.04:1, so the same dark glyph works in both states and there is one
           less thing moving. The rule that used to flip it to #d1f470 is gone rather than
           neutralised - a rule that sets a colour to the colour it already has is a thing the
           next reader has to work out. */
        /* 3px STROKES AND FULL OPACITY, because the previous "chunkier" change never rendered.
           The comment here used to say the strokes went from 2px to 2.5px so the arrow would stop
           reading as a hairline. MEASURED on the built page at devicePixelRatio 1:
           getComputedStyle(.nav-arrow).borderRightWidth was **2px**. A 2.5px border is rounded
           down to 2px on a 1x display, so the thickening existed only in the stylesheet and the
           glyph was still exactly the hairline it was meant to stop being. That is the likeliest
           reading of the owner's "menu icon is looking dull", and it is why this goes to a whole
           3px rather than nudging the fraction again - 3px cannot be rounded away.

           opacity:.85 is also gone. It was there to soften a dark glyph on a light ground, but it
           was softening the one element that carries the meaning; at full strength the chevron is
           11.52:1 on the resting chip and 10.04:1 on the lime one.

           NO LINES HERE, deliberately: a three-line burger was mocked in round one
           (docs/menu-mock/a4-three-lines.png) and the owner kept the chevron. */
        /* The arrow dips twice on arrival, and again on hover, focus or tap. */
        @media(prefers-reduced-motion:no-preference){
          .nav-trigger{animation:nav-arrow-dip .9s ease-in-out .7s 1}
          .nav-trigger:hover .nav-trigger-icon,.nav-trigger:focus-visible .nav-trigger-icon,.nav-trigger:active .nav-trigger-icon{animation:nav-arrow-dip .9s ease-in-out 1}
        }
        @keyframes nav-arrow-dip{25%,65%{translate:0 5px}45%,85%{translate:0 0}}
        .nav-trigger-icon{margin:0;fill:var(--public-nav-arrow);transform:rotate(0deg);transition:transform var(--public-form-motion)}
        .nav-trigger[aria-expanded='true'] .nav-trigger-icon{transform:rotate(180deg)} :global([data-wcs="components-header"].nav-trigger[aria-expanded='true']) .nav-trigger-icon{transform:rotate(180deg)}

        /* MEGA PANEL. The shared geometry function anchors a maximum 760px
           panel to the trigger when space allows, mirrors RTL, and clamps it
           within the visible viewport on all routes. Use physical coordinates
           deliberately: the geometry already accounts for RTL and safe areas.
           The popup owns vertical scrolling and never widens the document. */
        .nav-menu{position:fixed;top:var(--nav-panel-top,100px);left:var(--nav-panel-left,16px);right:auto;z-index:1002;width:var(--nav-panel-width,min(760px,calc(100vw - 32px)));max-height:var(--nav-panel-max-height,calc(100vh - 120px));box-sizing:border-box;min-width:0;display:flex;flex-direction:column;overflow-y:auto;overflow-x:hidden;overscroll-behavior-y:contain;overflow-anchor:none;scroll-padding-block:8px;-webkit-overflow-scrolling:touch;touch-action:pan-y;background:#fcfdfb;border:1px solid var(--public-hairline);border-top:4px solid var(--public-brand-lime);border-radius:24px;padding:14px;visibility:hidden;content-visibility:hidden;transform:translateY(4px);transition:transform var(--public-form-motion),visibility 0s;box-shadow:0 8px 28px rgba(0,0,0,.10)}
        .nav-menu.open{visibility:visible;content-visibility:visible;transform:translateY(0);transition:transform var(--public-form-motion),visibility 0s;animation:nav-panel-enter .25s cubic-bezier(.2,.8,.2,1) both}
        .nav-menu.closing{visibility:visible;content-visibility:visible;pointer-events:none;animation:nav-panel-exit .18s ease both}
        @keyframes nav-panel-enter{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}
        @keyframes nav-panel-exit{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-5px)}}

        /* Owner-approved shared lime search: the header is stationary while the
           actual results/catalogue body scrolls. At extreme keyboard or zoom
           heights the outer panel can also scroll, so no control becomes trapped.
           The common data-public-search-field skin owns surface, perimeter,
           microphone, focus and clear states; do not add a local underline. */
        .nav-search-header{position:relative;flex:0 0 auto;min-width:0;padding-block-end:10px;margin-block-end:10px;border-block-end:0}
        .nav-search-header::after{
          content:"";position:absolute;inset-inline:0;inset-block-end:0;height:1px;
          background:var(--public-hairline);transform-origin:left center;pointer-events:none
        }
        .nav-search-header:dir(rtl)::after{transform-origin:right center}
        .nav-search-header:focus-within::after{background:var(--public-brand-lime)}
        @media(prefers-reduced-motion:no-preference){
          .nav-menu.open .nav-search-header::after{animation:nav-search-draw .65s ease-out;transition:background-color .2s ease}
          @keyframes nav-search-draw{from{transform:scaleX(0);background-color:var(--public-brand-lime)}65%{transform:scaleX(1);background-color:var(--public-brand-lime)}to{transform:scaleX(1)}}
        }
        .nav-search-field{min-width:0;margin:0}
        .nav-search{width:0;flex:1 1 96px;min-width:0;margin:0;min-height:var(--public-search-compact-height);box-sizing:border-box;border:0;border-radius:var(--public-search-field-radius);background:transparent;padding-block:0;padding-inline:10px 2px;font-size:var(--public-menu-search-size);font-weight:400;line-height:1.3;color:var(--public-body);font-family:inherit}
        .nav-search::-webkit-search-cancel-button,.nav-search::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .nav-search::-ms-clear{display:none}
        .nav-search::placeholder{color:var(--public-muted)}
        .nav-content{flex:1 1 auto;min-width:0;min-height:64px;overflow-y:auto;overflow-x:hidden;overflow-anchor:none;scroll-padding-block:8px;overscroll-behavior-y:auto;-webkit-overflow-scrolling:touch}

        /* Three equal columns with minmax(0,1fr) rather than 1fr: a bare 1fr uses
           min-content as its floor, so "Request Amendment" would force its column
           wider than a third and push the others narrow. */
        .nav-cols{display:grid;grid-template-columns:repeat(var(--nav-columns,3),minmax(0,1fr));gap:8px 20px;align-items:start}
        .nav-col{display:flex;flex-direction:column;gap:10px;min-width:0}
        .nav-dropdown[data-nav-columns='2'] .nav-col:first-child{grid-row:span 2}
        .nav-menu.open .nav-col{animation:nav-column-enter .25s ease both}
        .nav-menu.open .nav-col:nth-child(2){animation-delay:35ms}
        .nav-menu.open .nav-col:nth-child(3){animation-delay:70ms}
        @keyframes nav-column-enter{from{opacity:0}to{opacity:1}}
        /* Compact search results are a separate presentation from the full navigation.
           Preserve ranked groups, accessible names and real current-page state. */
        .nav-results{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:4px;background:var(--public-search-result-surface)}
        .nav-results[data-compact='true']{gap:2px}
        .nav-result-group{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;min-width:0}
        .nav-result-group-heading{margin:4px 10px;font:var(--public-body-weight) var(--public-supporting-size)/var(--public-body-leading) var(--font-sans);color:var(--public-muted);overflow-wrap:anywhere}
        .nav-results[data-compact='true'] .nav-result-group-heading{display:none}
        .nav-results .nav-item,.nav-results :global([data-wcs="components-header"].nav-item){height:auto;max-height:none;min-height:var(--public-picker-option-height)}
        .nav-result-title,.nav-result-family{min-width:0;white-space:normal;overflow-wrap:anywhere}
        .nav-result-family{text-align:start}
        .nav-results .nav-item::before,.nav-results .nav-item::after{display:none} .nav-results :global([data-wcs="components-header"].nav-item)::before, .nav-results :global([data-wcs="components-header"].nav-item)::after{display:none}
        @media(forced-colors:none){
          .nav-results :global(.public-search-match){background:transparent;font-weight:inherit}
          .nav-search-field > .nav-search:focus-visible{box-shadow:none!important;outline:0 none!important;background-image:linear-gradient(var(--public-brand-green),var(--public-brand-green));background-size:24px 2px;background-position:10px calc(100% - 3px);background-repeat:no-repeat}
          :global([dir='rtl']) .nav-search-field > .nav-search:focus-visible{background-position:calc(100% - 10px) calc(100% - 3px)}
        }

        /* 12px/500 muted, matching the language panel's group label. A heading over
           menu items must read as a category and not as a disabled item, which is why
           it is well below the 19px the items themselves use. */
        .nav-group{display:flex;flex-direction:column}
        /* Section labels read as headers, not as faint disabled rows. They were
           rgba(0,0,0,.42) grey, weight 500, text-transform:none - so "Products",
           "Legal Stuff" etc. blended into the item names below them. Now #1a3a2a
           (the brand's deep green, NOT the grassy #3da35a a first pass used - that
           bright green clashed with the palette), weight 700, UPPERCASE, with a
           touch more tracking so the caps stay legible. */
        .nav-group-label{display:flex;align-items:center;gap:9px;min-height:var(--tap-min);box-sizing:border-box;padding:6px 12px;font-family:inherit;font-size:max(var(--public-nav-heading-size),var(--public-phone-text-floor));font-weight:var(--public-nav-heading-weight);line-height:var(--public-nav-heading-leading);letter-spacing:.025em;color:var(--public-brand-green);text-transform:uppercase}
        .nav-group-label span{min-width:0;overflow-wrap:anywhere}
        :global([data-wcs="components-header"].nav-category-disclosure){display:flex;align-items:center;gap:9px;min-height:44px;box-sizing:border-box;padding:6px 12px;font-family:inherit;font-size:max(var(--public-nav-heading-size),var(--public-phone-text-floor));font-weight:var(--public-nav-heading-weight);line-height:var(--public-nav-heading-leading);letter-spacing:.025em;color:var(--public-brand-green);text-transform:uppercase;width:100%;border:0;background:var(--public-nav-hover);border-radius:var(--public-nav-radius);text-align:start;cursor:pointer;transition:background-color .15s ease,transform .1s ease}
        :global([data-wcs="components-header"].nav-category-disclosure) span{flex:1;min-width:0;overflow-wrap:anywhere}
        :global([data-wcs="components-header"].nav-category-disclosure:focus-visible){outline:var(--public-focus-outline);outline-offset:var(--public-menu-focus-gap)}
        :global([data-wcs="components-header"].nav-category-disclosure[aria-expanded='true']) .nav-row-chevron{transform:rotate(90deg)}
        :global([dir='rtl']) :global([data-wcs="components-header"].nav-category-disclosure[aria-expanded='false']) .nav-row-chevron{transform:scaleX(-1)}
        :global([data-wcs="components-header"].nav-category-disclosure:active){transform:scale(.985)}
        .nav-category-panel[data-expanded='true']{overflow:visible}
        @media(max-width:340px){:global([data-wcs="components-header"].nav-category-disclosure){padding-inline:10px;gap:7px}}
        .nav-dropdown[data-nav-tight='true'] :global([data-wcs="components-header"].nav-category-disclosure){padding-inline:4px;gap:4px}
        @media(prefers-reduced-motion:reduce){:global([data-wcs="components-header"].nav-category-disclosure){transition:none}:global([data-wcs="components-header"].nav-category-disclosure:active){transform:none}}
        /* Shared menu icon footprint, from section headings to child and search rows.
           The measured crops give each glyph approximately 22px of visible extent
           within its 24px slot, regardless of original SVG padding or units. */
        .nav-section-icon,.nav-row-icon,.nav-sub-icon,.nav-row-chevron,.nav-trigger-icon{display:block;width:var(--public-nav-icon-size);height:var(--public-nav-icon-size);flex:0 0 var(--public-nav-icon-size)}
        .nav-section-icon,.nav-row-icon,.nav-sub-icon,.nav-row-chevron{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
        .nav-section-icon path,.nav-row-icon path,.nav-sub-icon path,.nav-row-chevron path{vector-effect:non-scaling-stroke}
        .nav-section-icon-material,.nav-row-icon-material{fill:currentColor;stroke:none}
        .nav-row-icon.nav-row-icon-material.nav-row-icon-bold{stroke:currentColor;stroke-width:.8}
        .nav-sub-icon{color:var(--public-nav-arrow)}
        .nav-sub-icon .nav-sub-dots{fill:currentColor;stroke:none}
        :global([dir='rtl']) .nav-sub-icon{transform:scaleX(-1)}

        /* PRODUCTS SCROLL. The catalogue is meant to reach 100+ entries, so Products
           keeps its own capped rail on desktop AND mobile. Desktop shows seven 46px rows;
           mobile shows seven 52px rows. On mobile the vertical scroll chain stays AUTO so a
           swipe can continue into the main menu after the Products rail reaches its end. */
        .nav-group-products{min-height:0}
        /* The heading stays PINNED above its own scrolling list. Sticky against the
           scroll container's top; the #fcfdfb backer stops list rows showing through the
           label as they pass under it. z-index clears the rows. */
        .nav-group-products .nav-group-label{position:sticky;top:0;z-index:2;background:#fcfdfb}
        .nav-products-scroll{
          /* Native continuous scrolling avoids re-snapping to a different row
             when an accordion changes the scrollable content height. */
          scroll-snap-type:none;
          overflow-anchor:none;
          scroll-padding-block-end:4px;
          /* Seven desktop rows. Mobile overrides only the row-height-derived ceiling
             (7 x 52px = 364px); the same overflow rail and continuation cue stay active. */
          max-height:min(322px,var(--nav-products-fit-height,322px));
          overflow-y:auto;
          -webkit-overflow-scrolling:touch;
          /* Contain the scroll chain so flicking the product list to its end does not
             then scroll the page behind the menu. */
          overscroll-behavior:contain;
          /* FULL COLUMN WIDTH so the lime scrollbar aligns with the right edge of the
             Home tab above it, plus a FAINT LIME TINT BOX so the bar reads as anchored to
             this list rather than floating in the empty space right of the short product
             names. The product labels are much narrower than the column, so a bare
             full-width bar looked detached; the tint (rgba(209,244,112,.08)) and the 10px
             radius give the scroll area a subtle surface the bar belongs to. This is the
             one place a background is used - it earns it because this is the only
             scrolling group; the static columns stay plain. */
          width:100%;
          padding:4px 8px 4px 0;
          background:rgba(209,244,112,.08);
          border-radius:10px;
          /* scrollbar-width STAYS and the colour does NOT. Gecko does not inherit
             scrollbar-width and the canonical block in src/styles/inner-ux.css declares it on
             html only, so dropping this line hands Firefox a system-default gutter inside the
             nav group. A LIME-THEMED SCROLLBAR WAS DELETED HERE: the Gecko half
             (scrollbar-color, a lime thumb on a transparent track) and the Blink half (four
             .nav-products-scroll::-webkit-scrollbar* rules, lime thumb, darker-lime hover,
             8px wide). A lime thumb is 1.18:1 on its own track, far under the 3:1 WCAG 1.4.11
             asks of a control boundary, and this nav mounts on every public page. The brand
             shows in the TRACK; the thumb is the --scrollbar-thumb token. Do not restore
             either half - src/test/ScrollbarDeclarations.test.ts pins the file set. */
          scrollbar-width:thin;
        }
        /* V6 shared secondary action. Only the rail placement and original
           downward navigation glyph belong here; the foundation owns geometry,
           typography, circular glyph surface, hover and focus. */
        .nav-products-cue-row{display:flex;align-items:center;flex-shrink:0;min-height:var(--public-form-control-height);margin-top:6px;box-sizing:border-box;min-width:0;position:sticky;bottom:0;z-index:3;background:#fcfdfb}
        .nav-products-cue-row.is-hidden{display:none}
        .nav-products-more{width:100%} :global([data-wcs="components-header"].nav-products-more){width:100%}
        .nav-products-more-label{min-width:0;overflow-wrap:anywhere;text-align:start}
        .nav-products-more-icon{display:block;fill:var(--public-nav-arrow);stroke:none;transform:rotate(90deg)}
        @media(forced-colors:active){.nav-products-more-icon{fill:ButtonText}}
        /* The Customer service heading is a link, so it needs an affordance the plain
           headings do not have - without one it looks like the same inert label. */
        .nav-group-link{color:var(--public-brand-green);text-decoration:none;border-radius:8px}
        /* Split, same reason as .lgd-toc-link: this was one rule giving hover and
           focus-visible the same lime tint plus outline:none, so a keyboard user's only
           focus cue was a tint that composites to rgb(245,253,224) over white. The tint is
           a pointer affordance on hover; focus needs a ring that measures 3:1, and opaque
           #1a3a2a on the panel is 12.48:1. */
        .nav-group-link:hover{background:var(--public-hover-surface);border-radius:var(--public-hover-radius)}
        .nav-group-link:focus-visible{background:var(--public-lime-tint);outline:var(--public-focus-outline);outline-offset:var(--public-menu-focus-gap)}
        .nav-empty{margin:0;padding:10px 12px 12px;font-size:max(14px,var(--public-phone-text-floor));color:var(--public-muted)}
        .nav-search-status{margin:4px 8px 0;padding:6px 0;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-muted);border-block-start:1px solid var(--public-hairline)}

        /* 15px/46px was undersized against a 108px header and a 24px brand lockup,
           and it sat below the 16-17px the global .nav-item rules use for the same
           control elsewhere. 19px puts the type-to-row ratio at ~2.8, near the
           2.5-ish a notion-style menu sits at, and keeps a deliberate step down from
           the 24px brand lockup instead of near-matching it.
           Nothing global was fighting this: the styled-jsx rule carries a jsx class,
           so it beats Layout.css's plain .nav-item on specificity, and
           inner-pages.css's .layout .nav-item block is empty and out of scope for the
           public header anyway.
           The row is 46px here, not the 54px of the old single column: three columns
           of 19px rows at 54px made the panel taller than the Customer service list needs,
           and 46px still clears the 44px minimum touch target. */
        /* position:relative so the divider hairline and the animated sweep (::after /
           ::before below) can be absolutely positioned within each row. */
        .nav-item{position:relative;display:flex;align-items:center;gap:9px;min-height:var(--public-menu-row-height);padding:0 12px;font-family:inherit;font-size:var(--public-menu-row-size);font-weight:600;text-transform:none;letter-spacing:normal;color:var(--public-brand-green);text-decoration:none;border-radius:var(--public-nav-radius)} :global([data-wcs="components-header"].nav-item){position:relative;display:flex;align-items:center;gap:9px;min-height:var(--public-menu-row-height);padding:0 12px;font-family:inherit;font-size:var(--public-menu-row-size);font-weight:600;text-transform:none;letter-spacing:normal;color:var(--public-brand-green);text-decoration:none;border-radius:var(--public-nav-radius)}
        .nav-row-chevron{margin-inline-start:auto;fill:var(--public-nav-arrow);stroke:none;transition:transform .22s ease}
        .nav-item,.nav-category-disclosure{transition:background-color .15s ease,transform .1s ease}
        .nav-item:active,.nav-category-disclosure:active{transform:scale(.985)}
        :global([data-wcs="components-header"].nav-item){transition:background-color .15s ease,transform .1s ease}
        :global([data-wcs="components-header"].nav-item:active){transform:scale(.985)}
        .nav-item-label{flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.25;padding-block:5px}
        /* ACTIVE AND HOVER MUST READ AS DIFFERENT STATES. They were both the same
           rgba(209,244,112,.22) pale tint, so the current page ("you are here") looked
           identical to whatever row the mouse was over - you could not tell which page
           you were on. Hover/focus is now a stronger-but-still-transparent tint (.38);
           the active row is SOLID #d1f470 with #0f2a1d type, which is the palette's
           own-surface treatment (.msg.sent, .tab.active) and unmistakably marks the
           current page. */
        /* Split, same reason. .38 is a stronger tint than the .22 above but still only
           reaches rgb(238,251,201) over white - darker than nothing, nowhere near 3:1, and
           outline:none removed the fallback. Tint on hover, opaque ring on focus. */
        .nav-item:not(.active):hover{background:var(--public-nav-hover)} :global([data-wcs="components-header"].nav-item:not(.active):hover){background:var(--public-nav-hover)}
        .nav-item:focus-visible{outline:var(--public-focus-outline);outline-offset:var(--public-menu-focus-gap)} :global([data-wcs="components-header"].nav-item:focus-visible){outline:var(--public-focus-outline);outline-offset:var(--public-menu-focus-gap)}.nav-item:not(.active):focus-visible{background:var(--public-nav-hover)} :global([data-wcs="components-header"].nav-item:not(.active):focus-visible){background:var(--public-nav-hover)}
        .nav-item.active{font-weight:800;background:var(--public-brand-lime);color:var(--public-nav-active-ink)} :global([data-wcs="components-header"].nav-item.active){font-weight:800;background:var(--public-brand-lime);color:var(--public-nav-active-ink)}
        /* DIVIDER LINE AFTER EACH ROW + a lime SWEEP on hover.
           ::after is the faint resting hairline (#f1f3ec - deliberately very light, so it
           separates rows without drawing attention). ::before is the lime accent that
           SWEEPS in on hover: scaleX(0)->(1) from the left, 0.2s, so a thin lime line
           draws left-to-right under the row. Inset 12px each side to line up with the row
           padding. Reduced-motion users get the end state with no transition. */
        /* inset-inline:12px collapses the symmetric pair. The ::before underline reveal grows
           with scaleX from transform-origin, which has no logical keyword, so the rtl case is
           stated explicitly - otherwise the underline would wipe in from the end of the line
           a right-to-left reader finishes on, reading as a retreat rather than a reveal. */
        .nav-item::after{content:'';position:absolute;inset-inline:12px;bottom:0;height:1px;background:linear-gradient(90deg,transparent 0,#e5eadc 12%,#e5eadc 88%,transparent 100%)} :global([data-wcs="components-header"].nav-item)::after{content:'';position:absolute;inset-inline:12px;bottom:0;height:1px;background:linear-gradient(90deg,transparent 0,#e5eadc 12%,#e5eadc 88%,transparent 100%)}
        .nav-item::before{content:'';position:absolute;inset-inline:12px;bottom:0;height:2px;background:var(--public-brand-lime);opacity:0;transform:scaleX(.16);transform-origin:left center;transition:transform .22s cubic-bezier(.16,1,.3,1),opacity .14s ease} :global([data-wcs="components-header"].nav-item)::before{content:'';position:absolute;inset-inline:12px;bottom:0;height:2px;background:var(--public-brand-lime);opacity:0;transform:scaleX(.16);transform-origin:left center;transition:transform .22s cubic-bezier(.16,1,.3,1),opacity .14s ease}
        :global([dir='rtl']) .nav-item::before{transform-origin:right center} :global([dir='rtl']) :global([data-wcs="components-header"].nav-item)::before{transform-origin:right center}
        /* The desktop panel hangs off its trigger, so under rtl it has to hang off the other
           edge. Paired with the --nav-menu-inset base rule above. */
        /* The geometry function already mirrors the anchor in RTL. */
        .nav-item:not(.active):hover::before,.nav-item:not(.active):focus-visible::before{opacity:1;transform:scaleX(1)} :global([data-wcs="components-header"].nav-item:not(.active):hover)::before, :global([data-wcs="components-header"].nav-item:not(.active):focus-visible)::before{opacity:1;transform:scaleX(1)}
        /* The last row in a group has nothing after it, so no divider. */
        .nav-group > .nav-item:last-child::after,.nav-tree-item:last-child > .nav-item:last-child::after{display:none} .nav-group > :global([data-wcs="components-header"].nav-item:last-child)::after, .nav-tree-item:last-child > :global([data-wcs="components-header"].nav-item:last-child)::after{display:none}
        @media(prefers-reduced-motion:reduce){.nav-item::before{transition:none} :global([data-wcs="components-header"].nav-item::before){transition:none}}
        /* Family children use the exact same 19px/600 navigation typography as their
           parent. Hierarchy is expressed by grouping and indentation, never smaller text. */
        .nav-tree-item.has-children + .nav-tree-item{margin-top:6px}
         .nav-family-label{box-sizing:border-box;width:100%;border:0;background:none;font-family:inherit;text-align:start;cursor:pointer} :global([data-wcs="components-header"].nav-family-label){box-sizing:border-box;width:100%;border:0;background:none;font-family:inherit;text-align:start;cursor:pointer}
        .nav-family-label[aria-expanded='true'] .nav-row-chevron,.nav-section-toggle[aria-expanded='true'] .nav-row-chevron{transform:rotate(90deg)} :global([data-wcs="components-header"].nav-family-label[aria-expanded='true']) .nav-row-chevron, :global([data-wcs="components-header"].nav-section-toggle[aria-expanded='true']) .nav-row-chevron{transform:rotate(90deg)}
        :global([dir='rtl']) .nav-family-label:not([aria-expanded='true']) .nav-row-chevron,:global([dir='rtl']) .nav-section-toggle:not([aria-expanded='true']) .nav-row-chevron{transform:scaleX(-1)} :global([dir='rtl']) :global([data-wcs="components-header"].nav-family-label:not([aria-expanded='true'])) .nav-row-chevron, :global([dir='rtl']) :global([data-wcs="components-header"].nav-section-toggle:not([aria-expanded='true'])) .nav-row-chevron{transform:scaleX(-1)}
        .nav-family-children[hidden],.nav-section-children[hidden]{display:none}
        /* Products-only accordion: the existing arrows and rows retain their exact styling.
           Inert blocks interaction immediately, even while the closing panel is animated. */
        .nav-product-panel{display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;transition:grid-template-rows .28s cubic-bezier(.2,.75,.25,1),opacity .2s ease,visibility 0s linear .28s}
        .nav-product-panel[data-expanded='true']{grid-template-rows:1fr;opacity:1;visibility:visible;transition:grid-template-rows .28s cubic-bezier(.2,.75,.25,1),opacity .2s ease,visibility 0s}
        .nav-product-panel-inner{min-height:0;overflow:hidden}
        .nav-group-products :global(.nav-row-chevron){transition:transform .28s cubic-bezier(.2,.75,.25,1)}
        @media(prefers-reduced-motion:reduce){.nav-product-panel,.nav-product-panel[data-expanded='true'],.nav-group-products :global(.nav-row-chevron){transition:none}}
        .nav-section-toggle{width:100%;box-sizing:border-box;background:none;border:0;border-radius:var(--public-nav-radius);font-family:inherit;text-align:start;cursor:pointer} :global([data-wcs="components-header"].nav-section-toggle){width:100%;box-sizing:border-box;background:none;border:0;border-radius:var(--public-nav-radius);font-family:inherit;text-align:start;cursor:pointer}
        .nav-section-toggle span{flex:1;min-width:0;overflow-wrap:anywhere} :global([data-wcs="components-header"].nav-section-toggle) span{flex:1;min-width:0;overflow-wrap:anywhere}
        .nav-section-toggle:not(.active):hover{background:var(--public-nav-hover)} :global([data-wcs="components-header"].nav-section-toggle:not(.active):hover){background:var(--public-nav-hover)}
        .nav-section-toggle:focus-visible{outline:var(--public-focus-outline);outline-offset:var(--public-menu-focus-gap)} :global([data-wcs="components-header"].nav-section-toggle:focus-visible){outline:var(--public-focus-outline);outline-offset:var(--public-menu-focus-gap)}
        .nav-empty{grid-column:1/-1}.nav-empty p{margin:0 0 8px}
        .nav-child{font-size:var(--public-menu-row-size);font-weight:600;min-height:var(--public-menu-row-height);padding-inline-start:24px;gap:8px}

        /* The panel breaks to fewer columns before the columns get too narrow to hold
           "Request Amendment" on one line. Measured rather than guessed: at 19px/17px
           the widest label needs ~210px of row, so three columns stop fitting inside
           the 1252px measure once the viewport is under ~820px. */
        @media(vertical-viewport-segments:2){
          .hdr-in{
            --menu-pane-top-0:env(viewport-segment-top 0 0);
            --menu-pane-height-0:env(viewport-segment-height 0 0);
            --menu-pane-top-1:env(viewport-segment-top 0 1);
            --menu-pane-height-1:env(viewport-segment-height 0 1);
          }
        }
        @media(horizontal-viewport-segments:2){
          .hdr-in{
            --home-menu-pane-left-0:env(viewport-segment-left 0 0);
            --home-menu-pane-width-0:env(viewport-segment-width 0 0);
            --home-menu-pane-left-1:env(viewport-segment-left 1 0);
            --home-menu-pane-width-1:env(viewport-segment-width 1 0);
          }
        }
        @media(max-width:1024px){.nav-cols{grid-template-columns:repeat(var(--nav-columns,2),minmax(0,1fr))}}
        /* NOTE: .hdr-in must stay the first rule inside this media query - Header.test
           asserts the literal string "@media(max-width:767px){.hdr-in{height:96px".
           Below 768px the panel is a single scrolling column pinned to the viewport
           with a 16px gutter, sitting just under the 96px mobile header. max-height
           plus overflow-y is what stops twelve rows running off the bottom of a
           phone - the old six-item dropdown never needed it. */
        /* The mobile panel spans the viewport, so it sets BOTH insets rather than the
           variable - symmetric, therefore direction-neutral, therefore no rtl override
           needed. It still has to beat the base rule's compiled :lang() selector, which the
           extra .hdr-in ancestor class does. */
        @media(max-width:767px){.hdr-in{height:96px;padding:14px 16px}.logo-nav{gap:8px}.nav-cols{grid-template-columns:repeat(var(--nav-columns,1),minmax(0,1fr))}.nav-item,.nav-child{min-height:var(--public-menu-row-height)} :global([data-wcs="components-header"].nav-item){min-height:var(--public-menu-row-height)}.nav-products-scroll{max-height:min(364px,var(--nav-products-fit-height,364px));overflow-y:auto;overscroll-behavior:auto}.nav-products-cue-row{margin-top:4px}}

        /* ROOM FOR THE SHOPPING BAG ON THE NARROWEST DEVICE THAT SHIPS, derived rather than
           nudged. Measured on the built header at 280px (Galaxy Fold, folded) before the bag
           existed: the 16px gutter leaves a 248px content box, and .logo-nav occupies 212.8px of
           it, so 35.2px remained - 8.8px short of the 44px tap target devicecheck.js enforces on
           every header control.
           10px of gutter returns 12px and a 6px .logo-nav gap returns 2px, giving 49.2px: a 44px
           chip with 5.2px of air beside the menu trigger. Neither height moves, and the trigger
           stays 46x46 at border-box - both re-measured after this change.
           340px is RotatingHero's own narrow rung, reused so the site has one narrow breakpoint
           rather than a new one invented for the header. 344px (Z Fold cover) is above it and
           keeps the full 16px gutter, which is why the ceiling is 340 and not 360.
           padding-inline is symmetric, so Lightning CSS emits a plain left/right pair with no
           :lang() specificity class - it cannot out-specify the 767px rule above it, which is the
           trap documented on .nav-menu. */
        @media(max-width:340px){
          .hdr-in{padding-inline:10px}
          .logo-nav{gap:6px}
          /* Keep the 24px icon visible on Fold-width screens. Give long labels
             room to wrap instead of hiding their icons or shrinking tap targets. */
          .nav-item,.nav-child{padding-inline:10px;gap:7px} /* Keep the 24px icon visible on Fold-width screens. Give long labels room to wrap instead of hiding their icons or shrinking tap targets. */ :global([data-wcs="components-header"].nav-item){padding-inline:10px;gap:7px} :global([data-wcs="components-header"].nav-item){padding-inline:10px;gap:7px}
          .nav-group-label{padding-inline:10px;gap:7px}
          .nav-child{padding-inline-start:18px}
        }

        /* Promote Home's safe-area treatment to the common header. Body already
           reserves its safe top inset; the fixed header needs its own inset. */
        .hdr .hdr-in{
          padding-left:max(var(--public-page-gutter),var(--safe-left,0px));
          padding-right:max(var(--public-page-gutter),var(--safe-right,0px));
        }
        @media(max-width:767px){
          .hdr .hdr-in{
            padding-left:max(var(--public-mobile-page-gutter),var(--safe-left,0px));
            padding-right:max(var(--public-mobile-page-gutter),var(--safe-right,0px));
          }
        }
        @media(max-width:340px){
          .hdr .hdr-in{padding-left:max(10px,var(--safe-left,0px));padding-right:max(10px,var(--safe-right,0px))}
        }
        /* Extreme zoom/reflow: the search field takes a full row rather than
           sharing 90px of inline padding with its two 44px controls. */
        .nav-dropdown[data-nav-tight='true'] .nav-menu{padding:8px;border-radius:14px}
        .nav-dropdown[data-nav-tight='true'] .nav-search-field{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px}
        .nav-dropdown[data-nav-tight='true'] .nav-search-field .nav-search{flex:0 0 100%;min-width:0;padding-inline:2px}
        .nav-dropdown[data-nav-tight='true'] .nav-search-field :global(.public-search-clear),
        .nav-dropdown[data-nav-tight='true'] .nav-search-field :global(.voice-search-mic){position:static;transform:none;flex:0 0 44px}
        .nav-dropdown[data-nav-tight='true'] .nav-item,
        .nav-dropdown[data-nav-tight='true'] .nav-group-label{padding-inline:4px;gap:4px} .nav-dropdown[data-nav-tight='true'] :global([data-wcs="components-header"].nav-item){padding-inline:4px;gap:4px}
        .nav-dropdown[data-nav-tight='true'] .nav-child{padding-inline-start:8px}
        .nav-dropdown[data-nav-tight='true'] .nav-products-scroll{padding-inline-end:2px}
        .nav-dropdown[data-nav-tight='true'] .nav-empty{padding-inline:4px}
        .nav-item:focus-visible,.nav-group-link:focus-visible,.nav-section-toggle:focus-visible{scroll-margin-block:8px} :global([data-wcs="components-header"].nav-item:focus-visible), :global([data-wcs="components-header"].nav-section-toggle:focus-visible){scroll-margin-block:8px}

        /* One public navigation scale: independent of the current page and route
           style mount order. Keep desktop and extreme zoom typography intact. */
        @media (max-width:767px), (max-width:1024px) and (any-pointer:coarse), (horizontal-viewport-segments:2) {
          .nav-menu .nav-cols{row-gap:4px}
          .nav-menu .nav-col{gap:4px}
        }
        @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
          .nav-menu{--public-mobile-form-font-size:var(--public-menu-search-size);--public-nav-heading-size:17px}
          .nav-menu .nav-empty{font-size:max(var(--public-menu-description-size),var(--public-phone-text-floor))}
          .nav-menu .nav-products-scroll{max-height:min(364px,var(--nav-products-fit-height,364px));overscroll-behavior:auto}
        }
        @media(prefers-reduced-motion:reduce){
          .nav-menu,.nav-menu.open,.nav-menu.closing,.nav-menu.open .nav-col{transition:none;animation:none}
          .nav-trigger-icon,.nav-row-chevron,.nav-item,.nav-category-disclosure{transition:none}
          .nav-item:active,.nav-category-disclosure:active,:global([data-wcs="components-header"].nav-item:active){transform:none}
          :global([data-wcs="components-header"].nav-item){transition:none}
          .nav-products-more{transition:none} :global([data-wcs="components-header"].nav-products-more){transition:none}
        }
      `}</style>
    </header>
  );
};

export default Header;
