/**
 * API Service Layer
 * Connects to API Gateway -> Lambda -> DynamoDB
 * NO MOCK DATA - All data fetched from real AWS resources
 * 
 * API Endpoint: Uses NEXT_PUBLIC_API_BASE or defaults to production
 */

import { API_BASE, RETRY_CONFIG } from '../config/constants';
// Configures Amplify before this module's first Auth call; see lib/amplifyConfig.ts.
import '../lib/amplifyConfig';
import { fetchAuthSession } from 'aws-amplify/auth';
import { invalidateScope } from '../lib/scopedReadCache';

// Connection status tracking
let lastConnectionError: string | null = null;
let connectionStatus: 'connected' | 'disconnected' | 'unknown' = 'unknown';

export function getConnectionStatus () {
  return { status: connectionStatus, lastError: lastConnectionError };
}

/* ------------------------------------------------------------------------- *
 * Structured failure channel
 *
 * Every wrapper below collapses a failed request to `null` (or to `[]`, for the
 * list wrappers). That is convenient for callers but it destroys information:
 * an expired session, an 8s timeout and a genuinely empty table all arrive at
 * the UI as "nothing". A page cannot then choose between "Sign in again",
 * "Retry" and "No messages yet", so it shows the emptiest of the three — which
 * is how a stuck channel filter on /workspace/inbox looked exactly like an outage.
 *
 * `apiCall` keeps its old shape so the ~300 wrappers are untouched. The failure
 * is additionally recorded here, and `apiCallResult` / `collectApiFailures`
 * expose it to any caller that wants to tell the cases apart.
 * ------------------------------------------------------------------------- */

export type ApiFailureKind =
  /** 401 that survived a token refresh — the session is gone. */
  | 'unauthenticated'
  /** 403 — authenticated but not permitted (e.g. not in the Admin group). */
  | 'forbidden'
  /** 404 — the route itself is not deployed. */
  | 'not-found'
  /** 500 — the handler raised. */
  | 'server'
  /** 502/503 — API Gateway could not reach a healthy integration. */
  | 'unavailable'
  /** 504, or our own 8s AbortController firing. */
  | 'timeout'
  /** 429 — throttled, and the retries were exhausted. */
  | 'rate-limited'
  /** Request never produced a response: CORS, DNS, offline. */
  | 'network'
  /** Caller abandoned a safe read; not a connectivity failure or retry. */
  | 'cancelled'
  /** Any other non-2xx status. */
  | 'http';

export interface ApiFailure {
  kind: ApiFailureKind;
  /** HTTP status, or `null` when the request never got a response at all. */
  status: number | null;
  /** Human-readable, safe to render. Never contains a token or a secret. */
  message: string;
  /** The server's own refusal code (e.g. `ACCESS_WINDOW_CLOSED`), verbatim, when it sent one. */
  code?: string;
  /** Structured, safe refusal metadata returned by authenticated APIs (for example an existing contact id). */
  details?: Record<string, unknown>;
  url: string;
  /** True when trying the same call again could plausibly succeed. */
  retryable: boolean;
  /**
   * True when a write (POST/PUT/PATCH/DELETE) timed out, lost its connection or got a 5xx, so it
   * may or may not have been applied. Such a write is never re-sent automatically and is not
   * `retryable`: check the record before sending it again.
   */
  outcomeUnknown?: boolean;
  at: number;
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; failure: ApiFailure };

const RETRYABLE_KINDS: ReadonlySet<ApiFailureKind> = new Set<ApiFailureKind>( [
  'server', 'unavailable', 'timeout', 'rate-limited', 'network',
] );

/** Failure kinds after which a write may or may not have been applied. */
const UNCERTAIN_WRITE_KINDS: ReadonlySet<ApiFailureKind> = new Set<ApiFailureKind>( [
  'server', 'unavailable', 'timeout', 'network',
] );

/** The only methods that are re-sent automatically. See sendApiRequest. */
const RETRY_SAFE_METHODS: ReadonlySet<string> = new Set( [ 'GET', 'HEAD' ] );

let lastApiFailure: ApiFailure | null = null;
const failureListeners = new Set<( failure: ApiFailure ) => void>();

/** The most recent failure recorded by any call, or null since the last success. */
export function getLastApiFailure (): ApiFailure | null {
  return lastApiFailure;
}

