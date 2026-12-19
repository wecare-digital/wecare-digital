/**
 * Pure helpers for the /elsewhere/activities search (no React, no DOM, no imports), so the
 * documented activity-search rules can be tested directly with node.
 *
 * Supplier text is never injected as HTML. `descriptionBlocks` turns the supplier HTML in
 * `description` into plain-text blocks that React renders as text nodes, which is stricter than
 * sanitising to an allowlist: there is no markup left to attack. (DOMPurify is not a dependency
 * of this repo; adding it would also change the shared node_modules, and nothing on this page
 * needs supplier markup. Revisit if rich formatting is wanted.)
 */

export interface ActivityImage { url: string; order: number }

export interface Activity {
  /** Product identity. Never the per-search `id`, which the Lambda drops. */
  productId: number;
  title?: string;
  description?: string;
  minPrice?: number;
  maxPrice?: number;
  priceCurrency?: string;
  pricingUnit?: string;
  duration?: string;
  durationHours?: number;
  cityName?: string;
  countryName?: string;
  rating?: number;
  numberOfRatings?: number;
  bestseller?: boolean;
  instantConfirmation?: boolean;
  skipTheLine?: boolean;
  isCancellable?: boolean;
  bookingUrl?: string;
  bookingEngineName?: string;
  galleryImages?: ActivityImage[];
  experienceHighlights?: string;
  cancellationCutOff?: string;
  modalitiesIncluded?: string;
  modalitiesExcluded?: string;
  modalitiesAdditionalInfo?: string;
  additionalInformation?: { unstructured_data?: string };
  address?: string;
}

export interface Airport { iataCode?: string; name?: string }

export interface City {
  key: string;
  name: string;
  countryCode: string;
  iataCode?: string;
  lat?: number;
  lon?: number;
  airports?: Airport[];
}

/** Items of list-like supplier text are joined with the literal two characters "/n". */
export function splitList( text: string | undefined | null ): string[] {
  if ( typeof text !== 'string' ) return [];
  return text.split( '/n' ).map( part => part.trim() ).filter( Boolean );
}

/** `galleryImages` arrives in no fixed order: sort by `order`, https only, stable for ties. */
export function sortedGallery( images: unknown ): ActivityImage[] {
  if ( !Array.isArray( images ) ) return [];
  const valid: ActivityImage[] = [];
  for ( const image of images ) {
    if ( !image || typeof image !== 'object' ) continue;
    const { url, order } = image as { url?: unknown; order?: unknown };
    if ( typeof url !== 'string' || !isHttps( url ) ) continue;
    valid.push( { url, order: typeof order === 'number' && Number.isFinite( order ) ? order : Number.MAX_SAFE_INTEGER } );
  }
  return valid
    .map( ( image, index ) => ( { image, index } ) )
    .sort( ( a, b ) => a.image.order - b.image.order || a.index - b.index )
    .map( entry => entry.image );
}

export function leadImage( activity: Pick<Activity, 'galleryImages'> ): ActivityImage | undefined {
  return sortedGallery( activity.galleryImages )[ 0 ];
}

