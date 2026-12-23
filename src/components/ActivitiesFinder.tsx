import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { API_BASE } from '../config/constants';
import SearchableLocationField, { type LocationSearchStatus } from './ui/SearchableLocationField';
import Select, { type SelectOption } from './ui/Select';
import Button from './ui/Button';
import Modal from './ui/Modal';
import ReferenceId from './flight/ReferenceId';
import ActivityRequest from './ActivityRequest';
import { customerSearchAccess } from '../lib/customerSearchAccess';
import { saveActivityResume, takeActivityResume } from '../lib/activityResume';
import { searchReference } from '../lib/searchReference';
import {
  formatPrice, pickPhoto, splitList, truncate,
  type Activity,
} from '../lib/activityContent';

interface Airport { iataCode: string; name: string }
interface City {
  key: string; name: string; countryCode: string; iataCode?: string; lat?: number; lon?: number; airports: Airport[];
}
type Purifier = { sanitize: ( html: string, config?: Record<string, unknown> ) => string };
type Mode = { kind: 'top' } | { kind: 'recommend' } | { kind: 'similar'; seed: Activity };

const CURRENCY = 'INR';
const INTERESTS: SelectOption[] = [
  { value: '', label: 'Anything' }, { value: 'food and drink', label: 'Food and drink' },
  { value: 'culture and history', label: 'Culture and history' }, { value: 'nature and outdoors', label: 'Nature and outdoors' },
  { value: 'adventure', label: 'Adventure' }, { value: 'art', label: 'Art' }, { value: 'live music', label: 'Live music' },
  { value: 'kid-friendly', label: 'Kid-friendly' }, { value: 'wellness and spa', label: 'Wellness and spa' },
];
const TRAVELERS: SelectOption[] = [
  { value: '', label: 'Anyone' }, { value: 'solo', label: 'Solo' }, { value: 'couple', label: 'Couple' },
  { value: 'family', label: 'Family' }, { value: 'group', label: 'Group' },
];
const ERRORS: Record<string, string> = {
  destination_not_found: 'We could not find that destination. Pick a city from the list, or try a larger nearby city.',
  destination_not_covered: 'There are no listed activities for that destination yet. Try a larger nearby city.',
  unsupported_currency: 'Prices are not available in this currency right now. Please try again later.',
  daily_cap_exceeded: 'The search limit for today has been reached. Please try again tomorrow.',
  busy: 'The activities service is busy. Please try again in a moment.',
};
/** Decodes entities in already-sanitized markup; DOMParser never runs scripts or loads resources. */
const plainText = ( html: string ) => new DOMParser().parseFromString( html, 'text/html' ).body.textContent || '';
const errorText = ( code?: string ) => ( code && ERRORS[ code ] ) || 'Activities are unavailable right now. Please try again.';

/** Airport-less towns are searched by coordinates with a small radius; their name returns a wider region. */
const locator = ( city: City ): Record<string, string | number> => {
  if ( city.iataCode ) return { iataCode: city.iataCode };
  if ( city.lat !== undefined && city.lon !== undefined ) return { lat: city.lat, lon: city.lon, radius: 15 };
  return { cityName: city.name };
};
const cityLabel = ( city: City ) => city.name + ( city.iataCode ? ` (${ city.iataCode })` : '' );
const cityNote = ( city: City ) => [
  city.countryCode,
  city.airports.length ? `${ city.airports.slice( 0, 3 ).map( a => a.iataCode ).join( ', ' ) } airport${ city.airports.length > 1 ? 's' : '' }` : 'No airport of its own',
].join( ' · ' );

const SIGN_IN = '/auth/?return=%2Felsewhere%2Factivities%2F';
async function api<T>( path: string, init?: RequestInit ): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch( `${ API_BASE }${ path }`, { ...init, headers: { 'X-Wecare-Client': 'activities', ...( init?.headers || {} ) } } );
    const body = await response.json().catch( () => ( {} ) );
    if ( !response.ok ) return { ok: false, error: String( body?.error || response.status ) };
    return { ok: true, data: body as T };
  } catch { return { ok: false, error: 'network' }; }
}

