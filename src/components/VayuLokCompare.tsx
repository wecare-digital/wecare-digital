import React, { useEffect, useRef, useState } from 'react';
import type { AirState, PlaceState, SearchResult, WeatherState } from './VayuLokLive.types';
import { apiTimestamp, coordinatePlace, formatPollutantValue } from './VayuLokLive.helpers';
import { climateComparisonCities } from './VayuLokLocalCities';
import { climateLocationResult } from './VayuLokLocationLinks';
import { airIndexValue, finiteClimate, formatClimateMeasure, type ClimateUnits } from './VayuLokPresentation';
import VayuLokAttribution from './VayuLokAttribution';

export type ComparisonReading = { air: AirState | null; weather: WeatherState | null };
interface Props {
  place: PlaceState;
  air: AirState | null;
  weather: WeatherState | null;
  mode: 'air' | 'weather';
  units: ClimateUnits;
  resolve: ( result: SearchResult, signal: AbortSignal ) => Promise<PlaceState | null>;
  load: ( target: PlaceState, mode: 'air' | 'weather', signal: AbortSignal ) => Promise<ComparisonReading>;
}

const samePoint = ( a: PlaceState, b: PlaceState ) => Math.abs( a.lat - b.lat ) < .00005 && Math.abs( a.lng - b.lng ) < .00005;
function timeLabel( value: string | undefined ) {
  const time = apiTimestamp( value );
  return finiteClimate( time ) ? new Date( time ).toISOString().slice( 0, 16 ).replace( 'T', ' ' ) + ' UTC' : 'Update time unavailable';
}
function pollutant( air: AirState | null ) {
  const row = air?.pollutants.find( p => p.code === 'pm25' );
  return row && finiteClimate( row.value ) ? formatPollutantValue( row.value ) + ' ' + row.unit : '—';
}
function universal( air: AirState | null ) {
  const value = air ? airIndexValue( air, 'uaqi' ) : null;
  return value === null ? '—' : formatPollutantValue( value );
}