function recordFailure (
  kind: ApiFailureKind,
  status: number | null,
  message: string,
  url: string,
  code?: string,
  details?: Record<string, unknown>,
  /** True for a POST/PUT/PATCH/DELETE: an uncertain failure then reports `outcomeUnknown`. */
  write = false,
): ApiFailure {
  const outcomeUnknown = write && UNCERTAIN_WRITE_KINDS.has( kind );
  const failure: ApiFailure = {
    kind,
    status,
    message: outcomeUnknown
      ? `${ message.replace( /\.$/, '' ) }. The result is not confirmed; check it before trying again.`
      : message,
    ...( code ? { code } : {} ),
    ...( details ? { details } : {} ),
    url: redactUrl( url ),
    retryable: RETRYABLE_KINDS.has( kind ) && !outcomeUnknown,
    ...( outcomeUnknown ? { outcomeUnknown: true } : {} ),
    at: Date.now(),
  };
  lastApiFailure = failure;
  // A refused session invalidates everything cached for staff; nothing is served after expiry.
  if ( kind === 'unauthenticated' ) invalidateScope( 'staff' );
  connectionStatus = 'disconnected';
  lastConnectionError = failure.message;
  failureListeners.forEach( listener => {
    try { listener( failure ); } catch { /* a broken listener must not fail the call */ }
  } );
  return failure;
}

/** Receives the failures of the requests it was attached to, and of no other request. */
export interface ApiFailureCollector { push( failure: ApiFailure ): void }
/** Request options plus an optional per-request failure collector. */
export type ApiCallOptions = RequestInit & { collector?: ApiFailureCollector };
/** The collector for requests that start synchronously inside the current `load()` call. */
let startingCollector: ApiFailureCollector | null = null;
/**
 * Run `load` and report the failures of the requests it started, alongside its result.
 *
 *     const { data, failures } = await collectApiFailures( () => api.listMessages() );
 *     if ( !data.length && failures.length ) showError( failures[ 0 ] );
 *
 * Attribution is by request, not by time window: a request is bound to this collection when it
 * is started synchronously inside `load()` (every wrapper that calls `apiCall` before its first
 * `await`). A failure of a request some other component started meanwhile is not collected.
 * Only if `load()` started no bound request (a wrapper that awaits before sending) does it fall
 * back to the old time window, so a failure is never reported as an empty result. For exact
 * attribution pass `{ collector }` to `apiCallResult` directly.
 */
export async function collectApiFailures<T> ( load: () => Promise<T> ): Promise<{ data: T; failures: ApiFailure[] }> {
  const failures: ApiFailure[] = [];
  const collector: ApiFailureCollector = { push: failure => { failures.push( failure ); } };
  const windowListener = ( failure: ApiFailure ) => { windowFailures.push( failure ); };
  const windowFailures: ApiFailure[] = [];
  let started = 0;
  const marker: ApiFailureCollector & { started?: () => void } = collector;
  failureListeners.add( windowListener );
  const previous = startingCollector;
  startingCollector = Object.assign( marker, { started: () => { started += 1; } } );
  try
  {
    let pending: Promise<T>;
    try { pending = load(); } finally { startingCollector = previous; }
    const data = await pending;
    // Fall back to the window only when no request was bound to this collection.
    return { data, failures: started > 0 ? failures : windowFailures };
  } finally
  {
    failureListeners.delete( windowListener );
  }
}
/** Delay that ends early, without throwing, when `signal` aborts. Callers re-check the signal. */
function delay ( ms: number, signal?: AbortSignal ): Promise<void> {
  return new Promise( resolve => {
    if ( signal?.aborted ) { resolve(); return; }
    const done = () => { clearTimeout( timer ); signal?.removeEventListener( 'abort', done ); resolve(); };
    const timer = setTimeout( done, ms );
    signal?.addEventListener( 'abort', done, { once: true } );
  } );
}
function abortError (): Error {
  const error = new Error( 'Aborted' );
  error.name = 'AbortError';
  return error;
}
/**
 * Settle with `work`, or reject with an AbortError as soon as `signal` aborts. Auth lookups and
 * body parsing do not all honour the signal themselves, so the request deadline is enforced here.
 */
