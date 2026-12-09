import { PUBLIC_NAV_COLUMNS, type NavLink } from './publicNavigation';
import { orderRequestMenuHref } from './orderRequestSelection';
import { parseRequestSelection, requestHref } from './orderActionRoute';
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

/** Public browsing is not a customer registration requirement. */
export function requiresCustomerMenuAuth ( href: string ): boolean {
  const path = href.split( /[?#]/ )[0].replace( /\/+$/, '' );
  return path === '/orders' || path === '/orders/request' || path === '/checkout';
}

/** Only bare order history: never request, checkout, or a fragment action. */
export function isOrderHistoryDestination ( href: string ): boolean {
  return href === '/orders' || href === '/orders/';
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
  if ( query.getAll( 'menu' ).length !== 1 || query.getAll( 'return' ).length !== 1 || query.get( 'return' ) !== backendReturn ) return null;
  const destination = menuDestination( query.get( 'menu' ) );
  return destination && safeLocalReturnPath( destination.split( /[?#]/ )[0] ) === backendReturn ? destination : null;
}

/** Old Orders menu fragments select the canonical Request page directly. */
export function canonicalMenuDestination ( destination: string ): string {
  const url = new URL( destination, 'https://wecare.digital' );
  const selection = url.pathname === '/orders/' ? parseRequestSelection( url.hash ) : null;
  return selection ? requestHref( selection ) : destination;
}

/**
 * Viewing existing orders needs a verified identity and ownership only. Address and customer
 * information completeness belongs to checkout and to request actions. A destination that
 * selects a request action (appointment, Vault and so on) is not view-only.
 */
export function ordersViewOnly ( destination: string ): boolean {
  const url = new URL( destination, 'https://wecare.digital' );
  return url.pathname.replace( /\/+$/, '' ) === '/orders' && !parseRequestSelection( url.hash );
}

/** Resolve on the current page before navigating. No public page or auth form
 * is opened while an existing customer session is being checked. */
export async function resolveMenuNavigation ( href: string, signIn: string ): Promise<string> {
  const destination = menuDestination( href );
  if ( !destination ) return signIn;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race( [
      ( async () => {
        const { restoreSession, restoreRejectedSession, getSession } = await import( './customerAuth' );
        let session = await restoreSession();
        if ( !session || controller.signal.aborted ) return signIn;
        if ( isOrderHistoryDestination( destination ) && getSession()?.accessToken === session.accessToken ) return destination;
        const { readCustomerProfile, profileFrom } = await import( './customerProfile' );
        let result = await readCustomerProfile( session.accessToken, controller.signal );
        if ( result.kind === 'expired' && !controller.signal.aborted ) {
          session = await restoreRejectedSession( session.accessToken );
          if ( !session || controller.signal.aborted ) return signIn;
          result = await readCustomerProfile( session.accessToken, controller.signal );
        }
        if ( controller.signal.aborted || result.kind !== 'ok' || getSession()?.accessToken !== session.accessToken ) return signIn;
        // Orders viewing: the server just verified this session by answering the profile read,
        // and the Orders page lists only the signed-in customer's own orders.
        if ( ordersViewOnly( destination ) ) return canonicalMenuDestination( destination );
        const profile = profileFrom( result.reply );
        const { checkoutDetailsComplete } = await import( '../components/CheckoutProfile' );
        if ( controller.signal.aborted || getSession()?.accessToken !== session.accessToken ) return signIn;
        return profile?.addressComplete && result.reply.profileComplete !== false && checkoutDetailsComplete( profile )
          ? canonicalMenuDestination( destination ) : signIn;
      } )(),
      new Promise<string>( resolve => { timer = setTimeout( () => { controller.abort(); resolve( signIn ); }, 15000 ); } ),
    ] );
  } catch { return signIn; }
  finally { if ( timer !== undefined ) clearTimeout( timer ); controller.abort(); }
}
