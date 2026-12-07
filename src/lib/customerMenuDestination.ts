import { PUBLIC_NAV_COLUMNS, type NavLink } from './publicNavigation';
import { orderRequestMenuHref } from './orderRequestSelection';
import { safeLocalReturnPath } from './safeReturnPath';

// The menu graph, not arbitrary user-provided URLs, is the return allowlist.
// Public pages never need authentication merely to be read. Keep the original
// exact menu graph for validating legacy links and protected request fragments.
const MENU_DESTINATIONS = new Set<string>();
function add ( link: NavLink ): void {
  if ( link.href && !link.external && /^\/(?!\/)/.test( link.href ) && !/[\\\s\u0000-\u001f]/.test( link.href )
    && ![ '/terms/', '/privacy/' ].includes( link.href ) ) MENU_DESTINATIONS.add( orderRequestMenuHref( link.label, link.href ) );
  link.children?.forEach( add );
}
for ( const column of PUBLIC_NAV_COLUMNS ) for ( const section of column.sections ) {
  if ( section.headingHref ) add( { label: section.heading, href: section.headingHref } );
  section.links.forEach( add );
}

export function menuDestination ( value: string | null ): string | null {
  return value && MENU_DESTINATIONS.has( value ) ? value : null;
}

/** Customer-owned routes keep the session/profile gate; catalogue browsing does not. */
export function requiresCustomerMenuAuth ( destination: string ): boolean {
  return /^\/(?:orders|checkout|vault)(?:\/|$)/.test( destination.split( /[?#]/ )[0] );
}

export function menuAuthHref ( href: string ): string | null {
  const destination = menuDestination( href );
  if ( !destination || !requiresCustomerMenuAuth( destination ) ) return null;
  const backendReturn = safeLocalReturnPath( destination.split( /[?#]/ )[0] );
  return '/auth/?' + new URLSearchParams( { return: backendReturn, menu: destination } ).toString();
}

/** Do not widen the backend's OAuth/website return allowlist. The additional
 * exact menu return is handled only after an authenticated profile read. */
export function verifiedMenuReturn ( query: URLSearchParams, backendReturn: string ): string | null {
  if ( query.getAll( 'menu' ).length !== 1 ) return null;
  const destination = menuDestination( query.get( 'menu' ) );
  return destination && safeLocalReturnPath( destination.split( /[?#]/ )[0] ) === backendReturn ? destination : null;
}

/** Repair old public-menu Auth URLs before any session or profile request.
 * Only the exact original same-site menu destinations and canonical return
 * are allowed; callers must have already excluded OAuth queries. */
export function legacyPublicMenuReturn ( query: URLSearchParams ): string | null {
  if ( query.getAll( 'return' ).length !== 1 ) return null;
  const backendReturn = query.get( 'return' );
  if ( !backendReturn || safeLocalReturnPath( backendReturn ) !== backendReturn ) return null;
  const destination = verifiedMenuReturn( query, backendReturn );
  if ( !destination || requiresCustomerMenuAuth( destination ) ) return null;
  if ( /^\/(?:auth|workspace|ws|admin)(?:\/|$)/.test( destination.split( /[?#]/ )[0] ) ) return null;
  return destination;
}


/** Build a tiny Auth-only, pre-hydration redirect from the existing allowlist.
 * The request supplies only a lookup key, never the redirect target. */
export function legacyPublicMenuRedirectScript (): string {
  const routes: Record<string, string> = {};
  for ( const destination of MENU_DESTINATIONS ) {
    const backendReturn = safeLocalReturnPath( destination.split( /[?#]/ )[0] );
    const query = new URLSearchParams( { return: backendReturn, menu: destination } );
    if ( legacyPublicMenuReturn( query ) === destination ) routes[destination] = backendReturn;
  }
  const fixed = JSON.stringify( routes ).replace( /</g, '\\u003c' );
  return `(function(){var p=new URLSearchParams(location.search),r=${fixed},m=p.get('menu');
if(!/^\\/auth\\/?$/.test(location.pathname)||location.hash||p.getAll('return').length!==1||p.getAll('menu').length!==1)return;
for(var k of p.keys()){if(k!=='return'&&k!=='menu')return;}
if(m&&Object.prototype.hasOwnProperty.call(r,m)&&p.get('return')===r[m])location.replace(m);
})();`;
}
