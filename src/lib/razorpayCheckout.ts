/** One browser SDK loader for customer website payments. */
const RAZORPAY_SDK = 'https://checkout.razorpay.com/v1/checkout.js';
/** Magic Checkout has its own script (one_click_checkout is ignored by checkout.js). */
const RAZORPAY_MAGIC_SDK = 'https://checkout.razorpay.com/v1/magic-checkout.js';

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

type RazorpayOptions = {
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
  /** Razorpay Magic Checkout. Set only via `magicCheckoutOptions` from the server verdict. */
  one_click_checkout?: boolean;
  /** Magic Checkout coupon widget. We never offer coupons, so it is always sent as false. */
  show_coupons?: boolean;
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

/** Magic Checkout options from the SERVER's prepare response. The browser never decides: only
 * the exact string 'magic' (sent when the server created a Magic order) opts in; anything else,
 * including absent, keeps Standard Checkout. */
export function magicCheckoutOptions ( checkoutVariant: unknown ): { one_click_checkout?: true; show_coupons?: false } {
  return checkoutVariant === 'magic' ? { one_click_checkout: true, show_coupons: false } : {};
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

type SdkKind = 'standard' | 'magic';
const SDK_SRC: Record<SdkKind, string> = { standard: RAZORPAY_SDK, magic: RAZORPAY_MAGIC_SDK };
const sdkPromises: Partial<Record<SdkKind, Promise<boolean>>> = {};
/** Which script defined `window.Razorpay` last. Both scripts define it, so the global alone cannot
 * say whether the Magic build is present. */
let loadedSdk: SdkKind | null = null;
/** Loads the browser SDK. Pass the server's `checkoutVariant`: only the exact string 'magic'
 * loads magic-checkout.js; anything else keeps checkout.js. Each caller gets exactly the build it
 * asked for: a Standard caller after a Magic payment reloads checkout.js, because
 * magic-checkout.js would treat its options differently. If magic-checkout.js cannot load, this
 * falls back to checkout.js; read `loadedRazorpaySdk()` to open the order with matching options. */
export function loadRazorpaySdk ( checkoutVariant?: unknown ): Promise<boolean> {
  const kind: SdkKind = checkoutVariant === 'magic' ? 'magic' : 'standard';
  if ( kind === 'magic' ) {
    return loadSdk( 'magic' ).then( ready => ready || loadSdk( 'standard' ) );
  }
  return loadSdk( 'standard' );
}
/** The build that defined `window.Razorpay` last, or null before any load. */
export function loadedRazorpaySdk (): SdkKind | null {
  return loadedSdk;
}
function loadSdk ( kind: SdkKind ): Promise<boolean> {
  if ( typeof window === 'undefined' ) return Promise.resolve( false );
  if ( window.Razorpay && loadedSdk === kind ) return Promise.resolve( true );
  const pending = sdkPromises[ kind ];
  if ( pending ) return pending;
  const src = SDK_SRC[ kind ];
  const promise = new Promise<boolean>( resolve => {
    let existing = document.querySelector<HTMLScriptElement>( `script[src="${ src }"]` );
    // A tag we already ran will not fire 'load' again, and the other build replaced the global.
    // Drop it and add a fresh tag so the script executes again.
    if ( existing && loadedSdk !== null ) { existing.remove(); existing = null; }
    const script = existing || document.createElement( 'script' );
    let done = false;
    const finish = ( ready: boolean ) => {
      if ( done ) return;
      done = true;
      window.clearTimeout( timer );
      script.removeEventListener( 'load', loaded );
      script.removeEventListener( 'error', failed );
      if ( ready ) loadedSdk = kind;
      else script.remove();
      resolve( ready );
    };
    const loaded = () => finish( Boolean( window.Razorpay ) );
    const failed = () => finish( false );
    const timer = window.setTimeout( failed, 12000 );
    script.addEventListener( 'load', loaded, { once: true } );
    script.addEventListener( 'error', failed, { once: true } );
    if ( !existing ) {
      script.src = src;
      script.async = true;
      try { document.head.appendChild( script ); } catch { failed(); }
    }
  } ).then( ready => {
    delete sdkPromises[ kind ];
    return ready;
  } );
  sdkPromises[ kind ] = promise;
  return promise;
}
