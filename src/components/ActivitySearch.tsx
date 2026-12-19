import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { API_BASE } from '../config/constants';
import SearchableLocationField, { type LocationSearchStatus } from './ui/SearchableLocationField';
import Select, { type SelectOption } from './ui/Select';
import Button from './ui/Button';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import {
  descriptionBlocks, errorMessage, formatPrice, imageAllowedByCsp, keyedActivities, leadImage, locatorFor,
  recommendBody, safeBookingUrl, splitList, teaser, topActivitiesQuery,
  type Activity, type City,
} from '../lib/activities';

const CLIENT = { 'X-Wecare-Client': 'activity-search' };
const TRAVELLERS: SelectOption[] = [
  { value: '', label: 'Any' }, { value: 'solo', label: 'Solo' }, { value: 'couple', label: 'Couple' },
  { value: 'family', label: 'Family' }, { value: 'group', label: 'Group' },
];
const CURRENCIES: SelectOption[] = [ { value: '', label: 'Provider default' } ].concat(
  [ 'INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD' ].map( code => ( { value: code, label: code } ) ) );

type Status = 'idle' | 'loading' | 'done' | 'error';

async function call( url: string, init?: RequestInit ): Promise<{ ok: boolean; body: Record<string, unknown>; message: string }> {
  try {
    const response = await fetch( url, init );
    const body = ( await response.json().catch( () => ( {} ) ) ) as Record<string, unknown>;
    if ( response.ok ) return { ok: true, body, message: '' };
    const wait = Number( response.headers.get( 'Retry-After' ) ?? body.retryAfterSeconds );
    return { ok: false, body, message: errorMessage( response.status, body.error, Number.isFinite( wait ) ? wait : undefined ) };
  } catch {
    return { ok: false, body: {}, message: errorMessage( 0, '' ) };
  }
}

function ActivityCard( { activity }: { activity: Activity } ) {
  const [ detail, setDetail ] = useState<Activity | null>( null );
  const [ open, setOpen ] = useState( false );
  const [ note, setNote ] = useState( '' );
  const panel = useId();
  const image = leadImage( activity );
  const booking = safeBookingUrl( activity.bookingUrl );
  const price = formatPrice( activity );
  const shown = detail || activity;
  const toggle = async () => {
    const next = !open;
    setOpen( next );
    if ( !next || detail ) return;
    setNote( 'Loading details…' );
    const result = await call( `${ API_BASE }/travel/activities/${ activity.productId }`, { headers: CLIENT } );
    if ( !result.ok ) { setNote( result.message ); return; }
    setDetail( ( result.body.activity as Activity ) || null ); setNote( '' );
  };
  const blocks = open ? descriptionBlocks( shown.description ) : [];
  const lists: [ string, string[] ][] = open ? [
    [ 'Highlights', splitList( shown.experienceHighlights ) ],
    [ 'Included', splitList( shown.modalitiesIncluded ) ],
    [ 'Not included', splitList( shown.modalitiesExcluded ) ],
    [ 'Good to know', [ ...splitList( shown.modalitiesAdditionalInfo ), ...splitList( shown.additionalInformation?.unstructured_data ) ] ],
    [ 'Cancellation', splitList( shown.cancellationCutOff ) ],
  ] : [];
  return (
    <li className="act-card">
      { image && imageAllowedByCsp( image.url ) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="act-photo" src={ image.url } alt="" loading="lazy" referrerPolicy="no-referrer" width={ 320 } height={ 200 } />
      ) }
      <div className="act-body">
        <h3>{ activity.title || 'Activity' }</h3>
        <p className="act-meta">
          { [ activity.cityName, activity.duration, typeof activity.rating === 'number' ? `${ activity.rating.toFixed( 1 ) }★${ activity.numberOfRatings ? ` (${ activity.numberOfRatings })` : '' }` : '' ].filter( Boolean ).join( ' · ' ) }
        </p>
        { !open && teaser( activity.description ) && <p className="act-teaser">{ teaser( activity.description ) }</p> }
        { price && <p className="act-price">{ price }{ activity.pricingUnit === 'PER_PERSON' ? ' per person' : '' }</p> }
        { open && (
          <div id={ panel } className="act-detail">
            { blocks.map( ( block, i ) => block.kind === 'li' ? <p key={ i } className="act-li">{ block.text }</p> : <p key={ i }>{ block.text }</p> ) }
            { lists.filter( ( [ , items ] ) => items.length ).map( ( [ heading, items ] ) => (
              <div key={ heading }><h4>{ heading }</h4><ul>{ items.map( ( item, i ) => <li key={ i }>{ item }</li> ) }</ul></div>
            ) ) }
          </div>
        ) }
        { note && <p role="status" className="act-note">{ note }</p> }
        <div className="act-actions">
          <Button type="button" variant="secondary" size="sm" aria-expanded={ open } aria-controls={ open ? panel : undefined } onClick={ toggle }>{ open ? 'Hide details' : 'Details' }</Button>
          { booking && <a className="act-book" href={ booking } target="_blank" rel="noopener noreferrer">Check availability and book<span className="act-sr"> (opens the provider site)</span></a> }
        </div>
      </div>
      <style jsx>{`
        .act-card{display:grid;gap:12px;padding:16px;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px);list-style:none;min-width:0}
        .act-photo{width:100%;height:auto;aspect-ratio:8/5;object-fit:cover;border-radius:12px;background:rgba(26,26,26,.06)}
        .act-body{display:grid;gap:8px;min-width:0}
        h3{margin:0;font-size:var(--public-supporting-size,16px);line-height:1.35}
        h4{margin:8px 0 4px;font-size:var(--public-meta-size,14px)}
        p{margin:0;overflow-wrap:anywhere;line-height:1.5}
        .act-meta,.act-note{font-size:var(--public-meta-size,14px);color:var(--public-body,inherit)}
        .act-price{font-weight:700}
        .act-detail{display:grid;gap:8px}
        .act-detail ul{margin:0;padding-left:20px}
        .act-actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
        .act-book{font-weight:700}
        .act-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
      `}</style>
    </li>
  );
}

