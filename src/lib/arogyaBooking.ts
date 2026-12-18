import type { AssistanceReceipt } from './hospitalAssistance';

interface AppointmentResponse {
  phoneVerified?: boolean; accountKey?: string; nextAfter?: string | null;
  request?: AssistanceReceipt; requests?: AssistanceReceipt[];
}

export class AppointmentApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor ( message: string, status: number, code?: string ) { super( message ); this.status = status; this.code = code; }
}

/** Exact deployment URL comes from the public deployment configuration; no patient data goes in a URL. */
export async function appointmentDraftAction (
  endpoint: string, token: string, body: Record<string, unknown>,
): Promise<AppointmentResponse> {
  if ( !/^https:\/\/[a-z0-9-]+\.lambda-url\.us-east-1\.on\.aws\/$/.test( endpoint ) ) throw new Error( 'Hospital assistance requests are not available yet.' );
  const controller = new AbortController();
  const timeout = setTimeout( () => controller.abort(), 20000 );
  let response: Response;
  try {
    response = await fetch( endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ token }` },
      body: JSON.stringify( body ), cache: 'no-store', credentials: 'omit',
      signal: controller.signal,
    } );
  } finally { clearTimeout( timeout ); }
  let value: AppointmentResponse & { error?: string; code?: string };
  try { value = await response.json(); }
  catch { throw new AppointmentApiError( 'Request storage is temporarily unavailable. Check your submitted requests before retrying.', response.status ); }
  if ( !response.ok ) throw new AppointmentApiError( typeof value.error === 'string' ? value.error : 'Appointment storage is temporarily unavailable. Please try again.', response.status, typeof value.code === 'string' ? value.code : undefined );
  return value;
}
