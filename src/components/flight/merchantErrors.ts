/**
 * Turns the per-airline `errors` map from /travel/flights into short, calm notes.
 * Each value is "<code> - <message>" (see the Amadeus flight-search error table); only the
 * numeric code is read, the upstream message is never shown to people.
 */
export type MerchantIssue = 'no-route' | 'window' | 'busy' | 'unsupported' | 'other';

export interface MerchantNote { issue: MerchantIssue; names: string[]; text: string }
export interface MerchantSummary {
  /** One line per kind of issue, e.g. "No flights on this route from Air India, IndiGo." */
  notes: MerchantNote[];
  /** Every issue was "busy": the search itself may succeed if repeated shortly. */
  allBusy: boolean;
  /** Every issue was "booking window": the dates are too far ahead for these airlines. */
  allWindow: boolean;
}

const NO_ROUTE = new Set( [ '120', '866', '977', '987', '995' ] );
const BUSY = new Set( [ '123', '126' ] );
const UNSUPPORTED = new Set( [ '117', '118', '871' ] );

/** Upstream codes that mean "this airline has nothing for you" -> the issue we describe. */
export function issueOf( raw: string ): MerchantIssue {
  const code = /^\s*(-?\d{1,6})\b/.exec( String( raw ?? '' ) )?.[ 1 ] ?? '';
  if ( code === '931' ) return 'window';
  if ( NO_ROUTE.has( code ) ) return 'no-route';
  if ( BUSY.has( code ) ) return 'busy';
  if ( UNSUPPORTED.has( code ) ) return 'unsupported';
  return 'other';
}

const SENTENCE: Record<MerchantIssue, ( who: string ) => string> = {
  'no-route': who => `No flights on this route from ${ who }.`,
  window: who => `${ who }: these dates are outside the airline's booking window.`,
  busy: who => `${ who } could not be reached just now; try again in a minute.`,
  unsupported: who => `${ who } does not price this kind of trip.`,
  other: who => `No results from ${ who }.`,
};
const ORDER: MerchantIssue[] = [ 'window', 'no-route', 'unsupported', 'busy', 'other' ];

function join( names: string[] ): string {
  if ( names.length <= 1 ) return names[ 0 ] ?? '';
  if ( names.length <= 3 ) return `${ names.slice( 0, -1 ).join( ', ' ) } and ${ names[ names.length - 1 ] }`;
  return `${ names.slice( 0, 3 ).join( ', ' ) } and ${ names.length - 3 } more`;
}

/**
 * `errors` is keyed by merchant code (or "*" for a whole-search problem); `airlines` maps an
 * airline code to its display name. Unknown codes fall back to the raw code, never to a guess.
 */
export function summarizeMerchantErrors( errors: Record<string, string> | undefined, airlines: Record<string, string> | undefined ): MerchantSummary {
  const groups = new Map<MerchantIssue, string[]>();
  for ( const [ key, raw ] of Object.entries( errors ?? {} ) ) {
    const issue = issueOf( raw );
    const name = key === '*' ? 'Some airlines' : ( airlines?.[ key.toUpperCase() ] || key );
    const list = groups.get( issue ) ?? [];
    if ( !list.includes( name ) ) list.push( name );
    groups.set( issue, list );
  }
  const notes: MerchantNote[] = [];
  for ( const issue of ORDER ) {
    const names = groups.get( issue );
    if ( names?.length ) notes.push( { issue, names, text: SENTENCE[ issue ]( join( names ) ) } );
  }
  return {
    notes,
    allBusy: notes.length > 0 && notes.every( n => n.issue === 'busy' ),
    allWindow: notes.length > 0 && notes.every( n => n.issue === 'window' ),
  };
}

/** The line shown above an empty result list: "no flights" is not the same as "could not search". */
export function emptyMessage( summary: MerchantSummary ): string {
  if ( summary.allBusy ) return 'Airlines are busy right now, so no fares came back. Try again in a minute.';
  if ( summary.allWindow ) return 'These dates are further ahead than airlines currently sell. Try earlier dates.';
  return 'No flights found for this search. Try other dates or airports.';
}