function CityField( { value, onPick }: { value: City | null; onPick: ( city: City | null ) => void } ) {
  const id = useId();
  const [ text, setText ] = useState( '' );
  const [ hits, setHits ] = useState<City[]>( [] );
  const [ open, setOpen ] = useState( false );
  const [ active, setActive ] = useState( 0 );
  const [ status, setStatus ] = useState<LocationSearchStatus>( 'idle' );
  const seq = useRef( 0 );
  const timer = useRef<number | undefined>( undefined );
  useEffect( () => () => window.clearTimeout( timer.current ), [] );
  const search = useCallback( ( raw: string ) => {
    const mine = ++seq.current;
    window.clearTimeout( timer.current );
    const keyword = raw.split( ',' )[ 0 ].trim();
    if ( keyword.replace( /[^A-Za-z]/g, '' ).length < 3 ) { setHits( [] ); setStatus( 'idle' ); return; }
    setStatus( 'searching' );
    timer.current = window.setTimeout( async () => {
      const reply = await api<{ cities: City[] }>( `/travel/cities?keyword=${ encodeURIComponent( keyword ) }` );
      if ( mine !== seq.current ) return;
      if ( !reply.ok ) { setHits( [] ); setStatus( reply.error.startsWith( 'keyword' ) ? 'no-results' : 'unavailable' ); return; }
      setHits( reply.data.cities ); setActive( 0 ); setStatus( reply.data.cities.length ? 'idle' : 'no-results' );
    }, 350 );
  }, [] );
  const results = hits.map( city => ( { name: cityLabel( city ), addr: cityNote( city ), city } ) );
  const choose = ( city: City ) => { onPick( city ); setText( '' ); setHits( [] ); setOpen( false ); setStatus( 'idle' ); };
  return (
    <SearchableLocationField
      className="act-city"
      size="standard"
      label="Where to"
      ariaLabel={ value ? `Where to: ${ cityLabel( value ) }` : 'Where to' }
      value={ text }
      placeholder={ value ? cityLabel( value ) : 'Type a city, at least 3 letters' }
      selectedPlaceholder={ Boolean( value ) }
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
      status={ status }
      unavailableText="City search is unavailable. Try again."
      onClear={ () => { setText( '' ); setHits( [] ); setStatus( 'idle' ); onPick( null ); } }
      hideProviderCredit
    />
  );
}

function ListBlock( { title, text }: { title: string; text?: string } ) {
  const items = splitList( text );
  if ( !items.length ) return null;
  return <section className="act-block"><h3>{ title }</h3><ul>{ items.map( ( item, i ) => <li key={ i }>{ item }</li> ) }</ul></section>;
}

function Card( { activity, purify, onDetail, onSimilar, onRequest }: {
  activity: Activity; purify: Purifier | null; onDetail: ( a: Activity ) => void; onSimilar: ( a: Activity ) => void; onRequest?: ( a: Activity ) => void;
} ) {
  const photo = pickPhoto( activity.galleryImages );
  const [ broken, setBroken ] = useState( false );
  // ALLOWED_TAGS [] reduces supplier HTML to text, so the teaser is plain, sanitized text.
  const teaser = purify && activity.description ? truncate( plainText( purify.sanitize( activity.description, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] } ) ), 150 ) : '';
  const price = formatPrice( activity );
  const meta = [ activity.duration, activity.rating ? `★ ${ activity.rating.toFixed( 1 ) }${ activity.numberOfRatings ? ` (${ activity.numberOfRatings })` : '' }` : '' ].filter( Boolean );
  return (
    <li className="act-card">
      { photo && !broken && (
        // eslint-disable-next-line @next/next/no-img-element -- third-party supplier photo, exported site has no image optimizer
        <img className="act-photo" src={ photo.url } alt={ activity.title || 'Activity photo' } loading="lazy" decoding="async" width={ 400 } height={ 300 } referrerPolicy="no-referrer" onError={ () => setBroken( true ) } />
      ) }
      <div className="act-body">
        <h3>{ activity.title || 'Activity' }</h3>
        { meta.length > 0 && <p className="act-meta">{ meta.join( ' · ' ) }</p> }
        { teaser && <p className="act-teaser">{ teaser }</p> }
        { price && <p className="act-price">{ price }</p> }
        <div className="act-actions">
          <Button variant="secondary" size="sm" glyph={ false } onClick={ () => onDetail( activity ) }>Details</Button>
          <Button variant="ghost" size="sm" glyph={ false } onClick={ () => onSimilar( activity ) }>Similar</Button>
          { onRequest && <Button variant="ghost" size="sm" glyph={ false } onClick={ () => onRequest( activity ) }>Ask us to arrange</Button> }
          { activity.bookingUrl && (
            <a className="act-book" href={ activity.bookingUrl } target="_blank" rel="noopener noreferrer">Book on provider site<span className="act-sr"> (opens in a new tab)</span></a>
          ) }
        </div>
      </div>
      <style jsx>{`
        .act-card{display:grid;grid-template-rows:auto 1fr;min-width:0;overflow:hidden;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px);list-style:none;background:var(--public-bg,#fff)}
        .act-photo{display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;background:var(--public-hairline,rgba(26,26,26,.08))}
        .act-body{display:grid;gap:8px;align-content:start;padding:16px;min-width:0}
        .act-body h3{margin:0;font-size:1.0625rem;overflow-wrap:anywhere}
        .act-meta,.act-teaser,.act-price{margin:0}
        .act-meta{font-size:var(--public-meta-size,14px)}
        .act-price{font-weight:600}
        .act-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px}
        .act-book{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:999px;background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a);font-weight:600;text-decoration:none}
        .act-book:focus-visible{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
        .act-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      `}</style>
    </li>
  );
}

