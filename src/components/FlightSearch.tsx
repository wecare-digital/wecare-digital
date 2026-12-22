import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { API_BASE } from '../config/constants';
import { searchReference } from '../lib/searchReference';
import { customerSearchAccess } from '../lib/customerSearchAccess';
import { saveFlightResume, takeFlightResume } from './flight/resume';
import { restoreRejectedSession } from '../lib/customerAuth';
import { withBrowserDeadline } from '../lib/browserDeadline';
import PublicNotice from './public/PublicNotice';
import SearchableLocationField, { type LocationSearchStatus } from './ui/SearchableLocationField';
import DateField from './ui/DateField';
import Select, { type SelectOption } from './ui/Select';
import Radio from './ui/Radio';
import Button from './ui/Button';
import ActionLink from './ui/ActionLink';
import StatusBadge from './ui/StatusBadge';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import FlightFilters from './flight/FlightFilters';
import { EMPTY_FILTERS, applyFlightFilters, lowestVisibleFare, type FlightFilterState } from './flight/filters';
import { sharedIntent } from './flight/intent';
import { parseFlightQuery } from './flight/parseQuery';
import { distanceText, geoIssue, issueText, nearbyLabel, nearestQuery, parseNearest, statusIssue, type LocateIssue, type NearbyAirport } from './flight/nearest';
import PlanTripCard from './flight/PlanTripCard';
import { parseSearchToken, datesStillValid } from './flight/link';
import ShareToWhatsApp from './flight/ShareToWhatsApp';
import AssistedBooking from './flight/AssistedBooking';
import ReferenceId from './flight/ReferenceId';
import { tripLabel } from './flight/assistance';
import { whatsappShareHref } from '../config/share';
import { shareText, type ShareSearch } from './flight/share';
import { emptyMessage, summarizeMerchantErrors } from './flight/merchantErrors';
import type { TripType, Place, Leg, Bound, Offer, SearchReply } from './flight/types';
const MAX_LEGS = 6;
const COUNTS: SelectOption[] = Array.from( { length: 10 }, ( _, n ) => ( { value: String( n ), label: String( n ) } ) );
const CABINS: SelectOption[] = [
  { value: 'ECONOMY', label: 'Economy' }, { value: 'PREMIUM_ECONOMY', label: 'Premium economy' },
  { value: 'BUSINESS', label: 'Business' }, { value: 'FIRST', label: 'First' },
];
const CURRENCIES: SelectOption[] = [ 'INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY', 'THB' ]
  .map( code => ( { value: code, label: code } ) );
const SORTS: { key: string; label: string }[] = [
  { key: 'price', label: 'Cheapest' }, { key: 'duration', label: 'Fastest' }, { key: 'departure', label: 'Earliest' },
];
const PAGE_SIZE = 30;
/** Small line icons on the shared 24px grid; decorative, the text or aria-label names the control. */
function Icon( { d, size = 16 }: { d: string; size?: number } ) {
  return <svg aria-hidden="true" focusable="false" width={ size } height={ size } viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ d } /></svg>;
}
const ICON = {
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2',
  plane: 'M10.5 13.5 4 12l1-2 6.5 1L16 5l2 1-2.5 6.5 5 3-1 2-6-1.5L10 18l-2-1 2.5-3.5Z',
  out: 'M14 4h6v6m0-6-9 9M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4',
  tag: 'M3 12V4h8l10 10-8 8L3 12Zm5-4h.01',
  stops: 'M4 12h4m8 0h4M12 12a2 2 0 1 0 0 .01',
};
const TRIPS: { key: TripType; label: string }[] = [
  { key: 'return', label: 'Return' }, { key: 'oneway', label: 'One way' }, { key: 'multi', label: 'Multi-city' },
];
const blankLeg = (): Leg => ( { from: null, to: null, date: '' } );
const today = () => { const d = new Date(); return new Date( d.getTime() - d.getTimezoneOffset() * 60000 ).toISOString().slice( 0, 10 ); };
/** Airlines sell about 330 days ahead; later dates only come back as booking-window errors. */
const BOOKING_WINDOW_DAYS = 330;
const addDays = ( ymd: string, days: number ) => {
  const [ y, m, d ] = ymd.split( '-' ).map( Number );
  return new Date( Date.UTC( y, m - 1, d + days ) ).toISOString().slice( 0, 10 );
};
/** Intl can be missing or throw in old WebViews; fall back to the ISO text instead of crashing the page. */
const localDate = ( date: Date, options: Intl.DateTimeFormatOptions, fallback: string ) => {
  try { return date.toLocaleDateString( 'en-GB', options ); } catch { return fallback; }
};
const tripDate = ( day: string ) => day ? localDate( new Date( day + 'T00:00:00' ), { day: 'numeric', month: 'short', year: 'numeric' }, day ) : 'Choose date';
const placeLabel = ( p: Place ) => `${ p.name.toLowerCase().replace( /\b\w/g, c => c.toUpperCase() ) } (${ p.iataCode })`;
const code = ( p: Place ) => p.iataCode + ( p.subType === 'AIRPORT' ? '+' : '' );
/** Times are airport-local as returned; read them from the string and never through Date. */
const clock = ( iso?: string ) => ( iso || '' ).slice( 11, 16 );
const dayOf = ( iso?: string ) => {
  const [ y, m, d ] = ( iso || '' ).slice( 0, 10 ).split( '-' ).map( Number );
  if ( !y || !m || !d ) return '';
  return localDate( new Date( Date.UTC( y, m - 1, d ) ), { day: 'numeric', month: 'short', timeZone: 'UTC' }, ( iso || '' ).slice( 0, 10 ) );
};
/** "HH:MM" in the user's own timezone for a UTC ISO fetch time. Only the fetch time goes through Date; airport times never do. */
const fetchedClock = ( iso?: string ) => {
  const ms = Date.parse( iso || '' );
  if ( Number.isNaN( ms ) ) return '';
  try { return new Date( ms ).toLocaleTimeString( 'en-IN', { hour: '2-digit', minute: '2-digit', hour12: false } ); }
  catch { return ''; }
};
const minutes = ( hhmm?: string ) => { const [ h, m ] = ( hhmm || '' ).split( ':' ).map( Number ); return Number.isFinite( h ) && Number.isFinite( m ) ? h * 60 + m : 0; };
const spell = ( hhmm?: string ) => { const t = minutes( hhmm ); return t ? `${ Math.floor( t / 60 ) }h ${ String( t % 60 ).padStart( 2, '0' ) }m` : ''; };
const total = ( o: Offer ) => o.fare?.itinerary_price?.total_fare ?? Infinity;
const totalMinutes = ( o: Offer ) => ( o.bounds || [] ).reduce( ( sum, b ) => sum + minutes( b.duration ), 0 );
const stops = ( b: Bound ) => Math.max( 0, ( b.flights?.length || 1 ) - 1 );
const money = ( value?: number, currency?: string ) => {
  if ( value === undefined || !currency ) return '';
  try { return new Intl.NumberFormat( 'en-IN', { style: 'currency', currency, maximumFractionDigits: 0 } ).format( value ); }
  catch { return `${ currency } ${ Math.round( value ) }`; }
};
const titleCase = ( text: string ) => text.toLowerCase().replace( /\b\w/g, c => c.toUpperCase() );

