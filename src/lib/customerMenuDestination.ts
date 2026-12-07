import { PUBLIC_NAV_COLUMNS, type NavLink } from './publicNavigation';
import { orderRequestMenuHref } from './orderRequestSelection';
import { safeLocalReturnPath } from './safeReturnPath';

// The menu graph, not arbitrary user-provided URLs, is the return allowlist.
// External destinations and the legal pages stay readable before registration.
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

export function menuAuthHref ( href: string ): string | null {
  const destination = menuDestination( href );
  // Home is always a public landing page, including a menu click.
  if ( !destination || destination === '/' ) return null;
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