function raceAbort<T> ( work: Promise<T>, signal: AbortSignal ): Promise<T> {
  if ( signal.aborted ) { work.catch( () => undefined ); return Promise.reject( abortError() ); }
  return new Promise<T>( ( resolve, reject ) => {
    const onAbort = () => reject( abortError() );
    signal.addEventListener( 'abort', onAbort, { once: true } );
    work.then(
      value => { signal.removeEventListener( 'abort', onAbort ); resolve( value ); },
      error => { signal.removeEventListener( 'abort', onAbort ); reject( error ); },
    );
  } );
}
/** A URL for failure records: origin and path only, never query text or a fragment. */
function redactUrl ( input: string ): string {
  try
  {
    const parsed = new URL( input, API_BASE );
    return `${parsed.origin}${parsed.pathname}`;
  } catch { return ''; }
}
/** Server-supplied refusal text, safe to show: control characters removed, length bounded. */
function safeServerText ( value: string ): string {
  return value.replace( /[\u0000-\u001f\u007f]+/g, ' ' ).replace( /\s+/g, ' ' ).trim().slice( 0, 200 );
}
// Get the current Cognito access token for API calls. `forceRefresh` asks Cognito for new
// tokens even when the cached ones have not expired yet.
async function getAuthToken ( forceRefresh = false ): Promise<string | null> {
  try
  {
    const session = await fetchAuthSession( { forceRefresh } );
    return session.tokens?.accessToken?.toString() ?? null;
  } catch
  {
    return null;
  }
}

/** Keep staff credentials within the configured API origin and path prefix. */
function trustedApiUrl ( input: string ): string {
  const base = new URL( API_BASE );
  const target = new URL( input, base );
  const prefix = base.pathname.replace( /\/$/, '' );
  if ( target.origin !== base.origin || target.username || target.password
    || ( target.pathname !== prefix && !target.pathname.startsWith( `${prefix}/` ) ) )
  {
    throw new TypeError( 'Request destination is outside the configured API' );
  }
  // Reconstruct from the trusted base; callers control only the validated path/query.
  base.pathname = target.pathname;
  base.search = target.search;
  base.hash = '';
  return base.href;
}

/* ------------------------------------------------------------------------- *
 * Write safety (WEB-2)
 *
 * A write is never re-sent automatically after a timeout, a network error or a 5xx: the first
 * attempt may have succeeded, and replays of slow sends produced duplicate WhatsApp messages and
 * the "Sending is not confirmed" payment state. Each write call carries one Idempotency-Key, so a
 * server that dedupes by key can recognise the same action. A caller explicitly reconciling
 * an operation can supply the original key; a new staff action gets a new key.
 * ------------------------------------------------------------------------- */

/** API paths whose handler reads `idempotencyKey` from the JSON body (outbound-whatsapp lists it
 *  in _SEND_FIELDS). Other handlers reject unknown body fields: read the handler before adding. */
const BODY_IDEMPOTENCY_PATHS: readonly string[] = [ '/whatsapp/send' ];

function newIdempotencyKey (): string | null {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : null;
}

/**
 * The write request with this call's Idempotency-Key. A caller that sends the same action again
 * on purpose can pass its own `Idempotency-Key` header, which is kept. The header is sent only to
 * a same-origin API: the API's CORS configuration does not allow it, so a cross-origin caller
 * (the native app shell, local development) would fail its preflight. The body copy has no such
 * limit.
 */
function withIdempotencyKey ( destination: string, init: RequestInit = {} ): RequestInit {
  const headers: Record<string, string> = { ...( init.headers as Record<string, string> | undefined ) };
  const supplied = Object.keys( headers ).find( ( name ) => name.toLowerCase() === 'idempotency-key' );
  const key = supplied ? headers[ supplied ] : newIdempotencyKey();
  if ( !key ) return init;
  const target = new URL( destination );
  const prefix = new URL( API_BASE ).pathname.replace( /\/$/, '' );
  let body = init.body;
  if ( typeof body === 'string' && BODY_IDEMPOTENCY_PATHS.some( ( p ) => target.pathname === prefix + p ) )
  {
    try
    {
      const parsed: unknown = JSON.parse( body );
      if ( parsed && typeof parsed === 'object' && !Array.isArray( parsed ) && !( 'idempotencyKey' in parsed ) )
      {
        body = JSON.stringify( { ...parsed, idempotencyKey: key } );
      }
    } catch { /* not JSON: sent unchanged */ }
  }
  if ( !supplied && typeof window !== 'undefined' && target.origin === window.location.origin )
  {
    headers[ 'Idempotency-Key' ] = key;
  }
  return { ...init, body, headers };
}

