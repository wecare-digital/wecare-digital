/** The customer must send the one-time code from their own WhatsApp account. */
export const ALERT_CONSENT_VERSION = 'TRAVEL-ALERT-WA-30D-v1';
export const ALERT_CONSENT_TEXT = 'Send me one WhatsApp fare alert for this search within 30 days of activation or before departure, whichever comes first. Reply STOP FARES to cancel.';
export const MAX_THRESHOLD = 10_000_000;

export interface AlertSearch {
  origins: string[]; destinations: string[]; dates: string[];
  infantSeats?: number; adults: number; children: number; infants: number; cabin: string; currency: string;
}
export type AlertIssue = 'threshold' | 'consent' | 'search';
export type AlertOutcome = 'sent' | 'busy' | 'unavailable' | 'invalid';

/** True only for an explicit boolean true: anything else (error, HTML, missing) keeps the form hidden. */
export function parseStatus ( body: unknown ): boolean {
  const status = body as { enabled?: unknown; channel?: unknown } | null;
  return status?.enabled === true && status.channel === 'whatsapp_fare';
}

/** A whole number from 1 to MAX_THRESHOLD, typed as digits (spaces and commas ignored); null otherwise. */
export function parseThreshold ( text: string ): number | null {
  const digits = text.replace( /[\s,]/g, '' );
  if ( !/^\d{1,8}$/.test( digits ) ) return null;
  const value = Number( digits );
  return value >= 1 && value <= MAX_THRESHOLD ? value : null;
}

export function buildAlertPayload ( input: { threshold: string; consent: boolean; search: AlertSearch | null } ):
  { ok: true; body: Record<string, unknown> } | { ok: false; issue: AlertIssue } {
  if ( !input.search || !input.search.origins.length ) return { ok: false, issue: 'search' };
  const threshold = parseThreshold( input.threshold );
  if ( threshold === null ) return { ok: false, issue: 'threshold' };
  if ( !input.consent ) return { ok: false, issue: 'consent' };
  const { search } = input;
  return { ok: true, body: {
    channel: 'whatsapp_fare', infantSeats: search.infantSeats ?? 0, origins: search.origins, destinations: search.destinations, dates: search.dates,
    adults: search.adults, children: search.children, infants: search.infants, cabin: search.cabin,
    currency: search.currency, threshold, consent: true, consentVersion: ALERT_CONSENT_VERSION,
  } };
}

export function issueText ( issue: AlertIssue ): string {
  switch ( issue ) {
    case 'threshold': return 'Enter the amount as a whole number, for example 8000.';
    case 'consent': return 'Confirm that you want a WhatsApp alert.';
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
    case 'sent': return 'Open WhatsApp and send the prepared message within 10 minutes to activate your alert.';
    case 'busy': return 'Too many requests. Try again later.';
    case 'invalid': return 'Those details were not accepted. Check the search and the amount.';
    default: return 'Alerts are unavailable right now. Try again later.';
  }
}