function Detail( { activity, loading, error, purify, onSimilar }: {
  activity: Activity | null; loading: boolean; error: string; purify: Purifier | null; onSimilar: ( a: Activity ) => void;
} ) {
  if ( loading ) return <p role="status">Loading details…</p>;
  if ( error ) return <p role="alert">{ error }</p>;
  if ( !activity ) return null;
  const photo = pickPhoto( activity.galleryImages );
  const html = purify && activity.description
    ? purify.sanitize( activity.description, { ALLOWED_TAGS: [ 'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'h3', 'h4', 'div', 'span' ], ALLOWED_ATTR: [] } )
    : '';
  const price = formatPrice( activity );
  const facts = [ activity.duration, activity.guideLanguages?.length ? `Guide: ${ activity.guideLanguages.join( ', ' ) }` : '',
    activity.instantConfirmation ? 'Instant confirmation' : '', activity.skipTheLine ? 'Skip the line' : '', activity.address ].filter( Boolean );
  const extra = [ activity.modalitiesAdditionalInfo, activity.additionalInformation?.unstructured_data ].filter( Boolean ).join( '/n' );
  return (
    <div className="act-detail">
      { photo && (
        // eslint-disable-next-line @next/next/no-img-element -- third-party supplier photo
        <img className="act-hero" src={ photo.url } alt={ activity.title || 'Activity photo' } width={ 640 } height={ 360 } referrerPolicy="no-referrer" />
      ) }
      { ( price || facts.length > 0 ) && <p className="act-facts">{ [ price, ...facts ].filter( Boolean ).join( ' · ' ) }</p> }
      { html && <div className="act-desc" dangerouslySetInnerHTML={ { __html: html } } /> }
      <ListBlock title="Highlights" text={ activity.experienceHighlights } />
      <ListBlock title="Included" text={ activity.modalitiesIncluded } />
      <ListBlock title="Not included" text={ activity.modalitiesExcluded } />
      <ListBlock title="Good to know" text={ extra } />
      <ListBlock title="Cancellation" text={ activity.cancellationCutOff } />
      <div className="act-actions">
        { activity.bookingUrl && (
          <a className="act-book" href={ activity.bookingUrl } target="_blank" rel="noopener noreferrer">Book on provider site<span className="act-sr"> (opens in a new tab)</span></a>
        ) }
        <Button variant="secondary" size="sm" glyph={ false } onClick={ () => onSimilar( activity ) }>Similar activities</Button>
      </div>
      <style jsx>{`
        .act-detail{display:grid;gap:14px;min-width:0}
        .act-hero{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:var(--public-picker-radius,16px)}
        .act-facts{margin:0;font-size:var(--public-meta-size,14px)}
        .act-desc{overflow-wrap:anywhere}
        .act-desc :global(p){margin:0 0 8px}
        .act-detail :global(.act-block h3){margin:0 0 4px;font-size:1rem}
        .act-detail :global(.act-block ul){margin:0;padding-inline-start:20px;display:grid;gap:4px}
        .act-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
        .act-book{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:999px;background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a);font-weight:600;text-decoration:none}
        .act-book:focus-visible{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
        .act-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      `}</style>
    </div>
  );
}

export default function ActivitiesFinder() {
  const router = useRouter();
  const [ city, setCity ] = useState<City | null>( null );
  const [ interest, setInterest ] = useState( '' );
  const [ traveler, setTraveler ] = useState( '' );
  const [ activities, setActivities ] = useState<Activity[] | null>( null );
  const [ heading, setHeading ] = useState( '' );
  const [ loading, setLoading ] = useState( false );
  const [ error, setError ] = useState( '' );
  const [ purify, setPurify ] = useState<Purifier | null>( null );
  const [ open, setOpen ] = useState<Activity | null>( null );
  const [ detail, setDetail ] = useState<Activity | null>( null );
  const [ detailLoading, setDetailLoading ] = useState( false );
  const [ detailError, setDetailError ] = useState( '' );
  const [ searchId, setSearchId ] = useState( '' );
  const [ requesting, setRequesting ] = useState<Activity | null>( null );
  const searchSeq = useRef( 0 );
  const detailSeq = useRef( 0 );
  const lastCity = useRef<City | null>( null );

  // DOMPurify needs a DOM: load it client-side only, never during the static export.
  useEffect( () => {
    let live = true;
    import( 'dompurify' ).then( module => {
      // The default export is a ready instance in a browser and a factory otherwise; bind the factory to this window.
      const exported = module.default as unknown as Purifier & ( ( root: Window ) => Purifier );
      const instance = typeof exported.sanitize === 'function' ? exported : exported( window );
      if ( live && typeof instance.sanitize === 'function' ) setPurify( () => instance ); // updater form: the instance is itself a function
    } ).catch( () => {} );
    return () => { live = false; };
  }, [] );

  // After sign-in the destination and filters are refilled once; the visitor searches explicitly.
  const resumed = useRef( false );
  useEffect( () => {
    if ( resumed.current ) return;
    resumed.current = true;
    const saved = takeActivityResume();
    if ( !saved ) return;
    void Promise.resolve().then( () => {
      setCity( { key: 'resume', ...saved.city, airports: [] } );
      setInterest( saved.interest ); setTraveler( saved.traveler );
    } );
  }, [] );
  const run = useCallback( async ( target: City, mode: Mode ) => {
    const mine = ++searchSeq.current;
    setLoading( true ); setError( '' ); setSearchId( '' );
    lastCity.current = target;
    const signIn = () => {
      setLoading( false );
      saveActivityResume( { city: { name: target.name, countryCode: target.countryCode, iataCode: target.iataCode, lat: target.lat, lon: target.lon }, interest, traveler } );
      void router.push( SIGN_IN ).catch( () => setError( 'Could not open sign-in. Please try again.' ) );
    };
    const access = await customerSearchAccess();
    if ( mine !== searchSeq.current ) return;
    if ( access.kind === 'auth' ) { signIn(); return; }
    if ( access.kind !== 'ready' ) { setLoading( false ); setError( 'We could not check your customer details. Try again.' ); return; }
    const base = locator( target );
    const body: Record<string, unknown> = { mode: mode.kind, currency: CURRENCY, ...base };
    if ( mode.kind !== 'top' ) body.maxRecommendations = 10;
    if ( mode.kind === 'similar' ) { body.title = mode.seed.title; body.excludeProductId = mode.seed.productId; }
    else if ( mode.kind === 'recommend' ) {
      if ( interest ) body.interests = [ interest ];
      if ( traveler ) body.travelerType = traveler;
    }
    const reply = await api<{ activities: Activity[]; activitySearchId?: string }>( '/travel/activities/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ access.accessToken }` }, body: JSON.stringify( body ),
    } );
    if ( mine !== searchSeq.current ) return;
    if ( !reply.ok && reply.error === 'VERIFICATION_REQUIRED' ) { signIn(); return; }
    setLoading( false );
    if ( !reply.ok ) { setActivities( null ); setError( errorText( reply.error ) ); return; }
    setSearchId( searchReference( reply.data.activitySearchId ) || '' );
    setHeading( mode.kind === 'similar' ? `Similar to ${ mode.seed.title || 'this activity' }` : `Things to do in ${ target.name }` );
    setActivities( reply.data.activities.filter( a => Number.isInteger( a.productId ) ) );
  }, [ interest, traveler, router ] );

  const submit = ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !city ) { setError( 'Choose a city from the suggestions first.' ); return; }
    setOpen( null );
    void run( city, interest || traveler ? { kind: 'recommend' } : { kind: 'top' } );
  };
  const similar = ( seed: Activity ) => {
    const target = city || lastCity.current;
    if ( !target ) return;
    setOpen( null );
    void run( target, { kind: 'similar', seed } );
  };
  const showDetail = async ( activity: Activity ) => {
    const mine = ++detailSeq.current;
    setOpen( activity ); setDetail( null ); setDetailError( '' ); setDetailLoading( true );
    const reply = await api<{ activity: Activity }>( `/travel/activities/${ activity.productId }` );
    if ( mine !== detailSeq.current ) return;
    setDetailLoading( false );
    if ( !reply.ok ) {
      setDetailError( reply.error === 'no_longer_available' ? 'This activity is no longer available.' : errorText( reply.error ) );
      return;
    }
    // Get product has no currency parameter and answers in the product's stored currency (EUR), so
    // the price and booking link stay those of the INR search result the visitor clicked.
    const { minPrice, maxPrice, priceCurrency, pricingUnit, bookingUrl } = activity;
    setDetail( { ...reply.data.activity, minPrice, maxPrice, priceCurrency, pricingUnit, bookingUrl } );
  };

  return (
    <section className="act-finder" aria-labelledby="act-finder-title">
      <h2 id="act-finder-title">Find things to do</h2>
      <form onSubmit={ submit } noValidate data-public-task-frame-exempt="Search form with live results below; the signed-in search is recorded and the request form uses its own task frame.">
        <div className="act-fields">
          <CityField value={ city } onPick={ next => { setCity( next ); setError( '' ); } } />
          <Select label="Interest" value={ interest } onChange={ setInterest } options={ INTERESTS } />
          <Select label="Travelling as" value={ traveler } onChange={ setTraveler } options={ TRAVELERS } />
        </div>
        <div className="act-submit"><Button type="submit" variant="primary" loading={ loading }>Find things to do</Button></div>
      </form>
      <p className="act-fine">Listings and prices come from our travel data partner and are shown in { CURRENCY }. Availability and the final price are confirmed on the provider&apos;s booking site.</p>
      <div aria-live="polite">
        { error && <p className="act-error" role="alert">{ error }</p> }
        { activities && !error && (
          <>
            <h3 className="act-heading">{ heading }</h3>
            <ReferenceId label="Activity search ID" value={ searchId } />
            { activities.length === 0
              ? <p>No activities matched. Try a different interest or a larger nearby city.</p>
              : <ul className="act-grid">{ activities.map( a => <Card key={ a.productId } activity={ a } purify={ purify } onDetail={ showDetail } onSimilar={ similar } onRequest={ searchId ? setRequesting : undefined } /> ) }</ul> }
          </>
        ) }
      </div>
      <Modal isOpen={ Boolean( open ) } onClose={ () => { detailSeq.current++; setOpen( null ); } } title={ open?.title || 'Activity details' } size="lg" appearance="public">
        <Detail activity={ detail } loading={ detailLoading } error={ detailError } purify={ purify } onSimilar={ similar } />
      </Modal>
      { requesting && searchId && <ActivityRequest key={ requesting.productId } activity={ requesting } searchId={ searchId } close={ () => setRequesting( null ) } /> }
      <style jsx>{`
        .act-finder{display:grid;gap:16px;margin-block:32px;min-width:0}
        .act-finder h2,.act-heading{margin:0}
        form{display:grid;gap:16px;min-width:0}
        .act-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;align-items:start}
        .act-finder :global(.act-city input::-webkit-search-cancel-button),.act-finder :global(.act-city input::-webkit-search-decoration){display:none;-webkit-appearance:none}
        .act-fine{margin:0;font-size:var(--public-meta-size,14px)}
        .act-error{margin:0}
        .act-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr));gap:16px;margin:12px 0 0;padding:0}
      `}</style>
    </section>
  );
}