function isWriteMethod ( init?: RequestInit ): boolean {
  return !RETRY_SAFE_METHODS.has( ( init?.method || 'GET' ).toUpperCase() );
}

/**
 * Authenticated fetch — attaches the Cognito access token as a Bearer header.
 * Use on pages that make raw fetch() calls to protected API routes instead of
 * going through apiCall(). Unauthenticated/webhook routes simply ignore it.
 */
export async function authFetch ( input: string, init: RequestInit = {} ): Promise<Response> {
  const destination = trustedApiUrl( input );
  const request = isWriteMethod( init ) ? withIdempotencyKey( destination, init ) : init;
  const send = ( token: string | null ) => fetch( destination, {
    ...request,
    headers: {
      'Content-Type': 'application/json',
      ...( request.headers as Record<string, string> || {} ),
      ...( token ? { Authorization: `Bearer ${token}` } : {} ),
    },
  } );
  const token = await getAuthToken();
  const response = await send( token );
  // Retry reads only after a definitive 401. Never replay a mutation or a
  // network/timeout/403 response. Keep the existing write idempotency contract.
  if ( response.status === 401 && token && !isWriteMethod( request ) && !request.signal?.aborted ) {
    const fresh = await getAuthToken( true );
    if ( fresh && !request.signal?.aborted ) return send( fresh );
  }
  return response;
}

/** Verify the signed-in user has the Admin role through the live Cognito-backed API. */
export async function verifyAdminAccess (): Promise<boolean> {
  const response = await authFetch( `${API_BASE}/auth/validate`, {
    method: 'POST',
    body: JSON.stringify( { requiredRole: 'Admin' } ),
  } );
  return response.ok;
}

/**
 * Back-compat helper: an API call whose failure collapses to `null`.
 * Prefer `apiCallResult` in new code — it says *why* the call failed.
 */
async function apiCall<T> ( url: string, options?: ApiCallOptions ): Promise<T | null> {
  const result = await apiCallResult<T>( url, options );
  return result.ok ? result.data : null;
}

/** One prepared API request; see sendApiRequest. */
interface ApiRequest {
  url: string;
  destination: string;
  options?: RequestInit;
  write: boolean;
  timeoutMs: number;
  allowRetries: boolean;
  /** Receives this request's own failure; see ApiCallOptions.collector. */
  collector?: ApiFailureCollector;
}
/** What one attempt decided: a final result, or a bounded retry after a delay. */
type AttemptOutcome<T> =
  | { done: ApiResult<T> }
  | { retryAfterMs: number; countAsRetry: boolean; tokenRefreshed: boolean; freshToken?: string };
const cancelledResult = <T>(): ApiResult<T> => ( { ok: false, failure: {
  kind: 'cancelled', status: null, message: 'Request cancelled', url: '', retryable: false, at: Date.now(),
} } );
function backoffMs ( retryCount: number, extraStep = 0 ): number {
  return Math.min( RETRY_CONFIG.baseDelayMs * Math.pow( 2, retryCount + extraStep ), RETRY_CONFIG.maxDelayMs );
}
function fail<T> ( request: ApiRequest, kind: ApiFailureKind, status: number | null, message: string,
  code?: string, details?: Record<string, unknown> ): ApiResult<T> {
  const failure = recordFailure( kind, status, message, request.url, code, details, request.write );
  request.collector?.push( failure );
  // No query, record identifier, refusal body or error text is logged.
  console.error( 'API request failed', failure.kind, failure.status );
  return { ok: false, failure };
}
/**
 * One attempt shares the request-wide signal, including authentication and body parsing.
 * A refresh may provide the next read's token explicitly rather than consulting a stale cache.
 */
