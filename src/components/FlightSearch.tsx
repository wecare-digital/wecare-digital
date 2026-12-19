import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { API_BASE } from '../config/constants';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import PublicSearchDropdown, { type PublicSearchOption } from './PublicSearchDropdown';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
type TripType = 'oneway' | 'return' | 'multi';
interface Place { id: string; subType: 'AIRPORT' | 'CITY'; iataCode: string; name: string; detailedName?: string; cityName?: string; countryName?: string }
interface Leg { from: Place | null; to: Place | null; date: string }
interface Flight {
  marketing_airline?: string; operating_airline?: string; flight_number?: string;
  origin?: { airport?: string; terminal?: string }; destination?: { airport?: string; terminal?: string };
  departs_at?: string; arrives_at?: string; duration?: string;
  booking_infos?: { travel_class?: string }[];
}
interface Bound { duration?: string; flights?: Flight[] }
interface Offer {
  bounds?: Bound[]; merchant?: string; deep_link?: string;
  fare?: { currency?: string; itinerary_price?: { total_fare?: number; tax?: number } };
}
interface SearchReply { results: Offer[]; airlines: Record<string, string>; errors: Record<string, string> }
const MAX_LEGS = 6;
const COUNTS: PublicSearchOption[] = Array.from( { length: 10 }, ( _, n ) => ( { key: String( n ), label: String( n ) } ) );
const CABINS: PublicSearchOption[] = [
  { key: 'ECONOMY', label: 'Economy' }, { key: 'PREMIUM_ECONOMY', label: 'Premium economy' },
  { key: 'BUSINESS', label: 'Business' }, { key: 'FIRST', label: 'First' },
];
const CURRENCIES: PublicSearchOption[] = [ 'INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY', 'THB' ]
  .map( code => ( { key: code, label: code } ) );
