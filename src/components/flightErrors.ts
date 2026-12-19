/** Maps per-merchant search errors (`reply.errors`) to short, non-alarming reasons. See .agents/skills/flight-search/SKILL.md (Errors). */
export type FlightErrorKind = 'window' | 'no-route' | 'busy' | 'generic';
export interface FlightErrorNote { merchant: string; name: string; kind: FlightErrorKind; text: string }
export interface FlightErrorGroup { kind: FlightErrorKind; reason: string; names: string[] }
const WINDOW = new Set( [ '931' ] );
const NO_ROUTE = new Set( [ '120', '866', '977' ] );
const BUSY = new Set( [ '123', '126' ] );
const REASONS: Record<FlightErrorKind, string> = {
  window: 'outside this airline\'s booking window',
  'no-route': 'no flights on this route',
  busy: 'busy, retry later',
  generic: 'no results',
};
/** The code is the text before " - " in "<code> - <message>"; the whole-search key '*' is only ever busy-or-generic. */
export function errorCode( raw: string ): string {
  const match = /^\s*(-?\d+)\b/.exec( String( raw ?? '' ) );
  return match ? match[ 1 ] : '';
}
export function classifyFlightError( raw: string ): FlightErrorKind {
  const c = errorCode( raw );
  if ( WINDOW.has( c ) ) return 'window';
  if ( NO_ROUTE.has( c ) ) return 'no-route';
  if ( BUSY.has( c ) ) return 'busy';
  return 'generic';
}
export function describeFlightErrors( errors: Record<string, string> | undefined, airlines: Record<string, string> | undefined ): FlightErrorNote[] {
  const names = airlines || {};
  return Object.entries( errors || {} ).map( ( [ merchant, raw ] ) => {
    const kind = classifyFlightError( raw );
    const whole = merchant === '*';
    const name = whole ? 'All airlines' : names[ merchant.toUpperCase() ] || merchant;
    const text = kind === 'generic' ? `No results from ${ name }` : `${ name }: ${ REASONS[ kind ] }`;
    return { merchant, name, kind, text };
  } ).sort( ( a, b ) => a.name.localeCompare( b.name ) );
}
/** Groups by reason for the zero-result view, e.g. "No flights on this route: Air India, IndiGo". */
export function groupFlightErrors( notes: FlightErrorNote[] ): FlightErrorGroup[] {
  const order: FlightErrorKind[] = [ 'no-route', 'window', 'busy', 'generic' ];
  return order.map( kind => ( { kind, reason: REASONS[ kind ], names: notes.filter( n => n.kind === kind ).map( n => n.name ) } ) ).filter( g => g.names.length );
}