async function runAttempt<T> ( request: ApiRequest, readSignal: AbortSignal | undefined, signal: AbortSignal,
  tokenRefreshed: boolean, retryCount: number, freshToken?: string ): Promise<AttemptOutcome<T>> {
  const { destination, options, write, allowRetries } = request;
  const canRetry = allowRetries && retryCount < Math.min( RETRY_CONFIG.maxRetries, MAX_RETRIES_CEILING );
  try
  {
    if ( signal.aborted ) throw abortError();
    const token = freshToken ?? await raceAbort( getAuthToken(), signal );
    if ( readSignal?.aborted ) return { done: cancelledResult<T>() };
    if ( signal.aborted ) throw abortError();
    const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    const response = await raceAbort( fetch( destination, {
      ...options,
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...options?.headers,
      },
    } ), signal );
    if ( readSignal?.aborted ) return { done: cancelledResult<T>() };
    if ( response.ok )
    {
      const data = await raceAbort( response.json() as Promise<T>, signal );
      if ( readSignal?.aborted ) return { done: cancelledResult<T>() };
      connectionStatus = 'connected';
      lastConnectionError = null;
      lastApiFailure = null;
      return { done: { ok: true, data } };
    }
    // Parse a structured refusal once so callers can recover from an expected 4xx (for example
    // the canonical customer behind a duplicate 409) without scraping a message. The body is
    // authenticated API data and is never logged here. Still inside the deadline.
    let errorBody: Record<string, unknown> | null = null;
    try
    {
      const parsed = await raceAbort( response.clone().json(), signal );
      if ( parsed && typeof parsed === 'object' && !Array.isArray( parsed ) )
      {
        errorBody = parsed as Record<string, unknown>;
      }
    } catch ( e: any )
    {
      if ( e?.name === 'AbortError' ) throw e;
      /* non-JSON refusal; status text remains the fallback */
    }
    if ( readSignal?.aborted ) return { done: cancelledResult<T>() };
    let kind: ApiFailureKind = 'http';
    let message: string;
    if ( response.status === 401 )
    {
      // Refresh once for a safe read only. A mutation is never replayed automatically,
      // even after 401: a uniform pre-execution refusal cannot be assumed for every handler.
      if ( !write && !tokenRefreshed )
      {
        const fresh = await raceAbort( getAuthToken( true ), signal );
        if ( fresh ) return { retryAfterMs: 0, countAsRetry: false, tokenRefreshed: true, freshToken: fresh };
      }
      kind = 'unauthenticated';
      message = 'Authentication failed - please sign in again';
    } else if ( response.status === 403 )
    {
      kind = 'forbidden';
      message = 'Access denied - check API Gateway permissions';
    } else if ( response.status === 404 )
    {
      kind = 'not-found';
      message = 'API endpoint not found';
    } else if ( response.status === 500 )
    {
      kind = 'server';
      message = 'Server error - check Lambda logs';
    } else if ( response.status === 502 || response.status === 503 || response.status === 504 )
    {
      kind = response.status === 504 ? 'timeout' : 'unavailable';
      message = response.status === 504 ? 'Lambda timeout - function took too long' : 'API Gateway error - service unavailable';
      if ( canRetry ) return { retryAfterMs: backoffMs( retryCount ), countAsRetry: true, tokenRefreshed };
    } else if ( response.status === 429 )
    {
      if ( canRetry ) return { retryAfterMs: backoffMs( retryCount, 1 ), countAsRetry: true, tokenRefreshed };
      kind = 'rate-limited';
      message = 'Rate limited - too many requests';
    } else
    {
      // Prefer the server's safe refusal text, while preserving the structured body below.
      const nestedError = errorBody?.error;
      const nestedMessage = (
        nestedError && typeof nestedError === 'object' && !Array.isArray( nestedError )
          ? ( nestedError as Record<string, unknown> ).message
          : undefined
      );
      const msg = safeServerText(
        typeof nestedMessage === 'string' ? nestedMessage
          : typeof nestedError === 'string' ? nestedError
            : typeof errorBody?.message === 'string' ? errorBody.message
              : '',
      );
      message = msg
        ? `HTTP ${response.status}: ${msg}`
        : `HTTP ${response.status}: ${safeServerText( response.statusText || '' )}`;
    }
    const refusalCode = errorBody?.errorCode ?? errorBody?.code;
    return { done: fail<T>(
      request, kind, response.status, message,
      typeof refusalCode === 'string' ? safeServerText( refusalCode ) : undefined,
      errorBody || undefined,
    ) };
  } catch ( e: any )
  {
    if ( readSignal?.aborted ) return { done: cancelledResult<T>() };
    const timedOut = e?.name === 'AbortError';
    if ( canRetry && !signal.aborted && ( timedOut || e?.name === 'TypeError' ) )
    {
      return { retryAfterMs: backoffMs( retryCount ), countAsRetry: true, tokenRefreshed };
    }
    if ( timedOut ) return { done: fail<T>( request, 'timeout', null, 'Request timeout - API took too long' ) };
    if ( e?.name === 'TypeError' ) return { done: fail<T>( request, 'network', null, 'CORS error or network unavailable' ) };
    // Anything else (an unreadable body, a thrown helper): fixed text, never the raw error detail.
    return { done: fail<T>( request, 'network', null, 'Response could not be read' ) };
  }
}
/** Hard ceiling on automatic re-sends of a read, whatever the config or caller says. */
const MAX_RETRIES_CEILING = 2;
async function sendApiRequest<T> ( request: ApiRequest, retryCount: number, tokenRefreshed: boolean ): Promise<ApiResult<T>> {
  // Only safe reads may be abandoned by the caller. A write retains its existing
  // timeout/unknown-outcome contract; cancellation must never imply rollback.
  const readSignal = request.write ? undefined : request.options?.signal ?? undefined;
  let attempts = 0;
  let count = Math.max( 0, Math.floor( retryCount ) || 0 );
  let refreshed = tokenRefreshed;
  let freshToken: string | undefined;
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  const signal = controller.signal;
  readSignal?.addEventListener( 'abort', forwardAbort, { once: true } );
  if ( readSignal?.aborted ) controller.abort();
  const timeoutId = setTimeout( forwardAbort, request.timeoutMs );
  try
  {
    // This single deadline includes auth, refresh, all attempts, bodies and backoff.
    // An exhausted budget cannot start another request.
    for ( ;; )
    {
      if ( readSignal?.aborted ) return cancelledResult<T>();
      if ( signal.aborted ) return fail<T>( request, 'timeout', null, 'Request timeout - API took too long' );
      const outcome = await runAttempt<T>( request, readSignal, signal, refreshed, count, freshToken );
      if ( 'done' in outcome ) return outcome.done;
      attempts += 1;
      if ( attempts > MAX_RETRIES_CEILING + 1 ) return fail<T>( request, 'unavailable', null, 'API Gateway error - service unavailable' );
      refreshed = outcome.tokenRefreshed;
      freshToken = outcome.freshToken;
      if ( outcome.countAsRetry ) count += 1;
      if ( outcome.retryAfterMs > 0 ) await delay( outcome.retryAfterMs, signal );
    }
  } finally
  {
    clearTimeout( timeoutId );
    readSignal?.removeEventListener( 'abort', forwardAbort );
  }
}
/**
 * API call with retry logic that reports the reason a request failed.
 *
 * GET and HEAD back off and retry on 429/502/503/504 and network errors, up to
 * `RETRY_CONFIG.maxRetries`, unless `allowRetries` is false. POST, PUT, PATCH and DELETE are
 * never replayed automatically: they carry an Idempotency-Key (see withIdempotencyKey), and
 * an uncertain failure is reported with `outcomeUnknown`. A safe read that gets a 401 is sent
 * once more only after `fetchAuthSession({ forceRefresh: true })` returned a token, within the
 * original deadline.
 */
