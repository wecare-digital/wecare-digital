/**
 * Pure helpers for "Use my location" on /elsewhere/flight.
 * Contract: GET /travel/nearest-airports?lat=&lon= answers { airports: [{ id, iataCode, name, cityName,
 * countryName, distanceKm }] } nearest first. The Lambda fixes radius=100, sort=distance and limit 5
 * itself, so the client sends only the two coordinates. Nothing here stores or logs a coordinate.
 */
import type { Place } from './types';

export interface NearbyAirport { place: Place; distanceKm: number | null }
export type LocateIssue = 'denied' | 'unavailable' | 'none' | 'busy' | 'error';

const titleCase = ( text: string ) => text.toLowerCase().replace( /\b\w/g, c => c.toUpperCase() );

/** Query string the Lambda's COORD pattern accepts (at most 10 decimals); null for non-finite or out-of-range input. */
export function nearestQuery ( lat: number, lon: number ): string | null {
  if ( !Number.isFinite( lat ) || !Number.isFinite( lon ) || Math.abs( lat ) > 90 || Math.abs( lon ) > 180 ) return null;
  const fixed = ( n: number ) => ( Object.is( n, -0 ) || Math.abs( n ) < 5e-7 ? 0 : n ).toFixed( 6 );
  return `lat=${ fixed( lat ) }&lon=${ fixed( lon ) }`;
}

/** Keep only well-formed airports, in the order returned (already nearest first). */
export function parseNearest ( body: unknown ): NearbyAirport[] {
  const list = ( body as { airports?: unknown } | null )?.airports;
  if ( !Array.isArray( list ) ) return [];
  const seen = new Set<string>();
  const out: NearbyAirport[] = [];
  for ( const raw of list ) {
    const item = raw as Record<string, unknown> | null;
    const iata = typeof item?.iataCode === 'string' ? item.iataCode.toUpperCase() : '';
    if ( !/^[A-Z]{3}$/.test( iata ) || seen.has( iata ) ) continue;
    seen.add( iata );
    const str = ( v: unknown ) => ( typeof v === 'string' && v.trim() ? v.trim() : undefined );
    const km = item?.distanceKm;
    out.push( {
      place: {
        id: iata, subType: 'AIRPORT', iataCode: iata, name: str( item?.name ) ?? iata,
        cityName: str( item?.cityName ), countryName: str( item?.countryName ),
      },
      distanceKm: typeof km === 'number' && Number.isFinite( km ) && km >= 0 ? Math.round( km ) : null,
    } );
  }
  return out;
}

/** Straight-line distance, never a drive time. */
export function distanceText ( km: number | null ): string {
  return km === null ? '' : `${ km } km away`;
}

/** "Delhi · Indira Gandhi International (DEL)"-style label for a quick pick. */
export function nearbyLabel ( airport: NearbyAirport ): string {
  const { place } = airport;
  const where = place.cityName ? titleCase( place.cityName ) : titleCase( place.name );
  return `${ where } (${ place.iataCode })`;
}

/** Maps a GeolocationPositionError code (1 denied, 2 unavailable, 3 timeout) to a user-facing issue. */
export function geoIssue ( code: number | undefined ): LocateIssue {
  return code === 1 ? 'denied' : 'unavailable';
}

export function issueText ( issue: LocateIssue ): string {
  switch ( issue ) {
    case 'denied': return 'Location access is off for this site. You can still type your departure city or airport.';
    case 'unavailable': return 'We could not get your location. Type your departure city or airport instead.';
    case 'none': return 'No airport found within 100 km of you. Type your departure city or airport instead.';
    case 'busy': return 'Nearby-airport lookup is busy. Try again in a moment, or type your departure city.';
    default: return 'Nearby-airport lookup is unavailable. Type your departure city or airport instead.';
  }
}

/** Maps a non-OK HTTP status to an issue. */
export function statusIssue ( status: number ): LocateIssue {
  return status === 429 ? 'busy' : 'error';
}
