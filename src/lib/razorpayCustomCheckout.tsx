/**
 * Razorpay CUSTOM Checkout (razorpay.js) behind the same interface as the Standard modal.
 *
 * `CustomCheckoutModal` is constructed with the exact options object the Standard
 * `new window.Razorpay(options)` call receives and exposes the same `open` / `close` /
 * `on('payment.failed')` surface, so a call site swaps constructors and keeps every server
 * guarantee it already has: the server-created `order_id`, `handler` -> server verify,
 * `modal.ondismiss` -> status readback, the single 15-minute window and no in-modal retry.
 *
 * Methods shown here never put card data in our page (PCI): UPI (intent apps on mobile, the
 * documented QR redirect flow on desktop), netbanking and wallets. "Card and other methods"
 * hands the SAME options to the Standard modal. No UPI collect (NPCI deprecation, 28 Feb 2026).
 * Docs: https://razorpay.com/docs/payments/payment-gateway/web-integration/custom/
 *
 * Fail-safe: any SDK load failure, missing contact/email, or a `ready` event that never arrives
 * falls back to the Standard modal before a payment is created, so this can never strand a
 * customer with an unpayable order or create a second one.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { colors } from './design-tokens';
import Button from '../components/ui/Button';
import IconButton from '../components/ui/IconButton';
import { loadRazorpaySdk, swapRazorpayGlobal, type RazorpayOptions, type RazorpaySuccess } from './razorpayCheckout';

const CUSTOM_SDK = 'https://checkout.razorpay.com/v1/razorpay.js';
const READY_TIMEOUT_MS = 5000;

type CustomInstance = {
  once: ( event: string, cb: ( payload: unknown ) => void ) => void;
  on: ( event: string, cb: ( payload: unknown ) => void ) => void;
  createPayment: ( data: Record<string, unknown>, extra?: Record<string, unknown> ) => void;
  getSupportedUpiIntentApps?: () => Promise<unknown>;
  emit?: ( event: string ) => void;
  methods?: Record<string, unknown>;
};
type CustomCtor = new ( options: Record<string, unknown> ) => CustomInstance;

/** Server verdict + platform. The browser never upgrades to Custom on its own. */
export function customCheckoutSelected ( checkoutUi: unknown ): boolean {
  if ( checkoutUi !== 'custom' ) return false;
  try { return !Capacitor.isNativePlatform(); } catch { return false; }
}

let customCtor: CustomCtor | null = null;
let customPromise: Promise<CustomCtor | null> | null = null;

/** Load razorpay.js WITHOUT clobbering checkout.js: both define `window.Razorpay`, so the
 * custom constructor is captured and the previous global (or its absence) is restored. */
export function loadRazorpayCustomSdk (): Promise<CustomCtor | null> {
  if ( typeof window === 'undefined' ) return Promise.resolve( null );
  if ( customCtor ) return Promise.resolve( customCtor );
  if ( customPromise ) return customPromise;
  customPromise = swapRazorpayGlobal( () => new Promise<CustomCtor | null>( resolve => {
    const previous = window.Razorpay;
    const hadPrevious = 'Razorpay' in window;
    const script = document.createElement( 'script' );
    let done = false;
    const finish = ( ctor: CustomCtor | null ) => {
      if ( done ) return;
      done = true;
      window.clearTimeout( timer );
      if ( hadPrevious ) window.Razorpay = previous;
      else { try { delete ( window as { Razorpay?: unknown } ).Razorpay; } catch { window.Razorpay = undefined; } }
      if ( !ctor ) script.remove();
      customCtor = ctor;
      resolve( ctor );
    };
    const restore = () => {
      if ( hadPrevious ) window.Razorpay = previous;
      else { try { delete ( window as { Razorpay?: unknown } ).Razorpay; } catch { window.Razorpay = undefined; } }
    };
    const timer = window.setTimeout( () => finish( null ), 12000 );
    // A load AFTER the timeout must not leave razorpay.js owning window.Razorpay (Standard modal).
    script.addEventListener( 'load', () => { if ( done ) restore(); else finish( ( window.Razorpay as unknown as CustomCtor ) || null ); }, { once: true } );
    script.addEventListener( 'error', () => finish( null ), { once: true } );
    try { delete ( window as { Razorpay?: unknown } ).Razorpay; } catch { /* restored in finish */ }
    script.src = CUSTOM_SDK;
    script.async = true;
    try { document.head.appendChild( script ); } catch { finish( null ); }
  } ) ).then( ctor => { customPromise = null; return ctor; } );
  return customPromise;
}

