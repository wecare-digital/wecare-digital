/**
 * Pure helpers for rendering Amadeus Travel Builder activity products.
 * Rules come from .agents/skills/activity-search/SKILL.md.
 */
export interface ActivityImage { url: string; order: number }
export interface Activity {
  /** Product identity. The search-context `id` is never read. */
  productId: number;
  title?: string;
  description?: string;
  galleryImages?: ActivityImage[];
  minPrice?: number;
  maxPrice?: number;
  priceCurrency?: string;
  pricingUnit?: string;
  bookingUrl?: string;
  rating?: number;
  numberOfRatings?: number;
  duration?: string;
  durationHours?: number;
  cityName?: string;
  countryName?: string;
  address?: string;
  bestseller?: boolean;
  instantConfirmation?: boolean;
  skipTheLine?: boolean;
  isCancellable?: boolean;
  experienceHighlights?: string;
  cancellationCutOff?: string;
  modalitiesIncluded?: string;
  modalitiesExcluded?: string;
  modalitiesAdditionalInfo?: string;
  additionalInformation?: { unstructured_data?: string };
  guideLanguages?: string[];
  itinerary?: string;
  bookingEngineName?: string;
}

/** List-like text joins its items with the literal two characters "/n", not a newline. */
export const splitList = ( text?: string ): string[] =>
  ( text || '' ).split( '/n' ).map( part => part.trim() ).filter( Boolean );

/** The array comes back in a different order per call: sort by `order` before picking. */
export const pickPhoto = ( images?: ActivityImage[] ): ActivityImage | undefined =>
  [ ...( images || [] ) ].sort( ( a, b ) => a.order - b.order )[ 0 ];

export const truncate = ( text: string, max: number ): string => {
  const clean = text.replace( /\s+/g, ' ' ).trim();
  if ( clean.length <= max ) return clean;
  const cut = clean.slice( 0, max );
  return cut.slice( 0, Math.max( cut.lastIndexOf( ' ' ), Math.floor( max * 0.6 ) ) ).trimEnd() + '…';
};

export const formatPrice = ( activity: Activity ): string => {
  const { minPrice, maxPrice, priceCurrency } = activity;
  if ( minPrice === undefined || !priceCurrency ) return '';
  const fmt = ( value: number ) => {
    try { return new Intl.NumberFormat( 'en-IN', { style: 'currency', currency: priceCurrency, maximumFractionDigits: 0 } ).format( value ); }
    catch { return `${ priceCurrency } ${ Math.round( value ) }`; }
  };
  const unit = activity.pricingUnit === 'PER_PERSON' ? ' per person' : '';
  return maxPrice !== undefined && maxPrice > minPrice ? `${ fmt( minPrice ) } – ${ fmt( maxPrice ) }${ unit }` : `from ${ fmt( minPrice ) }${ unit }`;
};