function PlaceField( { label, value, onPick }: { label: string; value: Place | null; onPick: ( place: Place | null ) => void } ) {
  const id = useId();
  const [ text, setText ] = useState( '' );
  const [ hits, setHits ] = useState<Place[]>( [] );
  const [ open, setOpen ] = useState( false );
  const [ active, setActive ] = useState( 0 );
  const [ status, setStatus ] = useState<LocationSearchStatus>( 'idle' );
  const seq = useRef( 0 );
  const search = useCallback( ( raw: string ) => {
    const mine = ++seq.current;
    const keyword = raw.trim();
    if ( keyword.length < 2 ) { setHits( [] ); setStatus( 'idle' ); return; }
    setStatus( 'searching' );
    window.setTimeout( async () => {
      if ( mine !== seq.current ) return;
      try {
        const body = await withBrowserDeadline( async signal => {
          const response = await fetch( `${ API_BASE }/travel/places?keyword=${ encodeURIComponent( keyword ) }`, { signal, headers: { 'X-Wecare-Client': 'flight-search' } } );
          if ( !response.ok ) throw new Error( String( response.status ) );
          return response.json();
        }, 10000 );
        if ( mine !== seq.current ) return;
        const places: Place[] = body.places || [];
        setHits( places ); setActive( 0 ); setStatus( places.length ? 'idle' : 'no-results' );
      } catch { if ( mine === seq.current ) { setHits( [] ); setStatus( 'unavailable' ); } }
    }, 220 );
  }, [] );
  const results = hits.map( place => ( {
    name: `${ titleCase( place.name ) } (${ place.iataCode })`,
    addr: [ place.subType === 'CITY' ? 'All airports' : 'Airport', place.cityName && titleCase( place.cityName ), place.countryName && titleCase( place.countryName ) ].filter( Boolean ).join( ' · ' ),
    place,
  } ) );
  const choose = ( place: Place ) => { onPick( place ); setText( '' ); setHits( [] ); setOpen( false ); setStatus( 'idle' ); };
  return (
    <SearchableLocationField
      className="flight-place"
      size="standard"
      label={ label }
      ariaLabel={ value ? `${ label }: ${ placeLabel( value ) }` : label }
      value={ text }
      placeholder={ value ? placeLabel( value ) : 'City or airport' }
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
      listLabel={ label + ' suggestions' }
      open={ open }
      results={ results }
      activeIndex={ active }
      onActiveIndexChange={ setActive }
      onChoose={ result => choose( result.place ) }
      status={ status }
      unavailableText="Place search is unavailable. Try again."
      onClear={ () => { setText( '' ); setHits( [] ); setStatus( 'idle' ); onPick( null ); } }
      onTranscript={ transcript => { setText( transcript ); setOpen( true ); search( transcript ); } }
      voiceAriaLabel={ `Say ${ label.toLowerCase() } place` }
    />
  );
}