function isMobile (): boolean {
  try {
    // Phones and tablets only. A touchscreen laptop is a desktop: it gets the QR flow.
    const hint = ( navigator as { userAgentData?: { mobile?: boolean } } ).userAgentData?.mobile;
    if ( hint === true ) return true;
    if ( /Android|iPhone|iPad|iPod/i.test( navigator.userAgent ) ) return true;
    // iPadOS reports a Macintosh user agent.
    return /Macintosh/.test( navigator.userAgent ) && navigator.maxTouchPoints > 1;
  } catch { return false; }
}

function isAndroid (): boolean {
  try { return /Android/i.test( navigator.userAgent ); } catch { return false; }
}

function rupees ( paise: number ): string {
  return '\u20b9' + ( paise / 100 ).toLocaleString( 'en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 } );
}

type Listener = ( payload: unknown ) => void;

export class CustomCheckoutModal {
  private readonly options: RazorpayOptions;
  private readonly listeners: Record<string, Listener[]> = {};
  private root: Root | null = null;
  private host: HTMLDivElement | null = null;
  private standard: { close?: () => void } | null = null;
  private closed = false;

  constructor ( options: RazorpayOptions ) {
    this.options = options;
  }

  on ( event: string, callback: Listener ): void {
    ( this.listeners[event] ||= [] ).push( callback );
  }

  private emit ( event: string, payload: unknown ): void {
    for ( const cb of this.listeners[event] || [] ) {
      try { cb( payload ); } catch { /* A listener failure must not block the others. */ }
    }
  }

  open (): void {
    const prefill = this.options.prefill || {};
    if ( !prefill.contact || !prefill.email ) { void this.useStandard(); return; }
    this.host = document.createElement( 'div' );
    this.host.setAttribute( 'data-razorpay-custom-checkout', '' );
    document.body.appendChild( this.host );
    this.root = createRoot( this.host );
    this.root.render(
      <CustomCheckoutPanel
        options={ this.options }
        onSuccess={ result => { this.unmount(); void this.options.handler( result ); } }
        onFailed={ error => { this.unmount(); this.emit( 'payment.failed', error ); } }
        onDismiss={ () => { this.unmount(); this.options.modal?.ondismiss?.(); } }
        onUseStandard={ () => { this.unmount(); void this.useStandard(); } }
      />,
    );
  }

  close (): void {
    this.closed = true;
    this.unmount();
    try { this.standard?.close?.(); } catch { /* Readback still decides. */ }
  }

  private unmount (): void {
    const root = this.root;
    const host = this.host;
    this.root = null;
    this.host = null;
    if ( root ) window.setTimeout( () => { try { root.unmount(); } catch { /* gone */ } host?.remove(); }, 0 );
  }

  /** The Standard modal with the SAME options and the same failure listeners. */
  private async useStandard (): Promise<void> {
    if ( this.closed ) return;
    const ready = await loadRazorpaySdk();
    if ( !ready || !window.Razorpay ) { this.options.modal?.ondismiss?.(); return; }
    const standard = new window.Razorpay( this.options );
    for ( const cb of this.listeners['payment.failed'] || [] ) standard.on( 'payment.failed', cb );
    this.standard = standard;
    try { standard.open(); } catch { this.options.modal?.ondismiss?.(); }
  }
}

type PanelProps = {
  options: RazorpayOptions;
  onSuccess: ( result: RazorpaySuccess ) => void;
  onFailed: ( error: unknown ) => void;
  onDismiss: () => void;
  onUseStandard: () => void;
};

type Methods = { upi: boolean; netbanking: Array<[string, string]>; wallet: string[] };

function readMethods ( raw: unknown ): Methods {
  const m = ( raw && typeof raw === 'object' ? raw : {} ) as Record<string, unknown>;
  const nb = m.netbanking && typeof m.netbanking === 'object' ? m.netbanking as Record<string, unknown> : {};
  const wl = m.wallet && typeof m.wallet === 'object' ? m.wallet as Record<string, unknown> : {};
  return {
    upi: Boolean( m.upi ),
    netbanking: Object.entries( nb ).filter( ( [ , v ] ) => typeof v === 'string' ).map( ( [ k, v ] ) => [ k, String( v ) ] as [string, string] )
      .sort( ( a, b ) => a[1].localeCompare( b[1] ) ),
    wallet: Object.entries( wl ).filter( ( [ , v ] ) => v === true ).map( ( [ k ] ) => k ).sort(),
  };
}

const UPI_APP_LABELS: Record<string, string> = {
  gpay: 'Google Pay', phonepe: 'PhonePe', paytm: 'Paytm', cred: 'CRED', bhim: 'BHIM',
  mobikwik: 'MobiKwik', super_money: 'super.money', navi: 'Navi', payzapp: 'PayZapp',
  icici: 'iMobile', any: 'Other UPI app',
};

/** The docs do not pin the resolved shape of `getSupportedUpiIntentApps`; accept a list of
 * app codes or of objects carrying one, keep only codes Razorpay documents for one-time UPI. */
function upiAppIds ( raw: unknown ): string[] {
  const holder = raw && typeof raw === 'object' && !Array.isArray( raw ) ? raw as Record<string, unknown> : null;
  const list = Array.isArray( raw ) ? raw : Array.isArray( holder?.data ) ? holder?.data as unknown[]
    : Array.isArray( holder?.apps ) ? holder?.apps as unknown[] : [];
  const ids = list.map( item => {
    if ( typeof item === 'string' ) return item;
    if ( item && typeof item === 'object' ) {
      const o = item as Record<string, unknown>;
      return String( o.shortcode || o.app || o.code || o.id || '' );
    }
    return '';
  } ).map( id => id.toLowerCase() ).filter( id => id in UPI_APP_LABELS );
  return Array.from( new Set( ids ) );
}

function CustomCheckoutPanel ( { options, onSuccess, onFailed, onDismiss, onUseStandard }: PanelProps ): React.ReactElement {
  const rzpRef = useRef<CustomInstance | null>( null );
  const settledRef = useRef( false );
  const [ methods, setMethods ] = useState<Methods | null>( null );
  const [ upiApps, setUpiApps ] = useState<string[]>( [] );
  const [ bank, setBank ] = useState( '' );
  const [ wallet, setWallet ] = useState( '' );
  const [ waiting, setWaiting ] = useState( false );
  const [ message, setMessage ] = useState( '' );
  const firstRef = useRef<HTMLButtonElement | null>( null );
  const mobile = isMobile();

  const settle = useCallback( ( fn: () => void ) => {
    if ( settledRef.current ) return;
    settledRef.current = true;
    fn();
  }, [] );

  useEffect( () => {
    let alive = true;
    let ready = false;
    const fallback = window.setTimeout( () => { if ( alive && !ready ) settle( onUseStandard ); }, READY_TIMEOUT_MS );
    // The 15-minute window, same as SINGLE_PAYMENT_WINDOW_OPTIONS.timeout on the Standard modal.
    const windowTimer = window.setTimeout( () => settle( onDismiss ), options.timeout * 1000 );
    void loadRazorpayCustomSdk().then( Ctor => {
      if ( !alive ) return;
      if ( !Ctor ) { settle( onUseStandard ); return; }
      let rzp: CustomInstance;
      try { rzp = new Ctor( { key: options.key, image: options.image } ); }
      catch { settle( onUseStandard ); return; }
      rzpRef.current = rzp;
      rzp.on( 'payment.success', payload => {
        const r = ( payload || {} ) as Partial<RazorpaySuccess>;
        if ( r.razorpay_payment_id && r.razorpay_order_id && r.razorpay_signature ) {
          settle( () => onSuccess( r as RazorpaySuccess ) );
        } else {
          settle( onDismiss ); // Unexpected shape: the status readback decides.
        }
      } );
      rzp.on( 'payment.error', payload => settle( () => onFailed( payload ) ) );
      rzp.once( 'ready', payload => {
        if ( !alive || settledRef.current ) return;
        ready = true;
        window.clearTimeout( fallback );
        // Documented: the methods arrive as `response.methods` on 'ready'.
        const fromEvent = payload && typeof payload === 'object' ? ( payload as { methods?: unknown } ).methods : undefined;
        const read = readMethods( fromEvent ?? rzp.methods );
        if ( !read.upi && !read.netbanking.length && !read.wallet.length ) { settle( onUseStandard ); return; }
        setMethods( read );
        if ( read.upi && mobile && rzp.getSupportedUpiIntentApps ) {
          rzp.getSupportedUpiIntentApps().then( apps => {
            if ( !alive ) return;
            const ids = upiAppIds( apps );
            // Android documents `any` (opens the device's UPI app chooser).
            setUpiApps( ids.length ? ids : isAndroid() ? [ 'any' ] : [] );
          } )
            .catch( () => { if ( alive && isAndroid() ) setUpiApps( [ 'any' ] ); } );
        }
      } );
    } );
    return () => { alive = false; window.clearTimeout( fallback ); window.clearTimeout( windowTimer ); };
  }, [ options, mobile, onDismiss, onFailed, onSuccess, onUseStandard, settle ] );

  useEffect( () => { if ( methods ) firstRef.current?.focus(); }, [ methods ] );

  const base = {
    amount: options.amount,
    currency: options.currency,
    order_id: options.order_id,
    email: options.prefill?.email,
    contact: options.prefill?.contact,
    description: options.description,
  };

  // createPayment must run synchronously inside the click (popup blockers, UPI intent).
  const pay = ( data: Record<string, unknown>, extra?: Record<string, unknown> ) => {
    const rzp = rzpRef.current;
    if ( !rzp || waiting ) return;
    setMessage( '' );
    setWaiting( true );
    try { rzp.createPayment( { ...base, ...data }, extra ); }
    catch { setWaiting( false ); settle( onUseStandard ); }
  };

  const cancel = () => {
    if ( waiting ) { try { rzpRef.current?.emit?.( 'payment.cancel' ); } catch { /* readback decides */ } }
    settle( onDismiss );
  };

  useEffect( () => {
    const onKey = ( e: KeyboardEvent ) => { if ( e.key === 'Escape' ) cancel(); };
    window.addEventListener( 'keydown', onKey );
    return () => window.removeEventListener( 'keydown', onKey );
  } );

  const select: React.CSSProperties = { minHeight: 44, borderRadius: 10, border: '1px solid #c9d1c9', padding: '8px 10px', width: '100%' };

  return (
    <div role="presentation" style={ { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 2147483000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 } }>
      <section role="dialog" aria-modal="true" aria-labelledby="rzp-custom-title" aria-busy={ !methods || waiting }
        style={ { background: '#fff', borderRadius: 16, width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto',
          boxShadow: '0 12px 40px rgba(0,0,0,.25)' } }>
        <header style={ { background: colors.primary, color: '#fff', padding: '16px 18px', borderRadius: '16px 16px 0 0',
          display: 'flex', alignItems: 'center', gap: 12 } }>
          { options.image && <img src={ options.image } alt="" width={ 32 } height={ 32 } style={ { borderRadius: 8, background: '#fff' } } /> }
          <div style={ { flex: 1 } }>
            <h2 id="rzp-custom-title" style={ { margin: 0, fontSize: 16 } }>{ options.name }</h2>
            <div style={ { fontSize: 14, opacity: .9 } }>Pay { rupees( options.amount ) }</div>
          </div>
          <IconButton icon="close" ariaLabel="Cancel payment" variant="ghost" appearance="public" onClick={ cancel }
            style={ { color: '#fff', minWidth: 44, minHeight: 44 } } />
        </header>
        <div style={ { padding: 18, display: 'grid', gap: 14 } }>
          { !methods && <p role="status" style={ { margin: 0 } }>Loading payment options…</p> }
          { waiting && (
            <div role="status" style={ { display: 'grid', gap: 10 } }>
              <p style={ { margin: 0 } }>Complete the payment in the window or app that opened. Keep this page open.</p>
              <Button variant="secondary" icon="close" onClick={ cancel }>Cancel payment</Button>
            </div>
          ) }
          { methods && !waiting && (
            <>
              { methods.upi && (
                <fieldset style={ { border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 } }>
                  <legend style={ { fontWeight: 700, marginBottom: 6 } }>UPI</legend>
                  { mobile && upiApps.map( ( app, i ) => (
                    <Button key={ app } ref={ i === 0 ? firstRef : undefined } variant="secondary"
                      onClick={ () => pay( { method: 'upi' }, { app } ) }>{ UPI_APP_LABELS[app] }</Button>
                  ) ) }
                  { !mobile && (
                    <Button ref={ firstRef } variant="secondary"
                      onClick={ () => pay( { method: 'upi', upi: { qr: true, timeout: 10 } } ) }>Scan a UPI QR code</Button>
                  ) }
                  { mobile && !upiApps.length && <p style={ { margin: 0, fontSize: 14 } }>No UPI app found on this device. Use another method below.</p> }
                </fieldset>
              ) }
              { methods.netbanking.length > 0 && (
                <div style={ { display: 'grid', gap: 8 } }>
                  <label htmlFor="rzp-custom-bank" style={ { fontWeight: 700 } }>Netbanking</label>
                  <select id="rzp-custom-bank" style={ select } value={ bank } onChange={ e => setBank( e.target.value ) }>
                    <option value="">Choose your bank</option>
                    { methods.netbanking.map( ( [ code, name ] ) => <option key={ code } value={ code }>{ name }</option> ) }
                  </select>
                  <Button variant="primary" disabled={ !bank }
                    onClick={ () => pay( { method: 'netbanking', bank } ) }>Pay with netbanking</Button>
                </div>
              ) }
              { methods.wallet.length > 0 && (
                <div style={ { display: 'grid', gap: 8 } }>
                  <label htmlFor="rzp-custom-wallet" style={ { fontWeight: 700 } }>Wallet</label>
                  <select id="rzp-custom-wallet" style={ select } value={ wallet } onChange={ e => setWallet( e.target.value ) }>
                    <option value="">Choose a wallet</option>
                    { methods.wallet.map( w => <option key={ w } value={ w }>{ w }</option> ) }
                  </select>
                  <Button variant="primary" disabled={ !wallet }
                    onClick={ () => pay( { method: 'wallet', wallet } ) }>Pay with wallet</Button>
                </div>
              ) }
              <Button variant="secondary" onClick={ () => settle( onUseStandard ) }>Card and other methods</Button>
              { message && <p role="alert" style={ { margin: 0, color: '#962e2e' } }>{ message }</p> }
              <p style={ { margin: 0, fontSize: 12, color: '#55605a' } }>Payments are processed securely by Razorpay.</p>
            </>
          ) }
        </div>
      </section>
    </div>
  );
}
