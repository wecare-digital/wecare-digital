import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Button from '../components/ui/Button';
import Head from 'next/head';
import RotatingHero from '../components/RotatingHero';
import { PUBLIC_TASK_HERO_WORDS } from '../lib/publicHeroRotation';
import PublicNotice from '../components/public/PublicNotice';
import FieldFeedbackFrame from '../components/ui/FieldFeedback';
import { DEFAULT_DIAL_CODE, DIAL_CODES, isValidNationalLength } from '../lib/dialCodes';
import { rankNavigation } from '../lib/navigationSearch';
import { PublicSearchAccessories, PublicSearchLabel } from '../components/PublicSearchControls';
import { authStateQuery } from '../lib/authStateQuery';
import { authCountryPanelGeometry } from '../lib/authCountryPanelGeometry';
import { publicActionText, publicApiFailureText } from '../lib/publicActionNotices';
import { authStepFeedback } from '../lib/authStepFeedback';
import { preserveOrderRequest } from '../lib/orderRequestSelection';
import { parseRequestSelection, requestHref } from '../lib/orderActionRoute';
import { restoreSession } from '../lib/customerAuth';
import { withBrowserDeadline } from '../lib/browserDeadline';
import { safeLocalReturnPath } from '../lib/safeReturnPath';
import { canonicalMenuDestination, verifiedMenuReturn } from '../lib/customerMenuDestination';
import AuthCustomerProfileReview from '../components/public/AuthCustomerProfileReview';

type AuthPhase = 'phone' | 'code' | 'registration';

interface AuthStep {
  phase: AuthPhase;
  csrf: string;
  message: string;
  outcome?: string;
  website: boolean;
  returnPath: string;
  clientName: string;
  destination: string;
  redirect?: string;
}



/** Existing OAuth redirects stay entirely outside the website review gate. */
function websiteDestination ( backendReturn: string ): string {
  const safe = safeLocalReturnPath( backendReturn );
  const menu = verifiedMenuReturn( new URLSearchParams( window.location.search ), safe );
  if ( menu ) return canonicalMenuDestination( menu );
  const selection = safe === '/orders/' ? parseRequestSelection( window.location.hash ) : null;
  return selection ? requestHref( selection ) : preserveOrderRequest( safe, window.location.hash );
}
function websiteRecoveryHref ( redirect: string ): string | null {
  if ( !/^\/auth\/?\?/.test( redirect ) ) return null;
  const url = new URL( redirect, window.location.origin );
  const menu = verifiedMenuReturn( new URLSearchParams( window.location.search ), safeLocalReturnPath( url.searchParams.get( 'return' ) ) );
  if ( menu ) url.searchParams.set( 'menu', menu );
  url.hash = window.location.hash;
  return url.pathname + url.search + url.hash;
}