export async function apiCallResult<T> ( url: string, options?: ApiCallOptions, retryCount = 0, timeoutMs = 8000, allowRetries = true ): Promise<ApiResult<T>> {
  const { collector: explicit, ...init } = options ?? {};
  const collector = explicit ?? startingCollector ?? undefined;
  ( collector as { started?: () => void } | undefined )?.started?.();
  let destination: string;
  try { destination = trustedApiUrl( url ); }
  catch {
    const failure = recordFailure(
      'http', null, 'Request destination is outside the configured API', API_BASE,
    );
    collector?.push( failure );
    return { ok: false, failure };
  }
  const plain = options ? init : undefined;
  const write = isWriteMethod( plain );
  return sendApiRequest<T>( {
    url,
    destination,
    options: write ? withIdempotencyKey( destination, plain ) : plain,
    write,
    timeoutMs,
    allowRetries: allowRetries && !write,
    collector,
  }, retryCount, false );
}
// Test API connection
export async function testConnection (): Promise<{ success: boolean; message: string; latency?: number }> {
  const start = Date.now();
  try
  {
    const token = await getAuthToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if ( token ) headers[ 'Authorization' ] = `Bearer ${token}`;

    const response = await fetch( `${API_BASE}/messages?limit=1`, { method: 'GET', headers } );
    const latency = Date.now() - start;

    if ( response.ok )
    {
      connectionStatus = 'connected';
      lastConnectionError = null;
      return { success: true, message: `Connected (${latency}ms)`, latency };
    }

    // A 401/403 means the API Gateway IS reachable — it responded, just needs a
    // valid token (auth is handled separately). Don't show "unreachable" for that.
    if ( response.status === 401 || response.status === 403 )
    {
      connectionStatus = 'connected';
      lastConnectionError = null;
      return { success: true, message: `Connected (${latency}ms, auth required)`, latency };
    }

    connectionStatus = 'disconnected';
    lastConnectionError = `HTTP ${response.status}`;
    return { success: false, message: `API returned ${response.status}: ${response.statusText}` };
  } catch ( e: any )
  {
    connectionStatus = 'disconnected';
    lastConnectionError = 'Connection failed';
    return { success: false, message: 'Connection failed' };
  }
}