function OfferCard( { offer, airlines, search, reference, offerIndex, lowest }: {
  offer: Offer; airlines: Record<string, string>; search: ShareSearch | null; reference?: string; offerIndex: number; lowest: boolean;
} ) {
  const [ open, setOpen ] = useState( false );
  const name = ( c?: string ) => ( c && airlines[ c.toUpperCase() ] ) || c || '';
  return (
    <li className="flight-offer">
      <div className="flight-offer-bounds">
        { ( offer.bounds || [] ).map( ( bound, bi ) => {
          const flights = bound.flights || [];
          const first = flights[ 0 ]; const last = flights[ flights.length - 1 ];
          if ( !first || !last ) return null;
          const n = stops( bound );
          return (
            <div className="flight-bound" key={ bi }>
              <div className="flight-times">
                <strong>{ clock( first.departs_at ) }</strong> <span>{ first.origin?.airport }</span>
                <span aria-hidden="true"> → </span>
                <strong>{ clock( last.arrives_at ) }</strong> <span>{ last.destination?.airport }</span>
              </div>
              <div className="flight-tags">
                <span className="flight-day">{ dayOf( first.departs_at ) }</span>
                <StatusBadge title="Duration"><Icon d={ ICON.clock } size={ 12 } />&nbsp;{ spell( bound.duration ) }</StatusBadge>
                <StatusBadge tone={ n === 0 ? 'success' : 'pending' } title={ n > 0 ? `Via ${ flights.slice( 0, -1 ).map( f => f.destination?.airport ).join( ', ' ) }` : undefined }>{ n === 0 ? 'Non-stop' : `${ n } stop${ n > 1 ? 's' : '' } · ${ flights.slice( 0, -1 ).map( f => f.destination?.airport ).join( ', ' ) }` }</StatusBadge>
              </div>
              { bound.terms && <div className="flight-meta">{ bound.terms }</div> }
              <div className="flight-meta">{ Array.from( new Set( flights.map( f => name( f.marketing_airline ) ) ) ).join( ', ' ) } · { flights.map( f => `${ f.marketing_airline || '' }${ f.flight_number || '' }` ).join( ', ' ) }</div>
            </div>
          );
        } ) }
      </div>
      <div className="flight-offer-price">
        <strong>{ money( offer.fare?.itinerary_price?.total_fare, offer.fare?.currency ) }</strong>
        <StatusBadge title="Total for all travellers">{ name( offer.merchant ) }</StatusBadge>
        { search && <>
          <Button type="button" variant="secondary" size="sm" onClick={ () => setOpen( true ) }>Assisted booking · ₹899</Button>
          <div className="flight-tags">
            { lowest && <StatusBadge tone="success">Cheapest</StatusBadge> }
            <StatusBadge>{ tripLabel[ search.trip ] }</StatusBadge>
            <StatusBadge>{ search.cabin.replace( /_/g, ' ' ) }</StatusBadge>
          </div>
          { open && <AssistedBooking offer={ offer } search={ search } reference={ reference } offerIndex={ offerIndex } fare={ money( total( offer ), offer.fare?.currency ) } close={ () => setOpen( false ) } /> }
        </> }
      </div>
      <style jsx>{`
        .flight-offer{min-width:0;overflow-wrap:anywhere;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;padding:16px;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px);list-style:none}
        .flight-bound+.flight-bound{margin-top:12px;padding-top:12px;border-top:1px solid var(--public-hairline,rgba(26,26,26,.14))}
        .flight-times{font-size:1.125rem}.flight-times span{font-weight:400}
        .flight-meta{font-size:var(--public-meta-size,14px)}
        .flight-offer-price{min-width:0;display:flex;flex-direction:column;align-items:flex-end;justify-content:center;gap:4px;text-align:end}
        .flight-offer-price strong{font-size:1.375rem}
        .flight-offer-price small{font-size:var(--public-meta-size,14px)}
        .flight-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
        .flight-day{font-size:var(--public-meta-size,14px)}
        @media(max-width:640px){.flight-offer{grid-template-columns:1fr}.flight-offer-price{align-items:flex-start;text-align:start}}
      `}</style>
    </li>
  );
}

interface Snapshot { trip: TripType; legs: Leg[]; returnDate: string; adults: string; children: string; infants: string; infantSeats: string; cabin: string; currency: string }
async function resolvePlace( keyword: string ): Promise<Place | null> {
  const text = keyword.trim();
  if ( text.length < 2 ) return null;
  try {
    const body = await withBrowserDeadline( async signal => {
      const response = await fetch( `${ API_BASE }/travel/places?keyword=${ encodeURIComponent( text ) }`, { signal, headers: { 'X-Wecare-Client': 'flight-search' } } );
      return response.ok ? response.json() : null;
    }, 10000 );
    if ( !body ) return null;
    const places: Place[] = body.places || [];
    const exact = places.find( p => p.iataCode.toLowerCase() === text.toLowerCase() );
    const cities = places.filter( p => p.subType === 'CITY' && p.name.toLowerCase() === text.toLowerCase() );
    return exact || ( cities.length === 1 ? cities[ 0 ] : places.length === 1 ? places[ 0 ] : null );
  } catch { return null; }
}

/** Exact IATA code to a place record. "LCY+" means that one airport; a bare code prefers the city, which covers all its airports. */
async function resolveCode( iata: string ): Promise<Place | null> {
  try {
    const body = await withBrowserDeadline( async signal => {
      const response = await fetch( `${ API_BASE }/travel/places?keyword=${ encodeURIComponent( iata ) }`, { signal, headers: { 'X-Wecare-Client': 'flight-search' } } );
      return response.ok ? response.json() : null;
    }, 10000 );
    const places: Place[] = body?.places || [];
    const airport = iata.endsWith( '+' );
    const bare = iata.replace( '+', '' ).toUpperCase();
    const exact = places.filter( p => p.iataCode.toUpperCase() === bare );
    return exact.find( p => p.subType === ( airport ? 'AIRPORT' : 'CITY' ) ) || exact[ 0 ] || null;
  } catch { return null; }
}

