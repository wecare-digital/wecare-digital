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
  const [ open, setOpen ] = useState( false );
  const [ options, setOptions ] = useState<{ ref: string; label: string }[]>( [] );
  const [ targetRef, setTargetRef ] = useState( '' );
  const [ coordinates, setCoordinates ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ status, setStatus ] = useState( '' );
  const [ result, setResult ] = useState<{ place: PlaceState; reading: ComparisonReading } | null>( null );
  const controller = useRef<AbortController | null>( null );

  useEffect( () => () => { controller.current?.abort(); }, [] );
  const refreshOptions = () => {
    const rows = climateComparisonCities().filter( city => !samePoint( city, place ) ).map( city => ( { ref: 'city:' + city.name, label: city.name } ) );
    setOptions( rows );
  };
  const cancel = () => { controller.current?.abort(); controller.current = null; setBusy( false ); };
  const changeTarget = ( ref: string ) => { cancel(); setTargetRef( ref ); setResult( null ); setStatus( '' ); };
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
    <details className="nc-compare" open={ open } onToggle={ event => {
      const next = event.currentTarget.open;
      setOpen( next );
      if ( next ) refreshOptions();
      else { cancel(); setResult( null ); setStatus( '' ); }
    } }>
      <summary>Compare locations</summary>
      { open && <>
        <p>Compare current { mode === 'air' ? 'air quality' : 'weather' } at two locations.</p>
        <label htmlFor="nc-compare-target">Second location</label>
        <select id="nc-compare-target" value={ targetRef } onChange={ event => changeTarget( event.target.value ) }>
          <option value="">Choose a location</option>
          { options.map( row => <option key={ row.ref } value={ row.ref }>{ row.label }</option> ) }
          <option value="coordinates">Enter coordinates</option>
        </select>
        { targetRef === 'coordinates' && <label className="nc-coordinates">Latitude, longitude<input value={ coordinates } onChange={ event => { cancel(); setCoordinates( event.target.value ); setResult( null ); setStatus( '' ); } } placeholder="19.076, 72.8777" /></label> }
        <button type="button" disabled={ busy || !targetRef } onClick={ () => { void compare(); } }>{ busy ? 'Loading…' : 'Compare now' }</button>
        { status && <p role="status">{ status }</p> }
        { result && <>
          <div className="nc-compare-pair">
            { [ { place, reading: { air, weather } }, result ].map( ( entry, index ) => <section key={ index } aria-label={ entry.place.name + ' comparison readings' }>
              <h3>{ entry.place.name }</h3>
              <dl>{ values( entry.reading.air, entry.reading.weather ).map( ( [ label, value ] ) => <div key={ label }><dt>{ label }</dt><dd data-wc-no-translate="true">{ value }</dd></div> ) }</dl>
              <VayuLokAttribution type={ mode } regionCode={ entry.place.regionCode } />
            </section> ) }
          </div>
          <p>{ mode === 'air' ? 'Universal AQI uses the same scale (higher is better). Missing values are not estimated. ' : '' }Readings may have different update times. This is not a safety ranking.</p>
        </> }
      </> }
      <style jsx>{`
        .nc-compare{margin:12px 0 0;border-block:1px solid var(--public-hairline);padding:4px 0;min-width:0;color:var(--public-body);font-size:var(--public-body-size)}
        summary{min-height:44px;padding:16px 0;box-sizing:border-box;cursor:pointer;font-weight:var(--public-section-weight);font-size:var(--public-section-size);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading)}
        label{display:block;font-size:var(--public-supporting-size);margin:8px 0 4px}
        input,select,button{font:inherit;box-sizing:border-box;min-height:44px;max-width:100%;border-radius:6px}
        input,select{width:100%;min-width:0;padding:8px;border:0;border-radius:0;border-bottom:2px solid var(--public-search-underline);background:var(--public-bg);color:var(--public-body);font-size:var(--public-mobile-form-font-size)}
        button{margin:12px 0;border:0;border-radius:8px;background:var(--public-brand-lime);color:var(--public-brand-green);padding:8px 16px;font-weight:600;cursor:pointer}
        button:disabled{color:var(--public-muted);border-color:var(--public-hairline);cursor:default}
        :is(button,input,select,summary):focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
        .nc-compare-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
        section{min-width:0;padding:clamp(12px,2vw,24px);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:var(--public-bg)}
        .nc-compare-pair>section:first-child{background:var(--public-hover-surface)}
        .nc-compare-pair dl>div:first-child dd{font-size:var(--public-section-size);line-height:var(--public-section-leading);font-weight:var(--public-section-weight);color:var(--public-brand-green)}
        h3{font-size:var(--public-supporting-size);margin:0 0 10px;overflow-wrap:anywhere;color:var(--public-heading)}
        dl,dd{margin:0}dl>div{padding:6px 0;border-bottom:1px solid var(--public-hairline)}
        dt,p{font-size:var(--public-meta-size);line-height:1.5;overflow-wrap:anywhere}
        dd{font-size:var(--public-data-size);font-weight:600;color:var(--public-heading);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        @media(max-width:767px){summary{font-size:var(--public-mobile-section-size)}}
        @media(max-width:389px){.nc-compare-pair{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </details>
  );
}
