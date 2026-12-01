import React, { useEffect, useRef, useState } from 'react';

type Service = 'leave-review' | 'shipments-track';
type Props = { service: Service; token: string; orderNumber: string; onExpired: () => void; onClose: () => void; preview: React.ReactNode };
const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
const contracts: Record<Service, string> = { 'leave-review': 'F002-website-v1', 'shipments-track': 'F006-website-v1' };
const topics = [
  [ 'feature_request', "A feature I'd love" ], [ 'improvement', 'Something to improve' ],
  [ 'worked_well', 'Something I liked' ], [ 'other', 'Another thought' ],
] as const;

function clickKey (): string {
  return Array.from( crypto.getRandomValues( new Uint8Array( 16 ) ), value => value.toString( 16 ).padStart( 2, '0' ) ).join( '' );
}

export default function WebsiteNonpaymentJourney ( { service, token, orderNumber, onExpired, onClose, preview }: Props ): React.ReactElement {
  const [ available, setAvailable ] = useState( false );
  const [ loading, setLoading ] = useState( true );
  const [ idea, setIdea ] = useState( '' );
  const [ topic, setTopic ] = useState( '' );
  const [ phase, setPhase ] = useState<'edit' | 'pending' | 'retry' | 'saved'>( 'edit' );
  const [ notice, setNotice ] = useState( '' );
  const [ reference, setReference ] = useState( '' );
  const key = useRef( '' );
  const busy = useRef( false );
  const expired = useRef( onExpired );
  useEffect( () => { expired.current = onExpired; }, [ onExpired ] );
  useEffect( () => {
    const abort = new AbortController();
    setAvailable( false ); setLoading( true );
    const check = async () => {
      try {
        const response = await fetch( API, {
          method: 'POST', cache: 'no-store', signal: abort.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify( { action: 'website-nonpayment-readiness', service } ),
        } );
        if ( abort.signal.aborted ) return;
        if ( response.status === 401 ) { expired.current(); return; }
        const data = await response.json();
        if ( !abort.signal.aborted ) setAvailable( response.ok && data.contract === contracts[service] && data.available === true );
      } catch { /* A preview must remain disabled on an uncertain readiness read. */ }
      finally { if ( !abort.signal.aborted ) setLoading( false ); }
    };
    void check();
    return () => abort.abort();
  }, [ service, token ] );

  const track = service === 'shipments-track';
  const limit = track ? 300 : 2000;
  const valid = idea.trim().length > 0 && idea.trim().length <= limit && ( !track || !!orderNumber );
  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !available || !valid || busy.current || phase === 'saved' ) return;
    busy.current = true;
    setNotice( '' ); setPhase( 'pending' );
    try {
      if ( !key.current ) key.current = clickKey();
      const body = { action: 'website-nonpayment-submit', service, clickKey: key.current,
        ...( track ? { orderNumber, note: idea } : { topic, idea } ) };
      const response = await fetch( API, { method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify( body ) } );
      if ( response.status === 401 ) { setPhase( 'retry' ); expired.current(); return; }
      const data = await response.json().catch( () => null );
      if ( response.ok && data?.contract === contracts[service] && data.status === 'SUBMITTED'
        && typeof data.reference === 'string' && /^(WD-IDEA|WD-TRK)-[0-9A-F]{24}$/.test( data.reference ) ) {
        setReference( data.reference ); setPhase( 'saved' ); return;
      }
      // A definite validation refusal precedes every write. Other failures can
      // be ambiguous: retain the click key and immutable input for a safe retry.
      if ( response.status === 400 && data?.error === 'INVALID_FIELDS' ) {
        key.current = ''; setPhase( 'edit' ); setNotice( 'Check your details and try again.' ); return;
      }
      setPhase( 'retry' );
      setNotice( response.status === 429 ? 'Submission limit reached. Try again later with the same details.'
        : 'We could not confirm receipt. Retry this same submission; do not start another.' );
    } catch {
      setPhase( 'retry' ); setNotice( 'We could not confirm receipt. Retry this same submission.' );
    } finally { busy.current = false; }
  };

  if ( loading ) return <p role="status">Checking service availability…</p>;
  if ( !available ) return <>{ preview }</>;
  if ( phase === 'saved' ) return <div className="osf-fields">
    <p role="status">{ track ? 'Your tracking request has been received and linked for review.' : 'Thank you for sharing your idea with our team.' }</p>
    <div className="osf-linked"><span>{ track ? 'Linked to' : 'Reference' }</span><strong>{ track ? orderNumber : reference }</strong></div>
    <div className="osf-actions"><button type="button" className="osf-action" onClick={ onClose }>Done</button></div>
  </div>;
  const locked = phase === 'pending' || phase === 'retry';
  return <form className="osf-fields" onSubmit={ submit }>
    { track ? <p className="osf-copy">Add any tracking reference or delivery details you have.</p>
      : <>
        <p className="osf-copy">Share a feature you wish existed, a simpler way to do something, or an experience worth building on.</p>
        <p className="osf-copy">Your ideas can help shape what comes next. Shared with our team.</p>
        <fieldset className="osf-fields" disabled={ locked }>
          <legend>What&apos;s on your mind? (optional)</legend>
          { topics.map( ( [ value, label ] ) => <label key={ value }>
            <input type="radio" name="topic" value={ value } checked={ topic === value } onChange={ () => setTopic( value ) } /> { label }
          </label> ) }
        </fieldset>
      </> }
    <label className="osf-field"><span>{ track ? 'Note' : 'Your thought' }</span>
      <textarea rows={ 4 } maxLength={ limit } required value={ idea } disabled={ locked || ( track && !orderNumber ) }
        onChange={ event => setIdea( event.target.value ) } />
      <small>{ idea.length } / { limit }</small>
    </label>
    { !track && <p className="osf-copy">Tap Submit idea to send it to our team.</p> }
    { notice && <p className="osf-notice" role="alert">{ notice }</p> }
    <div className="osf-actions">
      <button type="submit" className="osf-action" disabled={ !valid || phase === 'pending' }>{ phase === 'pending' ? 'Submitting…' : phase === 'retry' ? 'Retry same submission' : track ? 'Submit request' : 'Submit idea' }</button>
      <button type="button" className="osf-action" disabled={ locked } onClick={ onClose }>Cancel</button>
    </div>
  </form>;
}
