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
import Button from '../components/ui/Button';
import Radio from '../components/ui/Radio';
import Select from '../components/ui/Select';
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

type Methods = { upi: boolean; card: boolean; netbanking: Array<[string, string]>; wallet: string[] };
function readMethods ( raw: unknown ): Methods {
  const m = ( raw && typeof raw === 'object' ? raw : {} ) as Record<string, unknown>;
  const nb = m.netbanking && typeof m.netbanking === 'object' ? m.netbanking as Record<string, unknown> : {};
  const wl = m.wallet && typeof m.wallet === 'object' ? m.wallet as Record<string, unknown> : {};
  return {
    upi: Boolean( m.upi ),
    // Cards run in the provider-hosted window; shown unless the provider reports them off.
    card: m.card !== false,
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

function walletLabel ( code: string ): string {
  return code.replace( /[_-]+/g, ' ' ).replace( /\b\w/g, c => c.toUpperCase() );
}
type Choice = { key: string; label: string };
const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),[role="combobox"]:not([aria-disabled="true"]),[tabindex]:not([tabindex="-1"])';
function CustomCheckoutPanel ( { options, onSuccess, onFailed, onDismiss, onUseStandard }: PanelProps ): React.ReactElement {
  const rzpRef = useRef<CustomInstance | null>( null );
  const settledRef = useRef( false );
  const dialogRef = useRef<HTMLElement | null>( null );
  const [ methods, setMethods ] = useState<Methods | null>( null );
  const [ upiApps, setUpiApps ] = useState<string[]>( [] );
  const [ choice, setChoice ] = useState( '' );
  const [ bank, setBank ] = useState( '' );
  const [ wallet, setWallet ] = useState( '' );
  const [ waiting, setWaiting ] = useState( false );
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
  // One list of the methods this device and merchant can actually run.
  const choices: Choice[] = [];
  if ( methods?.upi ) {
    if ( mobile ) for ( const app of upiApps ) choices.push( { key: `upi:${ app }`, label: UPI_APP_LABELS[app] } );
    else choices.push( { key: 'qr', label: 'UPI QR code' } );
  }
  if ( methods?.netbanking.length ) choices.push( { key: 'netbanking', label: 'Net banking' } );
  if ( methods?.wallet.length ) choices.push( { key: 'wallet', label: 'Wallets' } );
  if ( methods?.card ) choices.push( { key: 'card', label: 'Cards' } );
  const selected = choices.some( c => c.key === choice ) ? choice : ( choices[0]?.key || '' );
  const ready = Boolean( selected ) && ( selected !== 'netbanking' || Boolean( bank ) ) && ( selected !== 'wallet' || Boolean( wallet ) );
  // Focus moves into the dialog once and returns to the opener on close.
  useEffect( () => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { try { opener?.focus?.(); } catch { /* element gone */ } };
  }, [] );
  useEffect( () => {
    if ( methods ) dialogRef.current?.querySelector<HTMLElement>( 'input[type="radio"]:checked' )?.focus();
  }, [ methods ] );
  const base = {
    amount: options.amount,
    currency: options.currency,
    order_id: options.order_id,
    email: options.prefill?.email,
    contact: options.prefill?.contact,
    description: options.description,
  };
  // createPayment must run synchronously inside the click (popup blockers, UPI intent).
  const pay = () => {
    const rzp = rzpRef.current;
    if ( !rzp || waiting || !ready || settledRef.current ) return;
    if ( selected === 'card' ) { settle( onUseStandard ); return; }
    let data: Record<string, unknown> = { method: 'upi' };
    let extra: Record<string, unknown> | undefined;
    if ( selected === 'qr' ) data = { method: 'upi', upi: { qr: true, timeout: 10 } };
    else if ( selected.startsWith( 'upi:' ) ) extra = { app: selected.slice( 4 ) };
    else if ( selected === 'netbanking' ) data = { method: 'netbanking', bank };
    else if ( selected === 'wallet' ) data = { method: 'wallet', wallet };
    setWaiting( true );
    try { rzp.createPayment( { ...base, ...data }, extra ); }
    catch { setWaiting( false ); settle( onUseStandard ); }
  };
  const cancel = () => {
    if ( waiting ) { try { rzpRef.current?.emit?.( 'payment.cancel' ); } catch { /* readback decides */ } }
    settle( onDismiss );
  };
  const onKeyDown = ( e: React.KeyboardEvent ) => {
    if ( e.key === 'Escape' ) { e.stopPropagation(); cancel(); return; }
    if ( e.key !== 'Tab' ) return;
    const items = Array.from( dialogRef.current?.querySelectorAll<HTMLElement>( FOCUSABLE ) || [] );
    if ( !items.length ) return;
    const first = items[0];
    const last = items[items.length - 1];
    if ( e.shiftKey && document.activeElement === first ) { e.preventDefault(); last.focus(); }
    else if ( !e.shiftKey && document.activeElement === last ) { e.preventDefault(); first.focus(); }
  };
  return (
    <div role="presentation" className="wc-custom-checkout">
      <section ref={ dialogRef } role="dialog" aria-modal="true" aria-labelledby="rzp-custom-title" aria-busy={ !methods || waiting }
        className="wc-custom-checkout__dialog" onKeyDown={ onKeyDown }>
        <header className="wc-custom-checkout__header">
          { options.image && <img src={ options.image } alt="" width={ 32 } height={ 32 } className="wc-custom-checkout__logo" /> }
          <div className="wc-custom-checkout__heading">
            <h2 id="rzp-custom-title" className="wc-custom-checkout__title">{ options.name }</h2>
            <p className="wc-custom-checkout__amount">Total payable { rupees( options.amount ) }</p>
          </div>
        </header>
        <div className="wc-custom-checkout__body">
          { !methods && <p role="status" className="wc-custom-checkout__text">Loading payment options…</p> }
          { methods && !waiting && (
            <>
              <fieldset className="wc-custom-checkout__group">
                <legend className="wc-custom-checkout__label">Pay with</legend>
                { choices.map( c => (
                  <label key={ c.key } className="wc-custom-checkout__option">
                    <Radio name="rzp-custom-method" value={ c.key } checked={ selected === c.key } onChange={ () => setChoice( c.key ) } />
                    <span>{ c.label }</span>
                  </label>
                ) ) }
                { mobile && methods.upi && !upiApps.length && <p className="wc-custom-checkout__text">No UPI app found on this device.</p> }
              </fieldset>
              { selected === 'netbanking' && (
                <Select label="Bank" placeholder="Choose your bank" value={ bank } onChange={ setBank } className="wc-custom-checkout__select"
                  options={ methods.netbanking.map( ( [ code, name ] ) => ( { value: code, label: name } ) ) } />
              ) }
              { selected === 'wallet' && (
                <Select label="Wallet" placeholder="Choose a wallet" value={ wallet } onChange={ setWallet } className="wc-custom-checkout__select"
                  options={ methods.wallet.map( w => ( { value: w, label: walletLabel( w ) } ) ) } />
              ) }
            </>
          ) }
          { waiting && (
            <p role="status" className="wc-custom-checkout__text">Complete the payment in the window or app that opened. Keep this page open.</p>
          ) }
          { ( methods || waiting ) && (
            <div className="wc-custom-checkout__actions">
              <Button variant="secondary" onClick={ cancel }>Cancel</Button>
              <Button variant="primary" loading={ waiting } disabled={ waiting || !ready } onClick={ pay }>Pay { rupees( options.amount ) }</Button>
            </div>
          ) }
        </div>
      </section>
    </div>
  );
}
