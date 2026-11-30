import { API_BASE } from '../config/constants';
import type { PlaceState } from './VayuLokLive.types';

export type ReadingOperation = 'air_current' | 'weather_current' | 'air_forecast' | 'weather_hourly' | 'weather_daily' | 'weather_alerts' | 'air_history' | 'weather_history';
export type WeatherForecastHours = 24 | 48 | 72 | 96 | 240;
type ReadingOptions = { pageToken?: string; hours?: WeatherForecastHours | 168 | 720 };

export function readingPayload( operation: ReadingOperation, place: Pick<PlaceState, 'lat' | 'lng' | 'regionCode'>, options: ReadingOptions = {} ) {
  return {
    operation,
    latitude: place.lat,
    longitude: place.lng,
    ...( place.regionCode ? { regionCode: place.regionCode } : {} ),
    ...( operation === 'air_history' && options.hours ? { hours: options.hours } : {} ),
    ...( operation === 'weather_hourly' && options.hours && options.hours > 48 ? { hours: options.hours } : {} ),
    ...( ( operation === 'air_history' || operation === 'weather_hourly' ) && options.pageToken ? { pageToken: options.pageToken } : {} ),
  };
}

// Space dispatches per browser session to respect the existing 2 rps gateway route.
// The queue releases on request start (not completion); aborted selections never
// dispatch queued calls. No retry, browser-key fallback or background polling.
let nextStart = 0;
let dispatchTail: Promise<void> = Promise.resolve();

export async function fetchVayuLokReading( operation: ReadingOperation, place: Pick<PlaceState, 'lat' | 'lng' | 'regionCode'>, signal: AbortSignal, options: ReadingOptions = {} ): Promise<Response> {
  const turn = dispatchTail.then( async () => {
    if ( signal.aborted ) throw new DOMException( 'Reading request cancelled', 'AbortError' );
    const delay = Math.max( 0, nextStart - Date.now() );
    if ( delay ) await new Promise<void>( resolve => setTimeout( resolve, delay ) );
    if ( signal.aborted ) throw new DOMException( 'Reading request cancelled', 'AbortError' );
    nextStart = Date.now() + 550;
    return { response: fetch( API_BASE + '/vayulok/environment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify( readingPayload( operation, place, options ) ),
      signal,
    } ) };
  } );
  dispatchTail = turn.then( () => undefined, () => undefined );
  return ( await turn ).response;
}
