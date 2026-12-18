/** One browser SDK loader for customer website payments. */
const RAZORPAY_SDK = 'https://checkout.razorpay.com/v1/checkout.js';
/** Razorpay's documented script for Magic Checkout (`one_click_checkout`). Standard orders keep
 * RAZORPAY_SDK. Both live on checkout.razorpay.com, which script-src already allows. */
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
  /** Magic Checkout coupon widget. The site has no coupon programme, so Magic hides it. */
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

let razorpaySdkPromise: Promise<boolean> | null = null;
let magicSdkPromise: Promise<boolean> | null = null;
let magicSdkLoaded = false;
/** Standard Checkout uses checkout.js. Pass the server's `checkoutVariant` to get the Magic
 * script instead: only the exact string 'magic' selects it. */
export function loadRazorpaySdk ( checkoutVariant?: unknown ): Promise<boolean> {
  if ( typeof window === 'undefined' ) return Promise.resolve( false );
  const magic = checkoutVariant === 'magic';
  // checkout.js may already have defined window.Razorpay, which says nothing about Magic.
  if ( magic ? magicSdkLoaded : Boolean( window.Razorpay ) ) return Promise.resolve( true );
  if ( magic ? magicSdkPromise : razorpaySdkPromise ) return ( magic ? magicSdkPromise : razorpaySdkPromise ) as Promise<boolean>;
  const src = magic ? RAZORPAY_MAGIC_SDK : RAZORPAY_SDK;
  const pending = new Promise<boolean>( resolve => {
    const existing = document.querySelector<HTMLScriptElement>( `script[src="${ src }"]` );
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
    if ( magic ) { magicSdkPromise = null; magicSdkLoaded = ready; } else razorpaySdkPromise = null;
    return ready;
  } );
  if ( magic ) magicSdkPromise = pending; else razorpaySdkPromise = pending;
  return pending;
}
