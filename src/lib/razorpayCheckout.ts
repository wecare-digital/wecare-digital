/** One browser SDK loader for customer website payments. */
const RAZORPAY_SDK = 'https://checkout.razorpay.com/v1/checkout.js';

// Match the existing 15-minute native customer checkout window. This limits
// the browser session, NOT the provider order's lifetime. A failed/dismissed
// modal must never be used as evidence for releasing a server payment fence.
export const SINGLE_PAYMENT_WINDOW_OPTIONS = Object.freeze( {
  timeout: 900,
  retry: Object.freeze( { enabled: false } ),
} );

export type RazorpaySuccess = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

export type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  /** Absolute URL of the brand mark Razorpay paints at the head of its modal. */
  image?: string;
  /** Razorpay tints the modal header and its primary button with this hex. */
  theme?: { color: string };
  prefill?: Record<string, string>;
  timeout: number;
  retry: { enabled: boolean };
  handler: ( result: RazorpaySuccess ) => void | Promise<void>;
  modal?: { ondismiss?: () => void };
};

declare global {
  interface Window {
    Razorpay?: new ( options: RazorpayOptions ) => {
      open: () => void;
      close?: () => void;
      on: ( event: string, callback: ( payload: unknown ) => void ) => void;
    };
  }
}

/** Expire only the failed browser session. Never infer provider-order
 * cancellation, clear an attempt, release its slot or discard a late capture. */
export function expireOnPaymentFailure (
  gateway: { close?: () => void; on: ( event: string, callback: ( payload: unknown ) => void ) => void },
  expire: () => void,
): void {
  let handled = false;
  gateway.on( 'payment.failed', () => {
    if ( handled ) return;
    handled = true;
    try { expire(); }
    finally { try { gateway.close?.(); } catch { /* SDK failure cannot stop owner-bound readback. */ } }
  } );
}

/** Browser-only presentation hint. Never send it to the server or use it to
 * decide that a new provider order is safe. The verified status always wins. */
const FAILED_WINDOW_KEY = 'wc-failed-payment-window';
export function rememberFailedPaymentWindow ( attempt: string ): void {
  try { window.sessionStorage.setItem( FAILED_WINDOW_KEY, attempt ); } catch { /* Status still verifies independently. */ }
}
export function failedPaymentWindow ( attempt: string ): boolean {
  try { return Boolean( attempt && window.sessionStorage.getItem( FAILED_WINDOW_KEY ) === attempt ); } catch { return false; }
}
export function clearFailedPaymentWindow ( attempt: string ): void {
  try { if ( failedPaymentWindow( attempt ) ) window.sessionStorage.removeItem( FAILED_WINDOW_KEY ); } catch { /* Presentation only. */ }
}

/** Serialises every swap of `window.Razorpay`. checkout.js and razorpay.js (Custom Checkout) both
 * define the global, and the Custom loader removes it while razorpay.js loads, so a Standard load
 * must wait for that swap to finish instead of mistaking the gap for "checkout.js not loaded". */
let razorpayGlobalSwap: Promise<unknown> = Promise.resolve();
export function swapRazorpayGlobal<T> ( work: () => Promise<T> ): Promise<T> {
  const run = razorpayGlobalSwap.then( work, work );
  razorpayGlobalSwap = run.catch( () => undefined );
  return run;
}

let razorpaySdkPromise: Promise<boolean> | null = null;
export function loadRazorpaySdk (): Promise<boolean> {
  if ( typeof window === 'undefined' ) return Promise.resolve( false );
  return razorpayGlobalSwap.then( loadStandardSdk, loadStandardSdk );
}
function loadStandardSdk (): Promise<boolean> {
  if ( window.Razorpay ) return Promise.resolve( true );
  if ( razorpaySdkPromise ) return razorpaySdkPromise;
  razorpaySdkPromise = new Promise<boolean>( resolve => {
    let existing = document.querySelector<HTMLScriptElement>( `script[src="${ RAZORPAY_SDK }"]` );
    // A tag that already ran will not fire 'load' again; without the global it must be re-added.
    if ( existing && existing.dataset.wcLoaded === '1' ) { existing.remove(); existing = null; }
    const script = existing || document.createElement( 'script' );
    let done = false;
    const finish = ( ready: boolean ) => {
      if ( done ) return;
      done = true;
      window.clearTimeout( timer );
      script.removeEventListener( 'load', loaded );
      script.removeEventListener( 'error', failed );
      if ( !ready ) script.remove();
      resolve( ready );
    };
    const loaded = () => { script.dataset.wcLoaded = '1'; finish( Boolean( window.Razorpay ) ); };
    const failed = () => finish( false );
    const timer = window.setTimeout( failed, 12000 );
    script.addEventListener( 'load', loaded, { once: true } );
    script.addEventListener( 'error', failed, { once: true } );
    if ( !existing ) {
      script.src = RAZORPAY_SDK;
      script.async = true;
      try { document.head.appendChild( script ); } catch { failed(); }
    }
  } ).then( ready => {
    razorpaySdkPromise = null;
    return ready;
  } );
  return razorpaySdkPromise;
}
