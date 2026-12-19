/**
 * Pure helpers for the optional "Alert me" form on /elsewhere/flight (PR13, hidden unless the status
 * endpoint answers { enabled: true }). Contract: docs/design/travel-price-alerts.md.
 * The payload carries the saved search and the visitor's own threshold. No fare ever travels in it.
 */
export const ALERT_CONSENT_VERSION = 'TRAVEL-ALERT-EMAIL-v1';
/** Must equal CONSENT_TEXT in travel-alerts-subscribe/handler.py; a contract test compares them. */
export const ALERT_CONSENT_TEXT = 'Email me when a fare for this search drops below the amount I entered. '
  + 'I can unsubscribe from any email. No prices are included in the email.';
export const MAX_THRESHOLD = 10_000_000;

export interface AlertSearch {
  origins: string[]; destinations: string[]; dates: string[];
  adults: number; children: number; infants: number; cabin: string; currency: string;
}
export type AlertIssue = 'email' | 'threshold' | 'consent' | 'search';
export type AlertOutcome = 'sent' | 'busy' | 'unavailable' | 'invalid';

/** True only for an explicit boolean true: anything else (error, HTML, missing) keeps the form hidden. */
export function parseStatus ( body: unknown ): boolean {
  return ( body as { enabled?: unknown } | null )?.enabled === true;
}

export function validEmail ( text: string ): boolean {
  const value = text.trim();
  return value.length <= 254 && !value.includes( '..' ) && /^[^@\s<>"',;()[\]\\]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/.test( value );
}

/** A whole number from 1 to MAX_THRESHOLD, typed as digits (spaces and commas ignored); null otherwise. */
export function parseThreshold ( text: string ): number | null {
  const digits = text.replace( /[\s,]/g, '' );
  if ( !/^\d{1,8}$/.test( digits ) ) return null;
  const value = Number( digits );
  return value >= 1 && value <= MAX_THRESHOLD ? value : null;
}

export function buildAlertPayload ( input: { email: string; threshold: string; consent: boolean; search: AlertSearch | null } ):
  { ok: true; body: Record<string, unknown> } | { ok: false; issue: AlertIssue } {
  if ( !input.search || !input.search.origins.length ) return { ok: false, issue: 'search' };
  if ( !validEmail( input.email ) ) return { ok: false, issue: 'email' };
  const threshold = parseThreshold( input.threshold );
  if ( threshold === null ) return { ok: false, issue: 'threshold' };
  if ( !input.consent ) return { ok: false, issue: 'consent' };
  const { search } = input;
  return { ok: true, body: {
    email: input.email.trim(), origins: search.origins, destinations: search.destinations, dates: search.dates,
    adults: search.adults, children: search.children, infants: search.infants, cabin: search.cabin,
    currency: search.currency, threshold, consent: true, consentVersion: ALERT_CONSENT_VERSION,
  } };
}

export function issueText ( issue: AlertIssue ): string {
  switch ( issue ) {
    case 'email': return 'Enter a valid email address.';
    case 'threshold': return 'Enter the amount as a whole number, for example 8000.';
    case 'consent': return 'Tick the box to allow the email.';
    default: return 'Run a search first, then set an alert for it.';
  }
}

export function outcomeOf ( status: number ): AlertOutcome {
  if ( status === 202 ) return 'sent';
  if ( status === 429 ) return 'busy';
  if ( status === 400 ) return 'invalid';
  return 'unavailable';
}

export function outcomeText ( outcome: AlertOutcome ): string {
  switch ( outcome ) {
    case 'sent': return 'Check your email and press the confirm link. The alert starts only after you confirm.';
    case 'busy': return 'Too many requests. Try again later.';
    case 'invalid': return 'Those details were not accepted. Check the search and the amount.';
    default: return 'Alerts are unavailable right now. Try again later.';
  }
}