const SORTS: PublicSearchOption[] = [
  { key: 'price', label: 'Cheapest' }, { key: 'duration', label: 'Shortest' }, { key: 'departure', label: 'Earliest departure' },
];
const TRIPS: { key: TripType; label: string }[] = [
  { key: 'return', label: 'Return' }, { key: 'oneway', label: 'One way' }, { key: 'multi', label: 'Multi-city' },
];
const blankLeg = (): Leg => ( { from: null, to: null, date: '' } );
const today = () => { const d = new Date(); return new Date( d.getTime() - d.getTimezoneOffset() * 60000 ).toISOString().slice( 0, 10 ); };
const placeLabel = ( p: Place ) => `${ p.name.toLowerCase().replace( /\b\w/g, c => c.toUpperCase() ) } (${ p.iataCode })`;
const code = ( p: Place ) => p.iataCode + ( p.subType === 'AIRPORT' ? '+' : '' );
/** Times are airport-local as returned; read them from the string and never through Date. */
const clock = ( iso?: string ) => ( iso || '' ).slice( 11, 16 );
const dayOf = ( iso?: string ) => {
  const [ y, m, d ] = ( iso || '' ).slice( 0, 10 ).split( '-' ).map( Number );
  if ( !y || !m || !d ) return '';
  return new Date( Date.UTC( y, m - 1, d ) ).toLocaleDateString( 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' } );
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
  const [ text, setText ] = useState( value ? placeLabel( value ) : '' );
  const [ hits, setHits ] = useState<Place[]>( [] );
  const [ open, setOpen ] = useState( false );
  const [ active, setActive ] = useState( 0 );
  const [ failed, setFailed ] = useState( false );
  const seq = useRef( 0 );
  const [ seen, setSeen ] = useState<Place | null>( value );
  if ( seen !== value ) { setSeen( value ); if ( value ) setText( placeLabel( value ) ); }
  const search = useCallback( ( raw: string ) => {
    const mine = ++seq.current;
    const keyword = raw.trim();
    if ( keyword.length < 2 ) { setHits( [] ); setFailed( false ); return; }
    window.setTimeout( async () => {
      if ( mine !== seq.current ) return;
      try {
        const response = await fetch( `${ API_BASE }/travel/places?keyword=${ encodeURIComponent( keyword ) }` );
        if ( !response.ok ) throw new Error( String( response.status ) );
        const body = await response.json();
        if ( mine !== seq.current ) return;
        setHits( body.places || [] ); setActive( 0 ); setFailed( false );
      } catch { if ( mine === seq.current ) { setHits( [] ); setFailed( true ); } }
    }, 220 );
  }, [] );
  const choose = ( place: Place ) => { onPick( place ); setText( placeLabel( place ) ); setOpen( false ); };
  return (
    <div className="flight-place">
      <div data-public-search-field="">
        <PublicSearchLabel>{ label }</PublicSearchLabel>
        <input role="combobox" aria-label={ label } aria-expanded={ open && hits.length > 0 } aria-controls={ id + '-list' } aria-autocomplete="list"
          aria-activedescendant={ open && hits[ active ] ? `${ id }-${ active }` : undefined } autoComplete="off" spellCheck={ false } placeholder="City or airport" value={ text }
          onChange={ event => { const next = event.currentTarget.value; setText( next ); if ( value ) onPick( null ); setOpen( true ); search( next ); } }
          onFocus={ () => { if ( hits.length ) setOpen( true ); } }
          onBlur={ () => window.setTimeout( () => setOpen( false ), 120 ) }
          onKeyDown={ event => {
            if ( event.nativeEvent.isComposing ) return;
            if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) { event.preventDefault(); setOpen( true ); if ( hits.length ) setActive( ( active + ( event.key === 'ArrowDown' ? 1 : -1 ) + hits.length ) % hits.length ); }
            else if ( event.key === 'Enter' && open && hits[ active ] ) { event.preventDefault(); choose( hits[ active ] ); }
            else if ( event.key === 'Escape' ) setOpen( false );
          } } />
        <PublicSearchAccessories query={ text } inline ariaLabel={ label } onClear={ () => { setText( '' ); setHits( [] ); onPick( null ); } } />
      </div>
      { open && ( hits.length > 0 || failed ) && <div className="flight-place-panel" data-public-picker-panel="">
        { failed ? <p className="flight-note" role="status">Place search is unavailable. Try again.</p>
          : <ul id={ id + '-list' } role="listbox" aria-label={ label + ' suggestions' }>
            { hits.map( ( place, i ) => <li key={ place.id } id={ `${ id }-${ i }` } role="option" aria-selected={ i === active } data-public-picker-option="" onPointerDown={ event => { event.preventDefault(); choose( place ); } }>
              <span><strong>{ titleCase( place.name ) }</strong> <small>{ place.subType === 'CITY' ? 'All airports' : 'Airport' }</small>
                <small>{ [ place.cityName && titleCase( place.cityName ), place.countryName && titleCase( place.countryName ) ].filter( Boolean ).join( ', ' ) }</small></span>
              <b>{ place.iataCode }</b>
            </li> ) }
          </ul> }
      </div> }
      <style jsx>{`
        .flight-place{position:relative;min-width:0}
        .flight-place-panel{position:absolute;top:calc(100% + 5px);inset-inline:0;z-index:var(--public-picker-z,40)}
        .flight-place-panel ul{list-style:none;margin:0;padding:4px 6px;max-height:min(280px,45vh);overflow-y:auto}
        .flight-place-panel li{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 8px;cursor:pointer}
        .flight-place-panel li small{display:block;font-size:var(--public-meta-size,14px);font-weight:400}
        .flight-place-panel li span small:first-of-type{display:inline;margin-inline-start:6px}
        .flight-note{margin:0;padding:12px 8px;font-size:var(--public-meta-size,14px)}
      `}</style>
    </div>
  );
}

function DateField( { label, value, min, onChange }: { label: string; value: string; min: string; onChange: ( value: string ) => void } ) {
  return (
    <div data-public-search-field="">
      <PublicSearchLabel>{ label }</PublicSearchLabel>
      <input type="date" aria-label={ label } value={ value } min={ min } required onChange={ event => onChange( event.currentTarget.value ) } />
    </div>
  );
}