const AuthPage: React.FC = () => {
  const [ step, setStep ] = useState<AuthStep | null>( null );
  // Keep typed input through a failed challenge bootstrap; retry in place.
  const [ startupAttempt, setStartupAttempt ] = useState( 0 );
  const [ startupError, setStartupError ] = useState( '' );
  const [ review, setReview ] = useState<{ destination: string; skipComplete: boolean } | null>( null );
  const [ dialCode, setDialCode ] = useState( DEFAULT_DIAL_CODE );
  const [ phone, setPhone ] = useState( '' );
  const [ code, setCode ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ error, setError ] = useState( '' );
  const fieldError = error === 'Enter a valid WhatsApp number for the selected country.' || error === 'Enter or paste the complete six-digit code.';
  const [ feedback, setFeedback ] = useState<string>( '' );
  const [ countryOpen, setCountryOpen ] = useState( false );
  const [ countryQuery, setCountryQuery ] = useState( '' );
  const countryRef = useRef<HTMLDivElement | null>( null );
  const countryTriggerRef = useRef<HTMLButtonElement | null>( null );
  const countrySearchRef = useRef<HTMLInputElement | null>( null );
  const phoneRef = useRef<HTMLInputElement | null>( null );
  const codeRef = useRef<HTMLInputElement | null>( null );
  const lastPhase = useRef<AuthStep['phase'] | undefined>( undefined );
  const focusError = useRef( false );
  const focusCountrySearch = useRef( false );
  const [ countryPanelStyle, setCountryPanelStyle ] = useState<React.CSSProperties | null>( null );

  const closeCountryPicker = useCallback( () => {
    setCountryOpen( false );
    setCountryQuery( '' );
    setCountryPanelStyle( null );
    focusCountrySearch.current = false;
  }, [] );

  const openCountryPicker = ( keyboard: boolean ) => {
    // Do not summon a software keyboard just to browse calling codes.
    focusCountrySearch.current = keyboard || window.matchMedia( '(hover: hover) and (pointer: fine)' ).matches;
    setCountryOpen( true );
  };

  useEffect( () => {
    if ( !countryOpen ) return;
    const onPointer = ( event: PointerEvent ) => {
      if ( countryRef.current && !countryRef.current.contains( event.target as Node ) ) closeCountryPicker();
    };
    const viewport = window.visualViewport;
    const place = () => {
      const trigger = countryTriggerRef.current;
      if ( !trigger ) return;
      const layoutWidth = document.documentElement.clientWidth || window.innerWidth;
      const layoutHeight = document.documentElement.clientHeight || window.innerHeight;
      let viewportLeft = viewport?.offsetLeft ?? 0;
      let viewportWidth = viewport?.width ?? layoutWidth;
      // On a book-fold device the visual viewport may include both panes and
      // the hinge. Intersect it with the same pane that owns the Auth layout.
      if ( window.matchMedia( '(horizontal-viewport-segments:2)' ).matches ) {
        const pane = trigger.closest( '.rh-layout' )?.getBoundingClientRect();
        if ( pane ) {
          const left = Math.max( viewportLeft, pane.left );
          const right = Math.min( viewportLeft + viewportWidth, pane.right );
          if ( right > left ) { viewportLeft = left; viewportWidth = right - left; }
        }
      }
      setCountryPanelStyle( authCountryPanelGeometry( {
        layoutWidth, layoutHeight,
        viewportLeft,
        viewportTop: viewport?.offsetTop ?? 0,
        viewportWidth,
        viewportHeight: viewport?.height ?? layoutHeight,
        anchor: trigger.getBoundingClientRect(),
        rtl: getComputedStyle( trigger ).direction === 'rtl',
      } ) );
    };
    place();
    document.addEventListener( 'pointerdown', onPointer );
    window.addEventListener( 'resize', place );
    window.addEventListener( 'scroll', place, { passive: true } );
    viewport?.addEventListener( 'resize', place );
    viewport?.addEventListener( 'scroll', place );
    return () => {
      document.removeEventListener( 'pointerdown', onPointer );
      window.removeEventListener( 'resize', place );
      window.removeEventListener( 'scroll', place );
      viewport?.removeEventListener( 'resize', place );
      viewport?.removeEventListener( 'scroll', place );
    };
  }, [ countryOpen, closeCountryPicker ] );

  useEffect( () => {
    if ( countryOpen && countryPanelStyle && focusCountrySearch.current ) {
      focusCountrySearch.current = false;
      countrySearchRef.current?.focus( { preventScroll: true } );
    }
  }, [ countryOpen, countryPanelStyle ] );

  useEffect( () => {
    let cancelled = false;
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
    const begin = async () => {
      try {
        const incoming = new URLSearchParams( window.location.search );
        const query = authStateQuery( incoming );
        const website = [ ...query.keys() ].every( key => key === 'return' ) && query.getAll( 'return' ).length <= 1;
        if ( website ) {
          if ( query.size === 0 ) {
            try { if ( sessionStorage.getItem( 'wecare.vault.authReturnFile' ) ) query.set( 'return', '/vault/' ); } catch { /* Storage unavailable. */ }
          }
          const session = await restoreSession();
          if ( cancelled ) return;
          if ( session ) {
            const backendReturn = safeLocalReturnPath( query.get( 'return' ) );
            const menu = verifiedMenuReturn( new URLSearchParams( window.location.search ), backendReturn );
            const destination = websiteDestination( backendReturn );
            // Existing complete profiles do not repeat sign-in or profile review
            // when an exact Order action was preserved in the Auth fragment.
            const requestReturn = backendReturn === '/orders/' && Boolean( parseRequestSelection( window.location.hash ) );
            setReview( { destination, skipComplete: Boolean( menu ) || requestReturn || backendReturn === '/elsewhere/flight/' } );
            return;
          }
        }
        const url = '/auth/state' + ( query.size ? `?${query.toString()}` : '' );
        // Bound the read-only challenge bootstrap. A stalled connection must
        // return to the same editable form, never leave Sign in disabled forever.
        const next = await withBrowserDeadline( async signal => {
          const response = await fetch( url, { credentials: 'same-origin', cache: 'no-store', signal: controller?.signal ?? signal } );
          if ( !response.ok ) throw new Error( 'start' );
          return await response.json() as AuthStep;
        }, 15000 );
        if ( next.redirect ) {
          if ( cancelled ) return;
          if ( website ) {
            const recovery = websiteRecoveryHref( next.redirect );
            if ( recovery ) window.location.assign( recovery );
            else setReview( { destination: websiteDestination( next.redirect ), skipComplete: safeLocalReturnPath( next.redirect ) === '/elsewhere/flight/' } );
          } else window.location.assign( next.redirect );
          return;
        }
        if ( !cancelled ) {
          if ( !next.csrf || ![ 'phone', 'code', 'registration' ].includes( next.phase ) ) throw new Error( 'start' );
          setStep( next );
          const notice = authStepFeedback( next.message, next.outcome );
          if ( notice?.tone === 'error' ) setError( notice.message );
          else if ( notice ) setFeedback( notice.message );
        }
      } catch {
        if ( !cancelled ) setStartupError( publicActionText( 'blocked' ) );
      }
    };
    void begin();
    return () => { cancelled = true; controller?.abort(); };
  }, [ startupAttempt ] );

  const countries = useMemo( () => {
    const query = countryQuery.trim().toLocaleLowerCase();
    if ( !query ) return DIAL_CODES;
    const matches = DIAL_CODES.filter( item => (
      item.country.toLocaleLowerCase().includes( query ) || item.code.includes( query )
    ) );
    if ( matches.length || !/^[a-z]{4,}(?: [a-z]+)*$/i.test( query ) ) return matches;
    // Only fuzzy-match names when exact name/code matching has no result.
    return rankNavigation( DIAL_CODES.map( item => ( { item, label: item.country, searchText: item.country } ) ), query ).map( hit => hit.item );
  }, [ countryQuery ] );

  const selectCountry = ( nextCode: string ) => {
    setDialCode( nextCode );
    setError( '' );
    closeCountryPicker();
    phoneRef.current?.focus( { preventScroll: true } );
  };

  const onCountryKeyDown = ( event: React.KeyboardEvent<HTMLDivElement> ) => {
    if ( event.nativeEvent.isComposing ) return;
    if ( event.key === 'Escape' && countryOpen ) {
      event.preventDefault();
      closeCountryPicker();
      countryTriggerRef.current?.focus( { preventScroll: true } );
      return;
    }
    const fromSearch = event.target === countrySearchRef.current;
    const fromTrigger = event.target === countryTriggerRef.current;
    const options = Array.from( countryRef.current?.querySelectorAll<HTMLButtonElement>( '.country-row' ) ?? [] );
    const current = options.indexOf( event.target as HTMLButtonElement );
    if ( fromSearch && event.key === 'Enter' ) {
      // Never submit the sign-in form from the country search.
      event.preventDefault();
      if ( countries.length === 1 ) selectCountry( countries[0].code );
      else options[0]?.focus( { preventScroll: true } );
      return;
    }
    if ( ![ 'ArrowDown', 'ArrowUp', 'Home', 'End' ].includes( event.key ) ) return;
    if ( ( fromSearch || fromTrigger ) && ( event.key === 'Home' || event.key === 'End' ) ) return;
    if ( !countryOpen && fromTrigger ) {
      event.preventDefault();
      openCountryPicker( true );
      return;
    }
    if ( !countryOpen || !options.length || ( !fromSearch && !fromTrigger && current < 0 ) ) return;
    event.preventDefault();
    if ( event.key === 'ArrowUp' && current === 0 ) {
      countrySearchRef.current?.focus( { preventScroll: true } );
      return;
    }
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : event.key === 'ArrowDown' ? Math.min( options.length - 1, current + 1 )
        : current < 0 ? options.length - 1 : current - 1;
    const option = options[next];
    if ( option ) {
      option.focus( { preventScroll: true } );
      option.scrollIntoView( { block: 'nearest', inline: 'nearest' } );
    }
  };

  useEffect( () => {
    if ( !step || busy || review ) return;
    const previous = lastPhase.current;
    lastPhase.current = step.phase;
    // Never summon a mobile keyboard on first page load. Focus after a
    // deliberate phase transition or failed validation only.
    if ( ( previous && previous !== step.phase ) || focusError.current ) {
      focusError.current = false;
      ( step.phase === 'phone' ? phoneRef.current : codeRef.current )?.focus();
    }
  }, [ step, busy, error, review ] );

  const submitStep = async ( values: Record<string, string> ) => {
    if ( !step || busy ) return;
    setBusy( true );
    setError( '' );
    setFeedback( '' );
    try {
      const body = new URLSearchParams( { csrf: step.csrf, ...values } );
      if ( step.website ) {
        body.set( '_flow', 'website' );
        body.set( '_return', step.returnPath || '/' );
      }
      const response = await fetch( '/auth/step', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: body.toString(),
      } );
      const next = await response.json() as AuthStep;
      if ( response.ok && next.redirect ) {
        if ( step.website ) {
          const recovery = websiteRecoveryHref( next.redirect );
          if ( recovery ) window.location.assign( recovery );
          else {
            setStep( null );
            setCode( '' );
            setReview( { destination: websiteDestination( next.redirect ), skipComplete: safeLocalReturnPath( next.redirect ) === '/elsewhere/flight/' } );
          }
        } else window.location.assign( next.redirect );
        return;
      }
      if ( !response.ok ) {
        setError( publicApiFailureText( response.status ) );
        return;
      }
      setStep( next );
      setCode( '' );
      const notice = authStepFeedback( next.message, next.outcome );
      if ( next.phase === 'phone' && ( step.phase !== 'phone' || notice?.tone !== 'error' ) ) setPhone( '' );
      if ( notice?.tone === 'error' ) { focusError.current = true; setError( notice.message ); }
      else if ( notice ) setFeedback( notice.message );
    } catch {
      setError( publicActionText( 'failure' ) );
    } finally {
      setBusy( false );
    }
  };

  const onSubmit = ( event: React.FormEvent<HTMLFormElement> ) => {
    event.preventDefault();
    if ( !step || busy ) return;
    if ( step.phase === 'phone' ) {
      const national = phone.replace( /\D/g, '' ).replace( /^0+/, '' );
      if ( !national || !isValidNationalLength( dialCode, national ) ) {
        setError( 'Enter a valid WhatsApp number for the selected country.' );
        phoneRef.current?.focus();
        return;
      }
      void submitStep( { country: dialCode, phone: national } );
      return;
    }
    if ( !/^\d{6}$/.test( code ) ) {
      setError( 'Enter or paste the complete six-digit code.' );
      codeRef.current?.focus();
      return;
    }
    void submitStep( { code } );
  };

  return (
    <>
      <Head>
        <title>Auth | WECARE.DIGITAL</title>
        <meta name="robots" content="noindex, nofollow, noarchive" />
        <meta name="description" content="Secure WECARE.DIGITAL customer sign in." />
      </Head>

      <RotatingHero
        ariaLabel="WECARE.DIGITAL sign in"
        badgeLabel="Customer account"
        frame={ review ? 'Customer details' : 'Sign in' }
        decorativeRotation
        words={ PUBLIC_TASK_HERO_WORDS.auth }
        mobileFoundation
        compact
      >
        <section className="auth-card public-auth-task-container" data-public-task-size={ review ? undefined : 'single-field' } data-public-task-frame={ !review && ( busy || ( !step && !startupError ) ) ? 'checking' : 'idle' } aria-label={ review ? 'Review customer details' : 'Sign in' }>
          { review ? <AuthCustomerProfileReview { ...review } /> : <form noValidate onSubmit={ onSubmit } aria-busy={ busy || ( !step && !startupError ) }>
            { ( !step || step.phase === 'phone' ) && (
              <FieldFeedbackFrame state={ busy || ( !step && !startupError ) ? 'checking' : fieldError ? 'invalid' : undefined } message={ fieldError ? error : undefined } id="auth-error">
              <div className="public-outlined-field" data-public-outline-static="" data-public-integrated-field="">
                <label className="auth-label" htmlFor="auth-phone">WhatsApp number</label>
                <div className="phone-control">
                  <div className="country-picker" ref={ countryRef }
                    onKeyDown={ onCountryKeyDown }
                    onBlur={ event => {
                      if ( countryOpen && event.relatedTarget && !event.currentTarget.contains( event.relatedTarget as Node ) ) closeCountryPicker();
                    } }>
                    <Button data-wcs="pages-auth" variant="bare"
                      ref={ countryTriggerRef }
                      className="country-trigger"
                      aria-haspopup="listbox"
                      aria-expanded={ countryOpen }
                      aria-controls={ countryOpen ? 'auth-country-list' : undefined }
                      aria-label={ `Calling code ${ dialCode }. Choose country.` }
                      onClick={ event => { if ( countryOpen ) closeCountryPicker(); else openCountryPicker( event.detail === 0 ); } }
                      disabled={ busy }
                    >
                      <span>{ dialCode }</span>
                      <span className="country-arrow" aria-hidden="true">
                        <svg viewBox="0 0 16 16" width="16" height="16" focusable="false"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </span>
                    </Button>
                    { countryOpen && (
                      <div className="country-panel" data-public-form-picker-motion="" data-public-picker-panel="" style={ countryPanelStyle ?? { visibility: 'hidden' } }>
                        <span className="auth-country-count" role="status" aria-live="polite" aria-atomic="true">{ countries.length } { countries.length === 1 ? 'country' : 'countries' } found</span>
                        <div className="country-search" data-public-picker-search="">
              <PublicSearchLabel>{ 'Search countries' }</PublicSearchLabel>
                          <input
                            ref={ countrySearchRef }
                            type="search"
                            value={ countryQuery }
                            placeholder="Search country"
                            aria-label="Search countries"
                            autoComplete="off"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={ false }
                            enterKeyHint="search"
                            onChange={ event => setCountryQuery( event.target.value ) }
                          />
                          <PublicSearchAccessories query={ countryQuery } inline onClear={ () => setCountryQuery( '' ) } onTranscript={ value => setCountryQuery( value.slice( 0, 120 ) ) } />
                        </div>
                        { countries.length === 0 && (
                          <p className="country-empty" role="status">No countries found.</p>
                        ) }
                        <div id="auth-country-list" className="country-list" role="listbox" aria-label="Country code">
                          { countries.map( item => (
                            <Button data-wcs="pages-auth" variant="bare"
                              key={ item.code }
                              className="country-row"
                              role="option"
                              tabIndex={ -1 }
                              aria-selected={ item.code === dialCode }
                              onClick={ () => selectCountry( item.code ) }
                            >
                              <span>{ item.country }</span><span>{ item.code }</span>
                            </Button>
                          ) ) }
                        </div>
                      </div>
                    ) }
                  </div>
                  <input
                    ref={ phoneRef }
                    id="auth-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={ false }
                    enterKeyHint="next"
                    maxLength={ 18 }
                    
                    value={ phone }
                    onChange={ event => {
                      setPhone( event.target.value.replace( /[^0-9 ]/g, '' ) );
                      if ( error && step ) setError( '' );
                    } }
                    disabled={ busy }
                    aria-required="true"
                    aria-invalid={ fieldError }
                    aria-describedby={ error ? 'auth-error' : undefined }
                  />
                </div>
              </div>
              </FieldFeedbackFrame>
            ) }

            { step && step.phase !== 'phone' && (
              <FieldFeedbackFrame state={ busy || ( !step && !startupError ) ? 'checking' : fieldError ? 'invalid' : undefined } message={ fieldError ? error : undefined } id="auth-error">
              <div className="public-outlined-field" data-public-integrated-field="">
                <label className="auth-label" htmlFor="auth-code">WhatsApp code</label>
                <input
                  ref={ codeRef }
                  id="auth-code"
                  
                  className="code-control"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  enterKeyHint="done"
                  maxLength={ 6 }
                  value={ code }
                  onChange={ event => {
                    setCode( event.target.value.replace( /\D/g, '' ).slice( 0, 6 ) );
                    if ( error ) setError( '' );
                  } }
                  onPaste={ event => {
                    const pasted = event.clipboardData.getData( 'text' ).trim();
                    const digits = pasted.replace( /[\s-]/g, '' );
                    if ( /^\d{6}$/.test( digits ) ) { event.preventDefault(); setCode( digits ); setError( '' ); }
                  } }
                  disabled={ busy }
                  aria-required="true"
                  aria-invalid={ fieldError }
                  aria-describedby={ error ? 'auth-code-help auth-error' : 'auth-code-help' }
                />
                <p id="auth-code-help" className="auth-code-help">Enter or paste the six-digit code from WhatsApp.</p>
              </div>
              </FieldFeedbackFrame>
            ) }

            { startupError && <PublicNotice mode="inline" tone="error" message={ startupError } /> }
            { error && !fieldError && <PublicNotice id="auth-error" mode="inline" tone="error" message={ error } /> }
            { !error && feedback && <PublicNotice mode="inline" tone="info" message={ feedback } /> }

            { !startupError && (
              <div className="auth-actions">
                <Button className="auth-action auth-primary" variant="primary" type="submit" disabled={ busy || !step } loading={ busy }>
                  { busy ? 'Processing…' : step && step.phase !== 'phone' ? 'Verify' : 'Send code' }
                </Button>
                { step && step.phase !== 'phone' && (
                  <>
                    <Button className="auth-action" variant="ghost" type="button" disabled={ busy } onClick={ () => void submitStep( { action: 'resend', code: '' } ) }>
                      Resend code
                    </Button>
                    <Button className="auth-action" variant="ghost" type="button" disabled={ busy } onClick={ () => void submitStep( { action: 'edit_phone', code: '' } ) }>
                      Change number
                    </Button>
                  </>
                ) }
              </div>
            ) }
            { !step && startupError && <div className="auth-actions"><Button type="button" className="auth-action auth-primary" variant="primary" onClick={ () => { setStartupError( '' ); setStartupAttempt( n => n + 1 ); } }>Try again</Button></div> }
          </form> }
        </section>
      </RotatingHero>

      <style jsx>{`
        /* Single-field tasks use the shared connected field and task measure. */
        .auth-card{color:var(--public-text);font-family:var(--font-sans)}
        /* Match the header navigation chip: soft neutral rounded square, not a circle. */
        .auth-label{display:block;margin:0 0 12px;color:var(--public-text);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        /* Only the composite phone layout lives here; the connected field owns its skin. */
        .phone-control{position:relative;display:flex;align-items:center;width:100%;min-width:0;min-height:var(--public-field-accessory-target);box-sizing:border-box}
        .country-picker{--public-hover-radius:6px;position:relative;display:flex;flex:0 0 auto;min-width:0}
        .country-trigger{min-width:92px;min-height:54px;padding:0 12px 0 2px;border:0;border-radius:var(--public-hover-radius);display:flex;align-items:center;justify-content:flex-start;gap:8px;background:transparent;color:var(--public-brand-green);font:600 var(--public-form-value-size)/1 var(--font-sans);white-space:nowrap;touch-action:manipulation;cursor:pointer} :global([data-wcs="pages-auth"].country-trigger){min-width:92px;min-height:54px;padding:0 12px 0 2px;border:0;border-radius:var(--public-hover-radius);display:flex;align-items:center;justify-content:flex-start;gap:8px;background:transparent;color:var(--public-brand-green);font:600 var(--public-form-value-size)/1 var(--font-sans);white-space:nowrap;touch-action:manipulation;cursor:pointer}
        .country-trigger[aria-expanded='true']{background:var(--public-lime-tint)} :global([data-wcs="pages-auth"].country-trigger[aria-expanded='true']){background:var(--public-lime-tint)}
        @media(hover:hover) and (pointer:fine){.country-trigger:not(:disabled):hover{background:var(--public-hover-surface)} :global([data-wcs="pages-auth"].country-trigger:not(:disabled):hover){background:var(--public-hover-surface)}}
        .country-arrow{display:grid;place-items:center;inline-size:30px;block-size:30px;border-radius:50%;background:var(--public-brand-lime);color:var(--public-forest-ink);flex:none}
        .country-arrow svg{display:block;flex:none}
        .country-trigger[aria-expanded='true'] .country-arrow{transform:rotate(180deg)} :global([data-wcs="pages-auth"].country-trigger[aria-expanded='true']) .country-arrow{transform:rotate(180deg)}
        .country-trigger:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px;z-index:2} :global([data-wcs="pages-auth"].country-trigger:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:-2px;z-index:2}
        .phone-control>input,.code-control{min-width:0;width:100%;min-height:54px;padding:0 2px 0 14px;border:0;border-radius:0;background-color:transparent;color:var(--public-text);font:var(--public-body-weight) var(--public-form-value-size)/1.2 var(--font-sans);letter-spacing:var(--public-body-tracking);text-overflow:ellipsis;box-shadow:none;outline:0;-webkit-appearance:none;appearance:none}
        .phone-control>input{flex:1 1 0;inline-size:0;box-sizing:border-box}
        .phone-control>input::placeholder,.code-control::placeholder{color:var(--public-muted)}
        .phone-control>input:focus-visible,.code-control:focus-visible{outline:0}
        .country-row:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px} :global([data-wcs="pages-auth"].country-row:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:-2px}
        
        .country-panel{position:fixed;z-index:1200;display:flex;flex-direction:column;box-sizing:border-box;min-width:0;overflow:hidden;border:1px solid var(--public-hairline);border-block-start:var(--public-search-shell-top) solid var(--public-brand-lime);border-radius:var(--public-search-shell-radius);background:var(--public-bg);box-shadow:var(--public-picker-panel-shadow);overscroll-behavior:contain;padding:4px}
        .country-search{--public-hover-radius:var(--public-search-field-radius);min-width:0;margin:0 0 4px;padding:0 4px;flex:0 0 auto}
        .country-search input{width:0;min-width:0;flex:1 1 68px;min-height:44px;margin:0;padding:0 6px;border:0;border-radius:var(--public-search-field-radius);-webkit-appearance:none;appearance:none;background:transparent;color:var(--public-body);font:500 var(--public-supporting-size)/1.2 var(--font-sans);outline:0;box-shadow:none}
        .country-search input::-webkit-search-cancel-button,.country-search input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .country-search input::-ms-clear{display:none}
        .country-search input:focus{border:0;box-shadow:none;outline:none}
        .country-search input:focus::placeholder{opacity:0}
        @media (forced-colors: active){.country-search:focus-within{border-bottom-color:Highlight;outline:2px solid Highlight;outline-offset:-2px}}
        .country-list{min-height:0;flex:1 1 auto;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-gutter:stable;padding:2px}
        .country-row{width:100%;box-sizing:border-box;min-height:48px;padding:10px 10px;border:0;border-inline-start:2px solid transparent;border-radius:var(--public-hover-radius);background:transparent;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:start;color:var(--public-brand-green);font:600 var(--public-supporting-size)/1.3 var(--font-sans);touch-action:manipulation;cursor:pointer} :global([data-wcs="pages-auth"].country-row){width:100%;box-sizing:border-box;min-height:48px;padding:10px 10px;border:0;border-inline-start:2px solid transparent;border-radius:var(--public-hover-radius);background:transparent;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:start;color:var(--public-brand-green);font:600 var(--public-supporting-size)/1.3 var(--font-sans);touch-action:manipulation;cursor:pointer}
        .country-row>span:first-child{min-width:0;overflow-wrap:anywhere;white-space:normal} :global([data-wcs="pages-auth"].country-row)>span:first-child{min-width:0;overflow-wrap:anywhere;white-space:normal}
        .country-row>span:last-child{flex:0 0 auto;font-variant-numeric:tabular-nums} :global([data-wcs="pages-auth"].country-row)>span:last-child{flex:0 0 auto;font-variant-numeric:tabular-nums}
        .auth-code-help{position:absolute;inline-size:1px;block-size:1px;margin:-1px;padding:0!important;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
        .auth-country-count{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .country-empty{margin:0;padding:18px 14px;color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.4}
        @media(hover:hover) and (pointer:fine){.country-row:not([aria-selected='true']):hover{background:var(--public-brand-lime)} :global([data-wcs="pages-auth"].country-row:not([aria-selected='true']):hover){background:var(--public-brand-lime)}}
        .country-row[aria-selected='true']{background:var(--public-lime-tint);border-inline-start-color:var(--public-brand-green);font-weight:700} :global([data-wcs="pages-auth"].country-row[aria-selected='true']){background:var(--public-lime-tint);border-inline-start-color:var(--public-brand-green);font-weight:700}
        @media(forced-colors:active){.country-row[aria-selected='true']{border-inline-start-color:Highlight} :global([data-wcs="pages-auth"].country-row[aria-selected='true']){border-inline-start-color:Highlight}}
        /* Shared action treatment for Sign in, Verify, Resend and Edit on all viewports. */
        .auth-actions{display:flex;align-items:stretch;flex-wrap:wrap;gap:10px;margin-top:12px;width:100%}
        .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
         @media(max-width:767px){
          .auth-label{font-size:var(--public-mobile-card-size)}
          .country-trigger{min-width:82px;min-height:52px;padding:0 10px 0 2px;font-size:var(--public-mobile-form-font-size)} :global([data-wcs="pages-auth"].country-trigger){min-width:82px;min-height:52px;padding:0 10px 0 2px;font-size:var(--public-mobile-form-font-size)}
          .phone-control>input{min-height:52px;padding:0 2px 0 12px;font-size:var(--public-mobile-form-font-size)}
          .code-control{min-height:52px;padding:0 2px;border-radius:0;font-size:var(--public-mobile-form-font-size)}
          .country-search input{min-height:48px;font-size:var(--public-mobile-form-font-size)}
          .country-row{min-height:48px;padding:10px;font-size:var(--public-mobile-form-font-size)} :global([data-wcs="pages-auth"].country-row){min-height:48px;padding:10px;font-size:var(--public-mobile-form-font-size)}
        }
        @media(max-width:480px){
          .auth-actions{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;width:100%}
          :global(.auth-primary){grid-column:1/-1}
          :global(.auth-action){width:100%;min-width:0}
        }
        @media(max-width:359px){
          .country-trigger{min-width:74px;padding-inline-end:8px;gap:6px} :global([data-wcs="pages-auth"].country-trigger){min-width:74px;padding-inline-end:8px;gap:6px}
          .auth-actions{grid-template-columns:minmax(0,1fr)}
          .phone-control>input{padding-inline-start:10px}
          .country-row{gap:6px;padding-inline:6px} :global([data-wcs="pages-auth"].country-row){gap:6px;padding-inline:6px}
          .country-search input{padding-inline:4px}
        }
        @media(max-width:279px){
          .phone-control{flex-wrap:wrap}
          .country-picker{flex:0 0 100%}
          .phone-control>input{padding-inline-start:2px;flex:0 0 100%}
          .auth-actions{grid-template-columns:minmax(0,1fr)}
        }
        @media(prefers-reduced-motion:reduce){
          .phone-control,.code-control{transition:none}
        }
      `}</style>
    </>
  );
};

export default AuthPage;
