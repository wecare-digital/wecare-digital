/**
 * One-use, short-lived sessionStorage handoff so a search survives the sign-in redirect.
 * Callers store only a validated, non-sensitive search shape: never a prompt, profile, token,
 * reference ID or price. Blocked storage means the visitor re-enters the search by hand.
 */
const MAX_AGE_MS = 30 * 60 * 1000;
const MAX_CHARS = 500;
export function saveSearchResume ( key: string, value: unknown ): void {
  try {
    sessionStorage.removeItem( key );
    if ( value === null || value === undefined ) return;
    const text = JSON.stringify( { value, at: Date.now() } );
    if ( text.length <= MAX_CHARS ) sessionStorage.setItem( key, text );
  } catch { /* Storage blocked: return to manual form entry after sign-in. */ }
}
/** Reads and removes the entry. `parse` must return null for anything it does not fully trust. */
export function takeSearchResume<T> ( key: string, parse: ( value: unknown ) => T | null ): T | null {
  try {
    const raw = sessionStorage.getItem( key );
    sessionStorage.removeItem( key );
    if ( !raw || raw.length > MAX_CHARS ) return null;
    const item = JSON.parse( raw );
    const age = typeof item?.at === 'number' ? Date.now() - item.at : NaN;
    if ( !Number.isFinite( age ) || age < 0 || age > MAX_AGE_MS ) return null;
    return parse( item.value );
  } catch { return null; }
}