export default function FlightSearch( { planningHref, allowLinkedSearch = true }: { planningHref?: string; allowLinkedSearch?: boolean } = {} ) {
  const router = useRouter();
  const [ trip, setTrip ] = useState<TripType>( 'return' );
  const [ legs, setLegs ] = useState<Leg[]>( [ blankLeg() ] );
  const [ returnDate, setReturnDate ] = useState( '' );
  const [ adults, setAdults ] = useState( '1' );
  const [ children, setChildren ] = useState( '0' );
  const [ infants, setInfants ] = useState( '0' );
  const [ infantSeats, setInfantSeats ] = useState( '0' );
  const [ cabin, setCabin ] = useState( 'ECONOMY' );
  const [ currency, setCurrency ] = useState( 'INR' );
  const [ sort, setSort ] = useState( 'price' );
  const [ filters, setFilters ] = useState<FlightFilterState>( EMPTY_FILTERS );
  const [ visible, setVisible ] = useState( PAGE_SIZE );
  const [ state, setState ] = useState<'idle' | 'loading' | 'done' | 'error'>( 'idle' );
  const [ message, setMessage ] = useState( '' );
  const [ reply, setReply ] = useState<SearchReply | null>( null );
  /** Codes and counts of the search the shown results came from; the optional WhatsApp share sends only this. */
  const [ searched, setSearched ] = useState<ShareSearch | null>( null );
  const [ ask, setAsk ] = useState( '' );
  const [ asking, setAsking ] = useState( false );
  const [ askNote, setAskNote ] = useState( '' );
  const abort = useRef<AbortController | null>( null );
  const searchSeq = useRef( 0 );
  // Location lives only in this closure and the one request; nothing is stored or logged.
  const [ locating, setLocating ] = useState( false );
  const [ nearby, setNearby ] = useState<NearbyAirport[]>( [] );
  const [ locateIssue, setLocateIssue ] = useState<LocateIssue | null>( null );
  const locateSeq = useRef( 0 );
  const min = today();
  const max = addDays( min, BOOKING_WINDOW_DAYS );
  /** A date change clears any later date that would now fall before it, so the dates never run backwards. */
  const patchLeg = ( i: number, patch: Partial<Leg> ) => {
    const moved = patch.date;
    setLegs( list => list.map( ( leg, n ) => n === i ? { ...leg, ...patch } : moved && n > i && leg.date && leg.date < moved ? { ...leg, date: '' } : leg ) );
    if ( moved && i === 0 && returnDate && returnDate < moved ) setReturnDate( '' );
  };
  const chooseTrip = ( next: TripType ) => { setTrip( next ); setLegs( list => next === 'multi' ? ( list.length > 1 ? list : [ list[ 0 ], { ...blankLeg(), from: list[ 0 ]?.to ?? null } ] ) : [ list[ 0 ] ] ); };
  const useMyLocation = () => {
    const mine = ++locateSeq.current;
    const stop = ( issue: LocateIssue | null, list: NearbyAirport[] = [] ) => { if ( mine !== locateSeq.current ) return; setLocating( false ); setLocateIssue( issue ); setNearby( list ); };
    setLocating( true ); setLocateIssue( null ); setNearby( [] );
    if ( typeof navigator === 'undefined' || !navigator.geolocation ) return stop( 'unavailable' );
    try { navigator.geolocation.getCurrentPosition( async position => {
      const query = nearestQuery( position.coords.latitude, position.coords.longitude );
      if ( !query ) return stop( 'unavailable' );
      try {
        const { response, body } = await withBrowserDeadline( async signal => {
          const response = await fetch( `${ API_BASE }/travel/nearest-airports?${ query }`, { signal, headers: { 'X-Wecare-Client': 'flight-search' } } );
          return { response, body: response.ok ? await response.json() : null };
        }, 15000 );
        if ( !response.ok ) return stop( statusIssue( response.status ) );
        const airports = parseNearest( body );
        if ( !airports.length ) return stop( 'none' );
        if ( mine === locateSeq.current ) patchLeg( 0, { from: airports[ 0 ].place } );
        stop( null, airports );
      } catch { stop( 'error' ); }
    }, error => stop( geoIssue( error?.code ) ), { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 } ); }
    catch { stop( 'unavailable' ); }
  };
  const fail = ( text: string ) => { setState( 'error' ); setMessage( text ); };

  const runSearch = async ( snap: Snapshot ) => {
    const origins: string[] = []; const destinations: string[] = []; const dates: string[] = [];
    for ( const leg of snap.legs ) {
      if ( !leg.from || !leg.to || !leg.date ) return fail( 'Choose a departure place, a destination and a date for every flight.' );
      origins.push( code( leg.from ) ); destinations.push( code( leg.to ) ); dates.push( leg.date );
    }
    if ( snap.trip === 'return' ) {
      if ( !snap.returnDate ) return fail( 'Choose a return date.' );
      origins.push( code( snap.legs[ 0 ].to! ) ); destinations.push( code( snap.legs[ 0 ].from! ) ); dates.push( snap.returnDate );
    }
    if ( origins.some( ( o, i ) => o.replace( '+', '' ) === destinations[ i ].replace( '+', '' ) ) ) return fail( 'Departure and destination must differ.' );
    if ( dates.some( ( d, i ) => i > 0 && d < dates[ i - 1 ] ) ) return fail( 'Dates must be in order.' );
    if ( Number( snap.adults ) + Number( snap.children ) < 1 ) return fail( 'Add at least one adult or child.' );
    if ( Number( snap.infants ) + Number( snap.infantSeats ) > Number( snap.adults ) ) return fail( 'Each infant needs an adult.' );
    if ( Number( snap.adults ) + Number( snap.children ) + Number( snap.infantSeats ) > 9 ) return fail( 'A search covers at most 9 seated travellers.' );
    const params = new URLSearchParams( {
      origins: origins.join( ',' ), destinations: destinations.join( ',' ), dates: dates.join( ',' ),
      adults: snap.adults, children: snap.children, infants: snap.infants, infants_with_seat: snap.infantSeats,
      travel_class: snap.cabin, currency: snap.currency, locale: 'en-IN', platform: 'web',
    } );
    // The backend issues a fresh UUID per request, including cache hits.
    // No browser randomness, weak-ID fallback or user-supplied search identity.
    const mine = ++searchSeq.current;
    abort.current?.abort();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    abort.current = controller;
    setState( 'loading' ); setMessage( '' ); setSort( 'price' ); setReply( null ); setSearched( null ); setVisible( PAGE_SIZE );
    const itinerary: ShareSearch = { trip: snap.trip, legs: snap.legs.map( leg => ( { from: code( leg.from! ), to: code( leg.to! ), date: leg.date } ) ), returnDate: snap.returnDate, adults: Number( snap.adults ), children: Number( snap.children ), infants: Number( snap.infants ), infantSeats: Number( snap.infantSeats ), cabin: snap.cabin };
    const signIn = () => {
      saveFlightResume( itinerary, snap.currency );
      void router.push( '/auth/?return=%2Felsewhere%2Fflight%2F' ).catch( () => {
        fail( 'Could not open sign-in. Please try again.' );
      } );
    };
    try {
      const access = await customerSearchAccess();
      if ( mine !== searchSeq.current ) return;
      if ( access.kind === 'auth' ) { signIn(); return; }
      if ( access.kind !== 'ready' ) return fail( 'We could not check your customer details. Try again.' );
      const { response, body } = await withBrowserDeadline( async signal => {
        const response = await fetch( `${ API_BASE }/travel/search`, { method: 'POST', cache: 'no-store', signal: signal, headers: { 'Content-Type': 'application/json', 'X-Wecare-Client': 'flight-search', Authorization: `Bearer ${ access.accessToken }` }, body: JSON.stringify( Object.fromEntries( params ) ) } );
        const body = await response.json().catch( () => ( {} ) );
        return { response, body };
      }, 35000, controller?.signal );
      if ( mine !== searchSeq.current ) return;
      if ( !response.ok ) {
        if ( response.status === 401 ) {
          await withBrowserDeadline( () => restoreRejectedSession( access.accessToken ), 15000 ).catch( () => null );
          if ( mine === searchSeq.current ) signIn();
          return;
        }
        if ( response.status === 429 ) {
          const wait = Number( response.headers.get( 'Retry-After' ) ?? body.retryAfterSeconds );
          const minutes = Number.isFinite( wait ) && wait > 0 ? Math.ceil( wait / 60 ) : 1;
          if ( body.error === 'daily_cap_exceeded' ) return fail( 'You\'ve reached today\'s search limit. Try again tomorrow.' );
          if ( body.error === 'rate_limited' ) return fail( Number.isFinite( wait ) && wait > 0 && wait <= 60 ? `Too many searches. Wait ${ Math.ceil( wait ) } seconds and try again.` : 'Too many searches. Wait a minute and try again.' );
          return fail( `Search is busy. Try again in ${ minutes === 1 ? 'a minute' : `${ minutes } minutes` }.` );
        }
        if ( response.status === 503 && body.error === 'cap_unavailable' ) return fail( 'Flight search is paused for a moment. Try again shortly.' );
        return fail( response.status === 400 ? 'Check the itinerary and traveller details, then try again.' : 'Search failed. Flight search is unavailable, try again.' );
      }
      const countSource = body.counts && typeof body.counts === 'object' ? body.counts : body;
      const counts = Number.isFinite( countSource.shown ) && Number.isFinite( countSource.total ) ? { shown: Number( countSource.shown ), total: Number( countSource.total ) } : undefined;
      setReply( { fetchedAt: typeof body.fetchedAt === 'string' ? body.fetchedAt : undefined, tflId: searchReference( body.tflId ), results: body.results || [], airlines: body.airlines || {}, errors: body.errors || {}, counts } ); setState( 'done' );
      setSearched( itinerary );
    } catch ( error ) {
      if ( mine !== searchSeq.current || ( error as Error ).name === 'AbortError' ) return;
      controller?.abort();
      fail( 'Search failed. Check your connection and try again.' );
    }
  };
  const current = (): Snapshot => ( { trip, legs, returnDate, adults, children, infants, infantSeats, cabin, currency } );
  const submit = ( event: React.FormEvent ) => { event.preventDefault(); if ( !askNote ) setFilters( EMPTY_FILTERS ); void runSearch( current() ); };

  const askSubmit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !ask.trim() || asking ) return;
    setAsking( true ); setAskNote( '' );
    try { await fillFromPrompt(); }
    catch { setAskNote( 'We could not read that. Use the form below to enter your trip.' ); }
    finally { setAsking( false ); }
  };
  const fillFromPrompt = async () => {
    const india = new Date( Date.now() + 330 * 60000 );
    const day = new Date( india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() );
    const parsed = await sharedIntent( `${ API_BASE }/travel/intent`, ask, parseFlightQuery( ask, day ) );
    const resolved: Leg[] = [];
    const unknown: string[] = [];
    for ( const leg of parsed.legs ) {
      const [ from, to ] = await Promise.all( [ leg.from ? resolvePlace( leg.from ) : Promise.resolve( null ), leg.to ? resolvePlace( leg.to ) : Promise.resolve( null ) ] );
      if ( leg.from && !from ) unknown.push( leg.from );
      if ( leg.to && !to ) unknown.push( leg.to );
      resolved.push( { from, to, date: leg.date } );
    }
    const next: Snapshot = {
      trip: parsed.trip, legs: resolved.length ? resolved : [ blankLeg() ], returnDate: parsed.returnDate,
      adults: String( parsed.adults ?? adults ), children: String( parsed.children ?? children ), infants: String( parsed.infants ?? infants ),
      infantSeats: String( parsed.infantSeats ?? infantSeats ), cabin: parsed.cabin ?? cabin, currency: parsed.currency && CURRENCIES.some( c => c.value === parsed.currency ) ? parsed.currency : currency,
    };
    setTrip( next.trip ); setLegs( next.legs ); setReturnDate( next.returnDate ); setAdults( next.adults ); setChildren( next.children );
    setInfants( next.infants ); setInfantSeats( next.infantSeats ); setCabin( next.cabin ); setCurrency( next.currency );
    setFilters( {
      ...EMPTY_FILTERS,
      stops: parsed.nonstop ? [ 0 ] : [],
      times: parsed.times ?? [],
      airlines: parsed.airlines ?? [],
      price: parsed.maxPrice ? [ 0, parsed.maxPrice ] : null,
    } );
    const gaps = [ ...unknown.map( u => `${ u }?` ), ...parsed.missing ];
    if ( parsed.checkInfant ) gaps.push( 'infant on lap or in a seat' );
    if ( gaps.length ) { setAskNote( `Please check ${ gaps.join( ', ' ) }.` ); return; }
    setAskNote( 'Your trip' );
  };
  useEffect( () => () => { abort.current?.abort(); searchSeq.current++; locateSeq.current++; }, [] );
  /** A WhatsApp share link (?s=) refills the form once and searches, when its dates are still ahead. */
  const linked = useRef( false );
  useEffect( () => {
    if ( !allowLinkedSearch || linked.current || typeof window === 'undefined' ) return;
    linked.current = true;
    const resumed = takeFlightResume();
    const search = resumed?.search ?? parseSearchToken( new URLSearchParams( window.location.search ).get( 's' ) );
    if ( !search ) return;
    void ( async () => {
      const codes = Array.from( new Set( search.legs.flatMap( l => [ l.from, l.to ] ) ) );
      const found = new Map( await Promise.all( codes.map( async c => [ c, await resolveCode( c ) ] as const ) ) );
      const fresh = datesStillValid( search, today() );
      const next: Snapshot = {
        trip: search.trip,
        legs: search.legs.map( l => ( { from: found.get( l.from ) ?? null, to: found.get( l.to ) ?? null, date: fresh ? l.date : '' } ) ),
        returnDate: fresh ? search.returnDate : '',
        adults: String( search.adults ), children: String( search.children ), infants: String( search.infants ),
        infantSeats: String( search.infantSeats ), cabin: search.cabin, currency: resumed && CURRENCIES.some( item => item.value === resumed.currency ) ? resumed.currency : currency,
      };
      setTrip( next.trip ); setLegs( next.legs ); setReturnDate( next.returnDate ); setAdults( next.adults ); setChildren( next.children );
      setInfants( next.infants ); setInfantSeats( next.infantSeats ); setCabin( next.cabin ); setCurrency( next.currency );
      if ( !fresh ) { setAskNote( 'Those dates have passed. Choose new dates and search again.' ); return; }
      if ( next.legs.some( l => !l.from || !l.to ) ) { setAskNote( 'Some places from the link could not be found. Check From and To.' ); return; }
      if ( resumed ) { setAskNote( 'You are signed in. Review your trip and search.' ); return; }
      void runSearch( next );
    } )();
  // Runs once on load; runSearch and currency are read at that moment on purpose.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [] );

  const priced = useMemo( () => ( reply?.results || [] ).filter( o => o.bounds?.length && o.fare?.itinerary_price?.total_fare !== undefined ), [ reply ] );
  const merchants = useMemo( () => summarizeMerchantErrors( reply?.errors, reply?.airlines ), [ reply ] );
  const showNotes = merchants.notes.length > 0 && !( priced.length === 0 && ( merchants.allBusy || merchants.allWindow ) );
  const offers = useMemo( () => {
    const by = sort === 'duration' ? ( o: Offer ) => totalMinutes( o ) : sort === 'departure' ? ( o: Offer ) => Date.parse( ( ( o.bounds || [] )[ 0 ]?.flights?.[ 0 ]?.departs_at || '' ).slice( 0, 16 ) + 'Z' ) || Infinity : total;
    return [ ...applyFlightFilters( priced, filters ) ].sort( ( a, b ) => by( a ) - by( b ) );
  }, [ priced, sort, filters ] );
  const lowest = lowestVisibleFare( offers );
  const cheapest = lowest ? money( lowest.amount, lowest.currency ) : '';
  const sortLabel = sort === 'price' && !lowest ? 'Flight options' : SORTS.find( item => item.key === sort )?.label;
  const activeFilters = [
    ...( filters.price ? [ filters.price[ 0 ] === 0
      ? `Up to ${ money( filters.price[ 1 ], priced[ 0 ]?.fare?.currency ) }`
      : filters.price.map( n => money( n, priced[ 0 ]?.fare?.currency ) ).join( ' – ' ) ] : [] ),
    ...( filters.upTo1 ? [ 'Up to 1 stop' ] : [] ),
    ...filters.stops.map( n => [ 'Non-stop', '1 stop', '2+ stops' ][ n ] ),
    ...filters.airlines.map( code => reply?.airlines?.[ code ] || code ),
    ...filters.times.map( t => t.charAt( 0 ).toUpperCase() + t.slice( 1 ) ),
  ];

  return (
    <section className="flight-search" aria-labelledby="flight-search-title" data-wcs="components-flightsearch">
      <h2 id="flight-search-title">Search flights</h2>
      <form className="flight-ask" role="search" aria-label="Describe your trip" onSubmit={ askSubmit } data-public-task-frame-exempt="Read-only fare search; the sentence only fills the form below.">
        <div data-public-search-field="standard" className="flight-ask-field">
          <PublicSearchLabel>Describe your trip</PublicSearchLabel>
          <input type="search" aria-label="Describe your trip" autoComplete="off" maxLength={ 200 } placeholder="Delhi to Mumbai 28 Jan, back 4 Feb, 2 adults" value={ ask } onChange={ event => setAsk( event.currentTarget.value ) } />
          <PublicSearchAccessories query={ ask } onClear={ () => { setAsk( '' ); setAskNote( '' ); } } onTranscript={ text => setAsk( text.slice( 0, 200 ) ) } ariaLabel="Describe your trip by voice" />
        </div>
        <Button type="submit" variant="primary" size="md" icon="search" iconOnly ariaLabel="Fill in your trip" loading={ asking } disabled={ state === 'loading' || !ask.trim() } />
        { askNote && <p className="flight-ask-note" role="status">{ askNote === 'Your trip' ? <>
          <strong>Your trip</strong> · { legs.map( l => [ l.from && placeLabel( l.from ), l.to && placeLabel( l.to ) ].join( ' → ' ) + ' · ' + tripDate( l.date ) ).join( ' / ' ) }
          { trip === 'return' && ` · Return ${ tripDate( returnDate ) }` }
        </> : askNote }</p> }
      </form>
      <form onSubmit={ submit } noValidate data-public-task-frame-exempt="Read-only fare search; results are informational and booking is not transacted here.">
        <fieldset className="flight-trips">
          <legend className="flight-sr">Trip type</legend>
          { TRIPS.map( t => <label key={ t.key } className="flight-trip"><Radio name="flight-trip" value={ t.key } checked={ trip === t.key } onChange={ () => chooseTrip( t.key ) } /> { t.label }</label> ) }
        </fieldset>
        <div className="flight-locate">
          <Button type="button" variant="secondary" size="sm" glyph={ false } ariaLabel={ locating ? 'Locating…' : 'Near me — use my location' } disabled={ locating } onClick={ useMyLocation }><Icon d={ ICON.pin } />{ locating ? 'Locating…' : 'Near me' }</Button>
          <span role="status" aria-live="polite" className="flight-locate-note">
            { locateIssue && issueText( locateIssue ) }
            { !locateIssue && nearby.length > 0 && <StatusBadge tone="success">{ nearbyLabel( nearby[ 0 ] ) }{ nearby[ 0 ].distanceKm !== null && ` · ${ distanceText( nearby[ 0 ].distanceKm ) }` }</StatusBadge> }
          </span>
          { nearby.length > 1 && <ul className="flight-picks" aria-label="Nearby airports">
            { nearby.slice( 1 ).map( airport => <li key={ airport.place.iataCode }>
              <Button type="button" variant="ghost" size="sm" onClick={ () => patchLeg( 0, { from: airport.place } ) }>{ nearbyLabel( airport ) }{ airport.distanceKm !== null && ` · ${ distanceText( airport.distanceKm ) }` }</Button>
            </li> ) }
          </ul> }
        </div>
        { legs.map( ( leg, i ) => (
          <div className="flight-leg" key={ i }>
            <PlaceField label={ trip === 'multi' ? `From (flight ${ i + 1 })` : 'From' } value={ leg.from } onPick={ place => patchLeg( i, { from: place } ) } />
            <PlaceField label={ trip === 'multi' ? `To (flight ${ i + 1 })` : 'To' } value={ leg.to } onPick={ place => patchLeg( i, { to: place } ) } />
            <DateField label={ trip === 'multi' ? `Date (flight ${ i + 1 })` : 'Depart' } value={ leg.date } min={ i > 0 ? legs[ i - 1 ].date || min : min } max={ max } required onChange={ value => patchLeg( i, { date: value } ) } />
            { trip === 'return' && <DateField label="Return" value={ returnDate } min={ leg.date || min } max={ max } required onChange={ setReturnDate } /> }
            { trip === 'multi' && legs.length > 2 && <Button type="button" variant="ghost" size="sm" icon="close" iconOnly ariaLabel={ `Remove flight ${ i + 1 }` } onClick={ () => setLegs( list => list.filter( ( _, n ) => n !== i ) ) } /> }
          </div>
        ) ) }
        { trip === 'multi' && legs.length < MAX_LEGS && <Button type="button" variant="secondary" size="sm" icon="create" onClick={ () => setLegs( list => [ ...list, { ...blankLeg(), from: list[ list.length - 1 ].to } ] ) }>Add flight</Button> }
        <div className="flight-options">
          <Select label="Adults" options={ COUNTS } value={ adults } onChange={ setAdults } />
          <Select label="Children" options={ COUNTS } value={ children } onChange={ setChildren } />
          <Select label="Infants on lap" options={ COUNTS } value={ infants } onChange={ setInfants } />
          <Select label="Infant seats" options={ COUNTS } value={ infantSeats } onChange={ setInfantSeats } />
          <Select label="Cabin" options={ CABINS } value={ cabin } onChange={ setCabin } />
          <Select label="Currency" options={ CURRENCIES } value={ currency } onChange={ setCurrency } />
        </div>
        <Button type="submit" variant="primary" size="md" disabled={ state === 'loading' }>{ state === 'loading' ? 'Searching…' : 'Search' }</Button>
      </form>
      <div role="status" aria-live="polite" className="flight-status">
        
        { state === 'error' && <PublicNotice mode="inline" tone="error" message={ message } flush /> }
        { state === 'done' && <ReferenceId label="Flight search ID" value={ reply?.tflId } /> }
        { state === 'done' && priced.length === 0 && <p>{ emptyMessage( merchants ) }</p> }
        { state === 'done' && priced.length > 0 && <p className="flight-tags">
          <StatusBadge tone="info">{ offers.length === priced.length ? `${ offers.length } flights` : `${ offers.length } of ${ priced.length } flights` }</StatusBadge>
          { cheapest && <StatusBadge tone="success" title="Cheapest matching total fare"><Icon d={ ICON.tag } size={ 12 } />&nbsp;From { cheapest }</StatusBadge> }
          { reply?.counts && reply.counts.total > reply.counts.shown && <StatusBadge title={ `${ reply.counts.shown } cheapest of ${ reply.counts.total } found` }>{ reply.counts.shown } of { reply.counts.total } cheapest</StatusBadge> }
        </p> }
        { state === 'done' && showNotes && <ul className="flight-notes">{ merchants.notes.map( note => <li key={ note.issue }>{ note.text }</li> ) }</ul> }
      </div>
      { state === 'done' && priced.length > 0 && <div className="flight-body">
        <FlightFilters offers={ priced } airlines={ reply?.airlines || {} } value={ filters } onChange={ next => { setFilters( next ); setVisible( PAGE_SIZE ); } } resultCount={ offers.length } />
        <div className="flight-main">
          { searched && <h3 aria-live="polite">{ sortLabel } · { tripLabel[ searched.trip ] }</h3> }
          { searched && <p className="flight-fine">{ searched.legs.map( leg => `${ leg.from } → ${ leg.to } · ${ dayOf( leg.date ) }` ).join( ' / ' ) }
            { searched.trip === 'return' && searched.returnDate && <> · Return { dayOf( searched.returnDate ) }</> }</p> }
          { activeFilters.length > 0 && <div className="flight-tags" role="group" aria-label="Active filters">
            { activeFilters.map( ( label, index ) => <StatusBadge key={ index }>{ label }</StatusBadge> ) }
            <Button type="button" variant="secondary" size="sm" glyph={ false } onClick={ () => { setFilters( EMPTY_FILTERS ); setVisible( PAGE_SIZE ); } }>Clear filters</Button>
          </div> }
          <div className="flight-sort" role="group" aria-label="Sort flights by">
            { SORTS.map( option => <Button key={ option.key } type="button" variant={ sort === option.key ? 'primary' : 'secondary' } size="sm" glyph={ false } aria-pressed={ sort === option.key } onClick={ () => { setSort( option.key ); setVisible( PAGE_SIZE ); } }>{ option.label }</Button> ) }
          </div>
          { offers.length
            ? <ul className="flight-results">{ offers.slice( 0, visible ).map( ( offer, i ) => <OfferCard key={ i + ( offer.merchant || '' ) } offer={ offer } airlines={ reply?.airlines || {} } search={ searched } reference={ reply?.tflId } offerIndex={ reply?.results.indexOf( offer ) ?? -1 } lowest={ total( offer ) === lowest?.amount } /> ) }</ul>
            : <p className="flight-empty">No flights match these filters.</p> }
          { offers.length > visible && <div className="flight-more"><Button type="button" variant="secondary" size="md" glyph={ false } onClick={ () => setVisible( v => v + PAGE_SIZE ) }>Show { Math.min( PAGE_SIZE, offers.length - visible ) } more</Button></div> }
          <p className="flight-fine">Fares can change. Times are local.{ fetchedClock( reply?.fetchedAt ) && <> Prices at { fetchedClock( reply?.fetchedAt ) }.</> }</p>
          <ShareToWhatsApp search={ searched } searchKey={ reply?.tflId || reply?.fetchedAt || 'search' } />
          { offers.length > 0 && <div className="flight-share"><ActionLink variant="secondary" href={ whatsappShareHref( shareText( offers, reply?.airlines || {}, '', money ).trim(), 'https://wecare.digital/elsewhere/flight/' ) } target="_blank" rel="noopener noreferrer">Share on WhatsApp</ActionLink></div> }
          <PlanTripCard href={ planningHref } />
        </div>
      </div> }
      <style jsx>{`
        .flight-search{display:grid;gap:16px;margin-block:32px;min-width:0}
        .flight-search h2{margin:0}
        form{display:grid;gap:16px;min-width:0}
        .flight-ask{grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}
        .flight-ask-note{grid-column:1/-1;margin:0;font-size:var(--public-meta-size,14px)}
        .flight-search :global(.flight-ask-field){min-width:0}
        .flight-search :global(.flight-ask-field > input::-webkit-search-cancel-button){display:none;-webkit-appearance:none}
        .flight-trips{display:flex;flex-wrap:wrap;gap:8px 20px;margin:0;padding:0;border:0}
        .flight-trip{display:inline-flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}
        .flight-search :global(.flight-place input::-webkit-search-cancel-button),.flight-search :global(.flight-place input::-webkit-search-decoration){display:none;-webkit-appearance:none}
        .flight-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
        .flight-locate{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
        .flight-locate-note{font-size:var(--public-meta-size,14px)}
        .flight-picks{display:flex;flex-wrap:wrap;gap:4px 8px;margin:0;padding:0;list-style:none;flex-basis:100%}
        .flight-leg{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;align-items:start}
        .flight-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px}
        .flight-status p{margin:0}
        .flight-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
        .flight-notes{display:grid;gap:4px;margin:8px 0 0;padding:0;list-style:none;font-size:var(--public-meta-size,14px)}
        .flight-body{display:grid;gap:24px;min-width:0}
        .flight-main{display:grid;gap:12px;min-width:0;align-content:start}
        .flight-sort{display:flex;flex-wrap:wrap;gap:8px}
        .flight-more{display:flex}
        .flight-results{display:grid;gap:12px;margin:0;padding:0}
        .flight-share{display:flex}
        .flight-empty,.flight-fine{margin:0}
        .flight-fine{font-size:var(--public-meta-size,14px)}
        @media(min-width:900px){.flight-body{grid-template-columns:280px minmax(0,1fr);align-items:start}}
        @media(max-width:560px){.flight-ask{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </section>
  );
}