const cityLabel = ( city: City ) => [ city.name, city.countryCode ].filter( Boolean ).join( ', ' );

export default function ActivitySearch() {
  const id = useId();
  const [ text, setText ] = useState( '' );
  const [ hits, setHits ] = useState<City[]>( [] );
  const [ open, setOpen ] = useState( false );
  const [ active, setActive ] = useState( 0 );
  const [ fieldStatus, setFieldStatus ] = useState<LocationSearchStatus>( 'idle' );
  const [ city, setCity ] = useState<City | null>( null );
  const [ interests, setInterests ] = useState( '' );
  const [ traveller, setTraveller ] = useState( '' );
  const [ budget, setBudget ] = useState( '' );
  const [ currency, setCurrency ] = useState( '' );
  const [ status, setStatus ] = useState<Status>( 'idle' );
  const [ message, setMessage ] = useState( '' );
  const [ top, setTop ] = useState<Activity[]>( [] );
  const [ recommended, setRecommended ] = useState<Activity[]>( [] );
  const [ heading, setHeading ] = useState( '' );
  const seq = useRef( 0 );
  const run = useRef( 0 );
  const timer = useRef<number | undefined>( undefined );
  useEffect( () => () => window.clearTimeout( timer.current ), [] );

  const search = useCallback( ( raw: string ) => {
    const mine = ++seq.current;
    window.clearTimeout( timer.current );
    const keyword = raw.split( ',' )[ 0 ].trim();
    if ( keyword.length < 3 ) { setHits( [] ); setFieldStatus( 'idle' ); return; }
    setFieldStatus( 'searching' );
    timer.current = window.setTimeout( async () => {
      const result = await call( `${ API_BASE }/travel/cities?keyword=${ encodeURIComponent( keyword ) }`, { headers: CLIENT } );
      if ( mine !== seq.current ) return;
      if ( !result.ok ) { setHits( [] ); setFieldStatus( 'unavailable' ); return; }
      const cities = ( Array.isArray( result.body.cities ) ? result.body.cities : [] ) as City[];
      setHits( cities ); setActive( 0 ); setFieldStatus( cities.length ? 'idle' : 'no-results' );
    }, 260 );
  }, [] );

  const choose = ( picked: City ) => { setCity( picked ); setText( '' ); setHits( [] ); setOpen( false ); setFieldStatus( 'idle' ); };

  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !city ) { setStatus( 'error' ); setMessage( 'Choose a destination first.' ); return; }
    const mine = ++run.current;
    const locator = locatorFor( city );
    const wantsRecommendations = Boolean( interests.trim() || traveller || budget.trim() );
    setStatus( 'loading' ); setMessage( '' ); setTop( [] ); setRecommended( [] ); setHeading( cityLabel( city ) );
    const [ topReply, recReply ] = await Promise.all( [
      call( `${ API_BASE }/travel/activities?${ topActivitiesQuery( locator, currency ) }`, { headers: CLIENT } ),
      wantsRecommendations
        ? call( `${ API_BASE }/travel/activities/recommend`, {
          method: 'POST', headers: { ...CLIENT, 'Content-Type': 'application/json' },
          body: JSON.stringify( recommendBody( locator, { interests, travelerType: traveller, maxPrice: budget, currency } ) ),
        } )
        : Promise.resolve( null ),
    ] );
    if ( mine !== run.current ) return;
    const topList = topReply.ok ? keyedActivities( topReply.body.activities ) : [];
    const topIds = new Set( topList.map( item => item.productId ) );
    const recList = recReply?.ok ? keyedActivities( recReply.body.activities ).filter( item => !topIds.has( item.productId ) ) : [];
    setTop( topList ); setRecommended( recList );
    if ( !topReply.ok && ( !recReply || !recReply.ok ) ) { setStatus( 'error' ); setMessage( topReply.message ); return; }
    setStatus( 'done' );
    if ( !topReply.ok ) setMessage( topReply.message );
    else if ( recReply && !recReply.ok ) setMessage( `Top activities are shown. ${ recReply.message }` );
  };

  const results = hits.map( item => ( {
    name: cityLabel( item ),
    addr: [ item.iataCode, item.airports?.length ? `${ item.airports.length } airport${ item.airports.length > 1 ? 's' : '' }` : 'No airport' ].filter( Boolean ).join( ' · ' ),
    city: item,
  } ) );
  const empty = status === 'done' && !top.length && !recommended.length;

  return (
    <section className="act-search" aria-labelledby="act-search-title">
      <h2 id="act-search-title">Find things to do</h2>
      <form role="search" aria-label="Find activities" onSubmit={ submit } noValidate data-public-task-frame-exempt="Read-only activity search; results are informational and booking happens on the provider site, not here.">
        <SearchableLocationField
          size="standard"
          label="Destination"
          ariaLabel={ city ? `Destination: ${ cityLabel( city ) }` : 'Destination' }
          value={ text }
          placeholder={ city ? cityLabel( city ) : 'City or town, in English' }
          selectedPlaceholder={ Boolean( city ) }
          onChange={ next => { setText( next ); setOpen( true ); search( next ); } }
          onFocus={ () => { if ( hits.length ) setOpen( true ); } }
          onKeyDown={ event => {
            if ( event.nativeEvent.isComposing ) return;
            if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) { event.preventDefault(); setOpen( true ); if ( hits.length ) setActive( ( active + ( event.key === 'ArrowDown' ? 1 : -1 ) + hits.length ) % hits.length ); }
            else if ( event.key === 'Enter' && open && hits[ active ] ) { event.preventDefault(); choose( hits[ active ] ); }
            else if ( event.key === 'Escape' ) setOpen( false );
          } }
          listId={ id + '-list' }
          optionIdPrefix={ id + '-opt-' }
          listLabel="Destination suggestions"
          open={ open }
          results={ results }
          activeIndex={ active }
          onActiveIndexChange={ setActive }
          onChoose={ result => choose( result.city ) }
          status={ fieldStatus }
          unavailableText="Destination search is unavailable. Try again."
          onClear={ () => { setText( '' ); setHits( [] ); setFieldStatus( 'idle' ); setCity( null ); } }
          onTranscript={ transcript => { setText( transcript ); setOpen( true ); search( transcript ); } }
          voiceAriaLabel="Say a destination"
        />
        <div className="act-filters">
          <div data-public-search-field="standard">
            <PublicSearchLabel>Interests (optional)</PublicSearchLabel>
            <input type="search" aria-label="Interests, separated by commas" autoComplete="off" maxLength={ 120 } placeholder="e.g. food, art, live music" value={ interests } onChange={ event => setInterests( event.currentTarget.value ) } />
            <PublicSearchAccessories query={ interests } onClear={ () => setInterests( '' ) } onTranscript={ value => setInterests( value.slice( 0, 120 ) ) } ariaLabel="Say your interests" />
          </div>
          <Select label="Travelling as" options={ TRAVELLERS } value={ traveller } onChange={ setTraveller } />
          <div data-public-search-field="standard">
            <PublicSearchLabel>Budget per activity (optional)</PublicSearchLabel>
            <input type="text" inputMode="decimal" aria-label="Highest price per activity" autoComplete="off" maxLength={ 7 } placeholder="e.g. 150" value={ budget } onChange={ event => setBudget( event.currentTarget.value.replace( /[^0-9.]/g, '' ) ) } />
          </div>
          <Select label="Currency" options={ CURRENCIES } value={ currency } onChange={ setCurrency } />
        </div>
        <Button type="submit" variant="primary" size="md" disabled={ status === 'loading' }>{ status === 'loading' ? 'Searching…' : 'Find activities' }</Button>
      </form>
      <div role="status" aria-live="polite" className="act-status">
        { status === 'loading' && <p>Looking for activities…</p> }
        { status === 'error' && <p role="alert">{ message }</p> }
        { status === 'done' && message && <p>{ message }</p> }
        { empty && !message && <p>No activities found for this destination yet. Try a nearby larger city.</p> }
      </div>
      { top.length > 0 && (
        <div>
          <h3>Top activities in { heading }</h3>
          <ul className="act-grid">{ top.map( item => <ActivityCard key={ item.productId } activity={ item } /> ) }</ul>
        </div>
      ) }
      { recommended.length > 0 && (
        <div>
          <h3>Recommended for your trip</h3>
          <ul className="act-grid">{ recommended.map( item => <ActivityCard key={ item.productId } activity={ item } /> ) }</ul>
        </div>
      ) }
      { ( top.length > 0 || recommended.length > 0 ) && (
        <p className="act-fine">Prices and availability come from the activity provider and can change. Booking happens on the provider&apos;s own site.</p>
      ) }
      <style jsx>{`
        .act-search{display:grid;gap:16px;margin-block:32px;min-width:0}
        .act-search :global(form){display:grid;gap:16px}
        .act-filters{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
        .act-grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr));margin:12px 0 0;padding:0}
        .act-status p{margin:0}
        .act-fine{margin:0;font-size:var(--public-meta-size,14px)}
      `}</style>
    </section>
  );
}