function OfferCard( { offer, airlines }: { offer: Offer; airlines: Record<string, string> } ) {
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
              <div className="flight-meta">
                { dayOf( first.departs_at ) } · { spell( bound.duration ) } · { n === 0 ? 'Non-stop' : `${ n } stop${ n > 1 ? 's' : '' }` }
                { n > 0 && <> via { flights.slice( 0, -1 ).map( f => f.destination?.airport ).join( ', ' ) }</> }
              </div>
              <div className="flight-meta">{ Array.from( new Set( flights.map( f => name( f.marketing_airline ) ) ) ).join( ', ' ) } · { flights.map( f => `${ f.marketing_airline || '' }${ f.flight_number || '' }` ).join( ', ' ) }</div>
            </div>
          );
        } ) }
      </div>
      <div className="flight-offer-price">
        <strong>{ money( offer.fare?.itinerary_price?.total_fare, offer.fare?.currency ) }</strong>
        <small>Total, all travellers · { name( offer.merchant ) }</small>
        { offer.deep_link && /^https:\/\//i.test( offer.deep_link )
          ? <a className="flight-book" href={ offer.deep_link } target="_blank" rel="noopener noreferrer">View on { name( offer.merchant ) || 'airline site' }</a>
          : <small>No booking link for this offer</small> }
      </div>
      <style jsx>{`
        .flight-offer{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;padding:16px;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px);list-style:none}
        .flight-bound+.flight-bound{margin-top:12px;padding-top:12px;border-top:1px solid var(--public-hairline,rgba(26,26,26,.14))}
        .flight-times{font-size:1.125rem}.flight-times span{font-weight:400}
        .flight-meta{font-size:var(--public-meta-size,14px)}
        .flight-offer-price{display:flex;flex-direction:column;align-items:flex-end;justify-content:center;gap:4px;text-align:end}
        .flight-offer-price strong{font-size:1.375rem}
        .flight-offer-price small{font-size:var(--public-meta-size,14px)}
        .flight-book{margin-top:6px;padding:10px 16px;border-radius:999px;background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a);font-weight:600;text-decoration:none}
        .flight-book:focus-visible{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
        @media(max-width:640px){.flight-offer{grid-template-columns:1fr}.flight-offer-price{align-items:flex-start;text-align:start}}
      `}</style>
    </li>
  );
}

