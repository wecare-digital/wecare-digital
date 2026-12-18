import type { PlaceState, SearchResult } from './NanoClimateLive.types';
import { coordinatePlace } from './NanoClimateLive.helpers';
import { localCityResults } from './NanoClimateLocalCities';

export type ClimateMode = 'air' | 'weather';
export type ClimateBookmark = { ref: string; label: string };
export const CLIMATE_FAVOURITES_KEY = 'nano_climate_favourites_v1';
export const CLIMATE_RECENTS_KEY = 'nano_climate_recent_refs_v1';
export const CLIMATE_AQI_KEY = 'nano_climate_aqi_preference_v1';

function validPlaceId( value: string ): boolean {
  return /^[A-Za-z0-9_-]{1,512}$/.test( value );
}

/** Only store the exempt provider place ID, our own registry key or user-entered point.
 * Never persist returned environmental readings, geocoded addresses or provider coordinates.
 */
export function climateLocationRef( place: PlaceState ): string | null {
  if ( place.placeId && validPlaceId( place.placeId ) ) return 'id:' + place.placeId;
  const local = localCityResults( place.name ).find( item => item.place?.lat === place.lat && item.place?.lng === place.lng );
  if ( local?.place ) return 'city:' + local.place.name;
  if ( place.addr === 'Coordinates' ) {
    const point = coordinatePlace( place.lat + ', ' + place.lng );
    if ( point ) return 'point:' + point.lat + ',' + point.lng;
  }
  return null;
}

export function climateLocationResult( ref: string ): SearchResult | null {
  if ( typeof ref !== 'string' || ref.length > 600 ) return null;
  const value = ref.slice( ref.indexOf( ':' ) + 1 );
  if ( ref.startsWith( 'id:' ) && validPlaceId( value ) ) {
    return { name: 'Shared location', addr: '', prediction: { placeId: value } };
  }
  if ( ref.startsWith( 'city:' ) ) {
    return localCityResults( value ).find( item => item.place?.name === value ) || null;
  }
  if ( ref.startsWith( 'point:' ) ) {
    const place = coordinatePlace( value );
    return place ? { name: place.name, addr: place.addr, place } : null;
  }
  return null;
}

export function climateShareHash( ref: string, mode: ClimateMode ): string {
  if ( !climateLocationResult( ref ) ) return '';
  return '#climate=' + encodeURIComponent( ref ) + '&mode=' + mode;
}

/** Public URLs remain shareable from capacitor:// and localhost app origins. */
export function climateShareUrl( ref: string, mode: ClimateMode ): string {
  const hash = climateShareHash( ref, mode );
  return hash ? 'https://wecare.digital/atmos/nano-climate/' + hash : '';
}

export function parseClimateShareHash( hash: string ): { ref: string; mode: ClimateMode } | null {
  if ( !hash.startsWith( '#climate=' ) || hash.length > 2000 ) return null;
  const params = new URLSearchParams( hash.slice( 1 ) );
  const ref = params.get( 'climate' );
  const mode = params.get( 'mode' );
  if ( !ref || !climateLocationResult( ref ) || ( mode !== 'air' && mode !== 'weather' ) ) return null;
  return { ref, mode };
}

export function climateBookmarks( value: unknown, limit: number ): ClimateBookmark[] {
  if ( !Array.isArray( value ) ) return [];
  const result: ClimateBookmark[] = [];
  const seen = new Set<string>();
  for ( const item of value ) {
    if ( !item || typeof item.ref !== 'string' || seen.has( item.ref ) || !climateLocationResult( item.ref ) ) continue;
    const label = typeof item.label === 'string' ? item.label.trim().slice( 0, 80 ) : '';
    result.push( { ref: item.ref, label } );
    seen.add( item.ref );
    if ( result.length >= limit ) break;
  }
  return result;
}

export function bookmarkLabel( entry: ClimateBookmark, fallback: string ): string {
  return entry.label || climateLocationResult( entry.ref )?.place?.name || fallback;
}

export function readClimateBookmarks( key: string, limit: number ): ClimateBookmark[] {
  try { return climateBookmarks( JSON.parse( window.localStorage.getItem( key ) || '[]' ), limit ); }
  catch { return []; }
}
export function writeClimateBookmarks( key: string, rows: ClimateBookmark[] ): boolean {
  try { window.localStorage.setItem( key, JSON.stringify( rows ) ); return true; }
  catch { return false; }
}