function isHttps( value: string ): boolean {
  try {
    const url = new URL( value );
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

/** The call to action exists only for an https `bookingUrl`; anything else yields undefined. */
export function safeBookingUrl( value: unknown ): string | undefined {
  return typeof value === 'string' && isHttps( value.trim() ) ? value.trim() : undefined;
}

/** Keep products with an integer productId, first occurrence wins; never fall back to `id`. */
export function keyedActivities( list: unknown ): Activity[] {
  if ( !Array.isArray( list ) ) return [];
  const seen = new Set<number>();
  const out: Activity[] = [];
  for ( const item of list ) {
    const id = ( item as { productId?: unknown } | null )?.productId;
    if ( typeof id !== 'number' || !Number.isInteger( id ) || seen.has( id ) ) continue;
    seen.add( id );
    out.push( item as Activity );
  }
  return out;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities( text: string ): string {
  // One pass only: "&amp;lt;" becomes "&lt;", never "<".
  return text.replace( /&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,6});/gi, ( whole, body: string ) => {
    if ( body[ 0 ] === '#' ) {
      const code = body[ 1 ].toLowerCase() === 'x' ? parseInt( body.slice( 2 ), 16 ) : parseInt( body.slice( 1 ), 10 );
      return code > 31 && code < 0x110000 && !( code >= 0xd800 && code <= 0xdfff ) ? String.fromCodePoint( code ) : ' ';
    }
    return NAMED[ body.toLowerCase() ] ?? whole;
  } );
}

export interface DescriptionBlock { kind: 'p' | 'li'; text: string }

/** Supplier HTML to plain-text paragraphs and list items. Markup is discarded, never rendered. */
export function descriptionBlocks( html: string | undefined | null ): DescriptionBlock[] {
  if ( typeof html !== 'string' || !html ) return [];
  const marked = html
    .replace( /[\u0000-\u0008\u000b-\u001f]/g, ' ' )
    .replace( /<!--[\s\S]*?-->/g, ' ' )
    .replace( /<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ' )
    .replace( /<li\b[^>]*>/gi, '\n\u0001' )
    .replace( /<br\s*\/?>|<\/(p|div|li|ul|ol|h[1-6]|tr|table|section|article)\s*>/gi, '\n' )
    .replace( /<\/?[a-z!][^>]*>/gi, ' ' );
  const blocks: DescriptionBlock[] = [];
  for ( const line of decodeEntities( marked ).split( '\n' ) ) {
    const item = line.startsWith( '\u0001' );
    const text = line.replace( /\u0001/g, '' ).replace( /\s+/g, ' ' ).trim();
    if ( text ) blocks.push( { kind: item ? 'li' : 'p', text } );
  }
  return blocks;
}

/** There is no shortDescription: a teaser is the truncated text of `description`. */
export function teaser( html: string | undefined | null, limit = 180 ): string {
  const text = descriptionBlocks( html ).map( block => block.text ).join( ' ' );
  if ( text.length <= limit ) return text;
  const cut = text.slice( 0, limit );
  return cut.slice( 0, Math.max( cut.lastIndexOf( ' ' ), limit - 20 ) ).trimEnd() + '…';
}

export function formatPrice( activity: Pick<Activity, 'minPrice' | 'maxPrice' | 'priceCurrency'>, locale = 'en-IN' ): string {
  const { minPrice, maxPrice, priceCurrency } = activity;
  if ( typeof minPrice !== 'number' || !priceCurrency ) return '';
  const code = priceCurrency.toUpperCase();
  const money = ( value: number ) => {
    try { return new Intl.NumberFormat( locale, { style: 'currency', currency: code, maximumFractionDigits: 0 } ).format( value ); }
    catch { return `${ code } ${ Math.round( value ) }`; }
  };
  return typeof maxPrice === 'number' && maxPrice > minPrice ? `${ money( minPrice ) } to ${ money( maxPrice ) }` : money( minPrice );
}

/** Exactly one locator: iataCode, else coordinates with a small radius, else the English city name. */
export function locatorFor( city: Pick<City, 'name' | 'iataCode' | 'lat' | 'lon'> ): Record<string, string | number> {
  if ( city.iataCode && /^[A-Za-z]{3}$/.test( city.iataCode ) ) return { iataCode: city.iataCode.toUpperCase() };
  if ( typeof city.lat === 'number' && typeof city.lon === 'number' ) return { lat: city.lat, lon: city.lon, radius: 20 };
  return { cityName: city.name };
}

export function topActivitiesQuery( locator: Record<string, string | number>, currency: string ): string {
  const params = new URLSearchParams();
  for ( const [ key, value ] of Object.entries( locator ) ) params.set( key, String( value ) );
  if ( currency ) params.set( 'currency', currency );
  return params.toString();
}

export interface RecommendInput {
  interests: string;
  travelerType: string;
  maxPrice: string;
  currency: string;
}

/** Body for POST /travel/activities/recommend. Empty fields are omitted, never sent as defaults. */
export function recommendBody( locator: Record<string, string | number>, input: RecommendInput ): Record<string, unknown> {
  const body: Record<string, unknown> = { ...locator };
  const interests = input.interests.split( /[,;\n]/ ).map( item => item.trim() ).filter( item => item.length >= 2 ).slice( 0, 8 );
  if ( interests.length ) body.interests = interests;
  if ( input.travelerType ) body.travelerType = input.travelerType;
  const max = Number( input.maxPrice );
  if ( input.maxPrice.trim() && Number.isFinite( max ) && max > 0 ) body.maxPrice = max;
  if ( input.currency ) body.currency = input.currency;
  return body;
}

export function errorMessage( status: number, error: unknown, retryAfter?: number ): string {
  const code = typeof error === 'string' ? error : '';
  if ( status === 429 ) {
    if ( code === 'daily_cap_exceeded' ) return 'You have reached today\u2019s search limit. Try again tomorrow.';
    return retryAfter && retryAfter > 0 && retryAfter <= 120 ? `Search is busy. Try again in ${ Math.ceil( retryAfter ) } seconds.` : 'Search is busy. Try again in a minute.';
  }
  if ( code === 'destination_not_found' ) return 'We could not find that destination. Try the English city name.';
  if ( code === 'destination_not_covered' ) return 'No activities are listed for that destination. Try a nearby larger city.';
  if ( code === 'unsupported_currency' ) return 'That currency is not supported here. Choose another.';
  if ( code === 'no_longer_available' ) return 'This activity is no longer available.';
  if ( status === 400 ) return 'Check the search details and try again.';
  return 'Activity search is unavailable. Try again.';
}

/**
 * Hosts the enforced Content-Security-Policy `img-src` in customHttp.yml allows. Supplier photos
 * come from images.holibob.tech, which is not listed, so the browser would block (and report)
 * them. Photos render only from allowed hosts; add the host here and in customHttp.yml together
 * once the owner approves the CSP change.
 */
const IMAGE_HOSTS_EXACT = [ 'img.icons8.com' ];
const IMAGE_HOST_SUFFIXES = [ '.cloudfront.net' ];

export function imageAllowedByCsp( url: string ): boolean {
  try {
    const host = new URL( url ).hostname.toLowerCase();
    return IMAGE_HOSTS_EXACT.includes( host ) || IMAGE_HOST_SUFFIXES.some( suffix => host.endsWith( suffix ) );
  } catch { return false; }
}