export default function FlightSearch() {
  const [ trip, setTrip ] = useState<TripType>( 'return' );
  const [ legs, setLegs ] = useState<Leg[]>( [ blankLeg() ] );
  const [ returnDate, setReturnDate ] = useState( '' );
  const [ adults, setAdults ] = useState( '1' );
  const [ children, setChildren ] = useState( '0' );
  const [ infants, setInfants ] = useState( '0' );
  const [ infantSeats, setInfantSeats ] = useState( '0' );
  const [ cabin, setCabin ] = useState( 'ECONOMY' );
  const [ currency, setCurrency ] = useState( 'INR' );
  const [ nonstop, setNonstop ] = useState( false );
  const [ sort, setSort ] = useState( 'price' );
  const [ state, setState ] = useState<'idle' | 'loading' | 'done' | 'error'>( 'idle' );
  const [ message, setMessage ] = useState( '' );
  const [ reply, setReply ] = useState<SearchReply | null>( null );
  const abort = useRef<AbortController | null>( null );
  const min = today();
  const patchLeg = ( i: number, patch: Partial<Leg> ) => setLegs( list => list.map( ( leg, n ) => n === i ? { ...leg, ...patch } : leg ) );
  const chooseTrip = ( next: TripType ) => { setTrip( next ); setLegs( list => next === 'multi' ? ( list.length > 1 ? list : [ list[ 0 ], { ...blankLeg(), from: list[ 0 ]?.to ?? null } ] ) : [ list[ 0 ] ] ); };

  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    const active = legs;
    const origins: string[] = []; const destinations: string[] = []; const dates: string[] = [];
    for ( const leg of active ) {
      if ( !leg.from || !leg.to || !leg.date ) { setState( 'error' ); setMessage( 'Choose a departure place, a destination and a date for every flight.' ); return; }
      origins.push( code( leg.from ) ); destinations.push( code( leg.to ) ); dates.push( leg.date );
    }
    if ( trip === 'return' ) {
      if ( !returnDate ) { setState( 'error' ); setMessage( 'Choose a return date.' ); return; }
      origins.push( code( active[ 0 ].to! ) ); destinations.push( code( active[ 0 ].from! ) ); dates.push( returnDate );
    }
    if ( origins.some( ( o, i ) => o.replace( '+', '' ) === destinations[ i ].replace( '+', '' ) ) ) { setState( 'error' ); setMessage( 'Departure and destination must differ.' ); return; }
    if ( dates.some( ( d, i ) => i > 0 && d < dates[ i - 1 ] ) ) { setState( 'error' ); setMessage( 'Dates must be in order.' ); return; }
    if ( Number( adults ) + Number( children ) < 1 ) { setState( 'error' ); setMessage( 'Add at least one adult or child.' ); return; }
    if ( Number( infants ) + Number( infantSeats ) > Number( adults ) ) { setState( 'error' ); setMessage( 'Each infant needs an adult.' ); return; }
    if ( Number( adults ) + Number( children ) + Number( infantSeats ) > 9 ) { setState( 'error' ); setMessage( 'A search covers at most 9 seated travellers.' ); return; }
    const params = new URLSearchParams( {
      origins: origins.join( ',' ), destinations: destinations.join( ',' ), dates: dates.join( ',' ),
      adults, children, infants, infants_with_seat: infantSeats, travel_class: cabin, currency, locale: 'en-IN', platform: 'web',
    } );
    if ( nonstop ) params.set( 'nonstop', 'true' );
    abort.current?.abort();
    const controller = new AbortController(); abort.current = controller;
    setState( 'loading' ); setMessage( '' ); setReply( null );
    try {
      const response = await fetch( `${ API_BASE }/travel/flights?${ params }`, { signal: controller.signal } );
      const body = await response.json().catch( () => ( {} ) );
      if ( !response.ok ) { setState( 'error' ); setMessage( response.status === 429 ? body.error === 'daily_cap_exceeded' ? 'Today\'s flight search limit has been reached. Try again tomorrow.' : 'Search is busy. Try again in a minute.' : response.status === 400 && body.error ? String( body.error ) : 'Flight search is unavailable. Try again.' ); return; }
      setReply( { results: body.results || [], airlines: body.airlines || {}, errors: body.errors || {} } ); setState( 'done' );
    } catch ( error ) {
      if ( ( error as Error ).name === 'AbortError' ) return;
      setState( 'error' ); setMessage( 'Flight search is unavailable. Try again.' );
    }
  };
  useEffect( () => () => abort.current?.abort(), [] );

  const offers = useMemo( () => {
    const list = ( reply?.results || [] ).filter( o => o.bounds?.length && o.fare?.itinerary_price?.total_fare !== undefined );
    const keyed = nonstop ? list.filter( o => ( o.bounds || [] ).every( b => stops( b ) === 0 ) ) : list;
    const by = sort === 'duration' ? ( o: Offer ) => totalMinutes( o ) : sort === 'departure' ? ( o: Offer ) => Date.parse( ( ( o.bounds || [] )[ 0 ]?.flights?.[ 0 ]?.departs_at || '' ).slice( 0, 16 ) + 'Z' ) || Infinity : total;
    return [ ...keyed ].sort( ( a, b ) => by( a ) - by( b ) );
  }, [ reply, sort, nonstop ] );

  return (
    <section className="flight-search" aria-labelledby="flight-search-title" data-wcs="components-flightsearch">
      <h2 id="flight-search-title">Search flights</h2>
      <form onSubmit={ submit } noValidate data-public-task-frame-exempt="Read-only fare search; results are informational and booking is not transacted here.">
        <div role="radiogroup" aria-label="Trip type" className="flight-trips">
          { TRIPS.map( t => <Button type="button" variant="bare" key={ t.key } role="radio" aria-checked={ trip === t.key } data-active={ trip === t.key ? 'true' : undefined } onClick={ () => chooseTrip( t.key ) }>{ t.label }</Button> ) }
        </div>
        { legs.map( ( leg, i ) => (
          <div className="flight-leg" key={ i }>
            <PlaceField label={ trip === 'multi' ? `From (flight ${ i + 1 })` : 'From' } value={ leg.from } onPick={ place => patchLeg( i, { from: place } ) } />
            <PlaceField label={ trip === 'multi' ? `To (flight ${ i + 1 })` : 'To' } value={ leg.to } onPick={ place => patchLeg( i, { to: place } ) } />
            <DateField label={ trip === 'multi' ? `Date (flight ${ i + 1 })` : 'Depart' } value={ leg.date } min={ i > 0 ? legs[ i - 1 ].date || min : min } onChange={ value => patchLeg( i, { date: value } ) } />
            { trip === 'return' && <DateField label="Return" value={ returnDate } min={ leg.date || min } onChange={ setReturnDate } /> }
            { trip === 'multi' && legs.length > 2 && <Button type="button" variant="ghost" size="sm" onClick={ () => setLegs( list => list.filter( ( _, n ) => n !== i ) ) }>Remove flight { i + 1 }</Button> }
          </div>
        ) ) }
        { trip === 'multi' && legs.length < MAX_LEGS && <Button type="button" variant="secondary" size="sm" onClick={ () => setLegs( list => [ ...list, { ...blankLeg(), from: list[ list.length - 1 ].to } ] ) }>Add another flight</Button> }
        <div className="flight-options">
          <PublicSearchDropdown label="Adults (12+)" options={ COUNTS } value={ adults } onChange={ setAdults } />
          <PublicSearchDropdown label="Children (2–11)" options={ COUNTS } value={ children } onChange={ setChildren } />
          <PublicSearchDropdown label="Infants on lap (under 2)" options={ COUNTS } value={ infants } onChange={ setInfants } />
          <PublicSearchDropdown label="Infants with seat (under 2)" options={ COUNTS } value={ infantSeats } onChange={ setInfantSeats } />
          <PublicSearchDropdown label="Cabin" options={ CABINS } value={ cabin } onChange={ setCabin } />
          <PublicSearchDropdown label="Currency" options={ CURRENCIES } value={ currency } onChange={ setCurrency } />
        </div>
        <label className="flight-check"><Checkbox checked={ nonstop } onChange={ event => setNonstop( event.currentTarget.checked ) } /> Non-stop only</label>
        <Button type="submit" variant="primary" size="md" disabled={ state === 'loading' }>{ state === 'loading' ? 'Searching…' : 'Search flights' }</Button>
      </form>
      <div role="status" aria-live="polite" className="flight-status">
        { state === 'loading' && <p>Comparing fares across airlines…</p> }
        { state === 'error' && <p role="alert">{ message }</p> }
        { state === 'done' && offers.length === 0 && <p>No flights found for this search. Try other dates or airports.</p> }
        { state === 'done' && offers.length > 0 && <p>{ offers.length } flight offers</p> }
      </div>
      { state === 'done' && offers.length > 0 && <>
        <div className="flight-sort"><PublicSearchDropdown label="Sort by" options={ SORTS } value={ sort } onChange={ setSort } density="compact" /></div>
        <ul className="flight-results">{ offers.map( ( offer, i ) => <OfferCard key={ i + ( offer.merchant || '' ) } offer={ offer } airlines={ reply?.airlines || {} } /> ) }</ul>
        <p className="flight-fine">Fares are live from airlines and can change. Times are local to each airport. Booking happens on the airline&apos;s own site.</p>
      </> }
      <style jsx>{`
        .flight-search{display:grid;gap:16px;margin-block:32px}
        .flight-search h2{margin:0}
        form{display:grid;gap:16px}
        .flight-trips{display:flex;flex-wrap:wrap;gap:8px}
        .flight-trips button{min-height:44px;padding:8px 18px;border:1px solid var(--public-hairline,rgba(26,26,26,.2));border-radius:999px;background:transparent;color:inherit;font:inherit;cursor:pointer}
        .flight-trips button[data-active=true]{background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a);font-weight:600}
        .flight-trips button:focus-visible{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
        .flight-leg{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:end}
        .flight-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
        .flight-check{display:flex;align-items:center;gap:8px;min-height:44px}
        .flight-status p{margin:0}
        .flight-sort{max-width:260px}
        .flight-results{display:grid;gap:12px;margin:0;padding:0}
        .flight-fine{margin:0;font-size:var(--public-meta-size,14px)}
        @media(forced-colors:active){.flight-trips button[aria-checked=true]{outline:2px solid Highlight}}
      `}</style>
    </section>
  );
}