export default function VayuLokCompare( { place, air, weather, mode, units, resolve, load }: Props ) {
  const [ search, setSearch ] = useState( '' );
  const [ optionsOpen, setOptionsOpen ] = useState( false );
  const options = climateComparisonCities().filter( city => !samePoint( city, place ) && city.name.toLowerCase().includes( search.trim().toLowerCase() ) ).map( city => ( { ref: 'city:' + city.name, label: city.name } ) );
  const [ targetRef, setTargetRef ] = useState( '' );
  const [ coordinates, setCoordinates ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ status, setStatus ] = useState( '' );
  const [ result, setResult ] = useState<{ place: PlaceState; reading: ComparisonReading } | null>( null );
  const controller = useRef<AbortController | null>( null );

  useEffect( () => () => { controller.current?.abort(); }, [] );
  const cancel = () => { controller.current?.abort(); controller.current = null; setBusy( false ); };
  const changeTarget = ( ref: string ) => { cancel(); setTargetRef( ref ); setResult( null ); setStatus( '' ); setOptionsOpen( false ); };
  const compare = async () => {
    if ( busy ) return;
    const point = targetRef === 'coordinates' ? coordinatePlace( coordinates ) : null;
    const target = targetRef === 'coordinates' ? ( point ? { name: point.name, addr: point.addr, place: point } : null ) : climateLocationResult( targetRef );
    if ( !target ) { setStatus( 'Choose a different city or enter valid latitude and longitude.' ); return; }
    const ac = new AbortController();
    controller.current?.abort();
    controller.current = ac;
    setBusy( true ); setResult( null ); setStatus( 'Loading comparison…' );
    try {
      const other = await resolve( target, ac.signal );
      if ( ac.signal.aborted ) return;
      if ( !other ) { setStatus( 'Location unavailable. Try another location.' ); return; }
      if ( samePoint( place, other ) ) { setStatus( 'Choose a different location.' ); return; }
      const reading = await load( other, mode, ac.signal );
      if ( ac.signal.aborted ) return;
      if ( !( mode === 'air' ? reading.air : reading.weather ) ) { setStatus( 'Comparison readings unavailable. Try again later.' ); return; }
      setResult( { place: other, reading } ); setStatus( '' );
    } catch {
      if ( !ac.signal.aborted ) setStatus( 'Comparison unavailable. Try again later.' );
    } finally {
      if ( controller.current === ac ) { controller.current = null; setBusy( false ); }
    }
  };
  const values = ( a: AirState | null, w: WeatherState | null ) => mode === 'air' ? [
    [ 'Universal AQI', universal( a ) ],
    [ 'PM2.5', pollutant( a ) ],
    [ 'Updated', timeLabel( a?.updatedAt ) ],
  ] : [
    [ 'Temperature', formatClimateMeasure( w?.temp, '°C', units ) ],
    [ 'Feels like', formatClimateMeasure( w?.feelsLike, '°C', units ) ],
    [ 'Humidity', formatClimateMeasure( w?.humidity, '%', units ) ],
    [ 'Wind', formatClimateMeasure( w?.windSpeed, w?.windUnit || 'km/h', units ) ],
    [ 'Rain chance', formatClimateMeasure( w?.rainProb, '%', units ) ],
    [ 'Updated', timeLabel( w?.currentTime ) ],
  ];

  return (
    <section className="nc-compare" aria-labelledby="nc-v10-compare-title">
      <h2 id="nc-v10-compare-title">Compare locations</h2>
      <div className="nc-compare-pair">
        <section aria-label={ place.name + ' comparison readings' }>
          <span className="nc-compare-label">Current location</span>
          <h3>{ place.name }</h3>
          <dl>{ values( air, weather ).map( ( [ label, value ] ) => <div key={ label }><dt>{ label }</dt><dd data-wc-no-translate="true">{ value }</dd></div> ) }</dl>
          <VayuLokAttribution type={ mode } regionCode={ place.regionCode } />
        </section>
        <section aria-label="Second location">
          <label htmlFor="nc-compare-target" className="nc-compare-label">Second location</label>
          <div className="nc-compare-search">
            <input id="nc-compare-target" type="search" value={ search } onFocus={ () => setOptionsOpen( true ) }
              onChange={ event => { changeTarget( '' ); setSearch( event.target.value ); setOptionsOpen( true ); } }
              onKeyDown={ event => { if ( event.key === 'Escape' ) setOptionsOpen( false ); if ( event.key === 'Enter' && options.length ) { event.preventDefault(); changeTarget( options[0].ref ); setSearch( options[0].label ); } } }
              placeholder="Search city" autoComplete="off" />
            { optionsOpen && <ul className="nc-compare-options">{ options.slice( 0, 16 ).map( row => <li key={ row.ref }><button type="button" onClick={ () => { changeTarget( row.ref ); setSearch( row.label ); } }>{ row.label }</button></li> ) }
              <li><button type="button" onClick={ () => { changeTarget( 'coordinates' ); setSearch( '' ); } }>Enter coordinates</button></li>
            </ul> }
          </div>
          { targetRef === 'coordinates' && <label className="nc-coordinates">Latitude, longitude<input value={ coordinates } onChange={ event => { cancel(); setCoordinates( event.target.value ); setResult( null ); setStatus( '' ); } } placeholder="19.076, 72.8777" /></label> }
          <button className="nc-compare-action" type="button" disabled={ busy || !targetRef } onClick={ () => { void compare(); } }>{ busy ? 'Loading…' : 'Compare' }</button>
          { status && <p role="status">{ status }</p> }
          { result && <><h3>{ result.place.name }</h3><dl>{ values( result.reading.air, result.reading.weather ).map( ( [ label, value ] ) => <div key={ label }><dt>{ label }</dt><dd data-wc-no-translate="true">{ value }</dd></div> ) }</dl><VayuLokAttribution type={ mode } regionCode={ result.place.regionCode } /></> }
        </section>
      </div>
      { result && <p>{ mode === 'air' ? 'Universal AQI uses the same scale (higher is better). ' : '' }Readings may have different update times.</p> }
      <style jsx>{`
        .nc-compare{margin:80px 0 0;min-width:0;color:var(--public-body)}
        h2{margin:0 0 18px;font-weight:var(--public-section-weight);font-size:var(--public-section-size);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading)}
        .nc-compare-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}
        .nc-compare-pair>section{min-width:0;padding:16px 0;border-bottom:2px solid var(--public-brand-lime)}
        .nc-compare-label{display:block;font-size:16px;font-weight:600;margin:0 0 8px}
        h3{font-size:20px;margin:10px 0 12px;overflow-wrap:anywhere;color:var(--public-heading)}
        .nc-compare-search{position:relative;min-width:0}
        input{width:100%;min-width:0;min-height:48px;padding:8px 0;border:0;border-bottom:2px solid var(--public-search-underline);background:transparent;color:var(--public-body);font:inherit;box-sizing:border-box}
        .nc-compare-options{position:absolute;z-index:5;top:100%;left:0;right:0;max-height:260px;overflow:auto;background:var(--public-bg);box-shadow:0 8px 24px #173c1920;list-style:none;margin:0;padding:6px}
        .nc-compare-options button{width:100%;text-align:left;min-height:44px;background:transparent;border:0;color:var(--public-body);font:inherit;cursor:pointer;padding:8px 12px}
        .nc-compare-options button:hover,.nc-compare-options button:focus-visible{background:var(--public-brand-lime)}
        .nc-compare-action{min-height:44px;margin:14px 0;border:0;border-radius:8px;background:var(--public-brand-lime);color:var(--public-brand-green);padding:8px 20px;font:inherit;font-weight:600;cursor:pointer}
        .nc-compare-action:disabled{opacity:.5;cursor:default}
        :is(button,input):focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
        dl,dd{margin:0}dl>div{padding:10px 0;border-bottom:1px solid var(--public-hairline)}
        dl>div:first-child dd{font-size:32px;line-height:1.2;font-weight:700;color:var(--public-brand-green)}
        dt,p{font-size:14px;line-height:1.5;overflow-wrap:anywhere}
        dd{font-size:20px;font-weight:600;color:var(--public-heading);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .nc-coordinates{display:block;margin-top:12px;font-size:16px}
        @media(max-width:767px){.nc-compare{margin-top:64px}h2{font-size:var(--public-mobile-section-size)}.nc-compare-pair{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </section>
  );
}
