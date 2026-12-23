import { saveSearchResume, takeSearchResume } from './searchResume';
const KEY = 'wecare.activities.pendingSearch.v1';
export type ResumeCity = { name: string; countryCode: string; iataCode?: string; lat?: number; lon?: number };
export type ActivityResume = { city: ResumeCity; interest: string; traveler: string };
const INTERESTS = [ '', 'food and drink', 'culture and history', 'nature and outdoors', 'adventure', 'art', 'live music', 'kid-friendly', 'wellness and spa' ];
const TRAVELERS = [ '', 'solo', 'couple', 'family', 'group' ];
const finite = ( value: unknown, low: number, high: number ): value is number => typeof value === 'number' && Number.isFinite( value ) && value >= low && value <= high;
/** Re-validates a stored shape; anything unexpected is dropped, never repaired. */
export function parseActivityResume ( value: unknown ): ActivityResume | null {
  const item = value as { city?: Record<string, unknown>; interest?: unknown; traveler?: unknown } | null;
  const city = item?.city;
  if ( !city || typeof city.name !== 'string' || !/^[A-Za-z][A-Za-z .'\-]{1,58}[A-Za-z.]$/.test( city.name )
    || typeof city.countryCode !== 'string' || !/^[A-Z]{2}$/.test( city.countryCode ) ) return null;
  if ( typeof item?.interest !== 'string' || !INTERESTS.includes( item.interest ) || typeof item.traveler !== 'string' || !TRAVELERS.includes( item.traveler ) ) return null;
  const out: ResumeCity = { name: city.name, countryCode: city.countryCode };
  if ( city.iataCode !== undefined ) { if ( typeof city.iataCode !== 'string' || !/^[A-Z]{3}$/.test( city.iataCode ) ) return null; out.iataCode = city.iataCode; }
  if ( city.lat !== undefined || city.lon !== undefined ) {
    if ( !finite( city.lat, -90, 90 ) || !finite( city.lon, -180, 180 ) ) return null;
    out.lat = city.lat; out.lon = city.lon;
  }
  return { city: out, interest: item.interest, traveler: item.traveler };
}
export function saveActivityResume ( search: ActivityResume ): void {
  const { name, countryCode, iataCode, lat, lon } = search.city;
  saveSearchResume( KEY, parseActivityResume( search ) && { city: { name, countryCode, iataCode, lat, lon }, interest: search.interest, traveler: search.traveler } );
}
export function takeActivityResume (): ActivityResume | null {
  return takeSearchResume( KEY, parseActivityResume );
}