// ----------------------------------------------------------------------------
// Relocated shared declarations (FEAT-002): used by more than one domain module.
// ----------------------------------------------------------------------------

/** Shared base URL for the WhatsApp Business HTTP API (used by commerce + whatsapp domains). */
export const WA_BIZ_BASE = `${API_BASE}/wa-business`;

/**
 * The stored checkout delivery address. Mirrors what
 * `lambda_utils.ecommerce.contact_address.normalize_for_storage` returns, and every field is a
 * string there - `_text` coerces or drops, so a number never reaches storage.
 *
 * Every field is optional on the read side even though storage requires four of them: a row
 * written before a rule tightened must render rather than crash the panel.
 */
export interface CheckoutDeliveryAddress {
  addressLine1?: string;
  addressLine2?: string;
  locality?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  countryCode?: string;
}

/**
 * The stored checkout delivery address, or `undefined` when there is nothing usable.
 *
 * Shape check only, then pass through. An array is rejected because `typeof [] === 'object'`
 * and an array would reach `formatCheckoutAddress` as a dict of numeric keys, rendering ''
 * rather than announcing the problem. An empty object collapses to `undefined` so the caller's
 * existing `value || '—'` renders the same dash every other empty field renders.
 */
function normalizeCheckoutAddress ( value: any ): CheckoutDeliveryAddress | undefined {
  if ( !value || typeof value !== 'object' || Array.isArray( value ) ) return undefined;
  return Object.keys( value ).length ? value as CheckoutDeliveryAddress : undefined;
}

/**
 * Epoch seconds as a number, or `undefined`.
 *
 * Guards the two values `Number()` quietly turns into a real timestamp: `Number(null)` is 0 and
 * `Number('')` is 0, either of which would render as 1 January 1970 instead of a dash.
 */
function normalizeEpochSeconds ( value: any ): number | undefined {
  if ( value === null || value === undefined || value === '' ) return undefined;
  const seconds = Number( value );
  return Number.isFinite( seconds ) && seconds > 0 ? seconds : undefined;
}

/**
 * Fix #8/#12: Safely convert epoch seconds OR ISO strings to ISO string.
 * Handles: epoch seconds (number), epoch string ("1709568000"), ISO string, undefined/null.
 */
function normalizeTimestamp ( value: any ): string | undefined {
  if ( !value && value !== 0 ) return undefined;
  // If it's a number or a string that looks like an epoch (all digits)
  const num = Number( value );
  if ( !isNaN( num ) && String( value ).match( /^\d+$/ ) )
  {
    // Epoch seconds are < 10 billion; epoch millis are > 10 billion
    const ms = num < 1e12 ? num * 1000 : num;
    const d = new Date( ms );
    if ( !isNaN( d.getTime() ) ) return d.toISOString();
  }
  // Try parsing as ISO string
  const d = new Date( String( value ) );
  if ( !isNaN( d.getTime() ) ) return d.toISOString();
  return undefined;
}

// The three pure normalizers are public (re-exported by the barrel) and are
// also consumed by the domain modules. The behavioural tests extract their
// bodies from THIS file by name (see tests/api-client-normalizers.test.mjs).
export { normalizeCheckoutAddress, normalizeEpochSeconds, normalizeTimestamp };

// Internal helpers consumed by the domain modules. These are NOT part of the
// public barrel surface; src/api/client.ts re-exports only the previously-public names.
export { apiCall, delay, getAuthToken, recordFailure };
