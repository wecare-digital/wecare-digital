import React, { useEffect, useRef, useState } from 'react';
import type { AirState, PlaceState, SearchResult, WeatherState } from './NanoClimateLive.types';
import { apiTimestamp, coordinatePlace, formatPollutantValue } from './NanoClimateLive.helpers';
import { localCityResults } from './NanoClimateLocalCities';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import { airIndexValue, finiteClimate, formatClimateMeasure, type ClimateUnits } from './NanoClimatePresentation';
import Select from './ui/Select';
import Table from './ui/Table';
import NanoClimateAttribution from './NanoClimateAttribution';
import { OMIT_GOOGLE_ATTRIBUTION } from '../lib/googleAttributionPresentation';
import Button from './ui/Button';

export type ComparisonReading = { air: AirState | null; weather: WeatherState | null };
interface Props {
  place: PlaceState;
  air: AirState | null;
  weather: WeatherState | null;
  mode: 'air' | 'weather';
  combined?: boolean;
  units: ClimateUnits;
  resolve: ( result: SearchResult, signal: AbortSignal ) => Promise<PlaceState | null>;
  load: ( target: PlaceState, mode: 'air' | 'weather', signal: AbortSignal ) => Promise<ComparisonReading>;
  searchPlaces?: ( query: string, signal: AbortSignal, session: { token?: unknown } ) => Promise<SearchResult[]>;
}

const samePoint = ( a: PlaceState, b: PlaceState ) => Math.abs( a.lat - b.lat ) < .00005 && Math.abs( a.lng - b.lng ) < .00005;
function timeLabel( value: string | undefined ) {
  const time = apiTimestamp( value );
  return finiteClimate( time ) ? new Date( time ).toISOString().slice( 0, 16 ).replace( 'T', ' ' ) + ' UTC' : 'Update time unavailable';
}
function universal( air: AirState | null ) {
  const value = air ? airIndexValue( air, 'uaqi' ) : null;
  return value === null ? '—' : formatPollutantValue( value );
}

/** Compare additional measurements only when both readings use compatible units. */
export function additionalComparisonMetrics( mode: 'air' | 'weather', first: ComparisonReading, second: ComparisonReading ) {
  const rows: { key: string; label: string; unit: string; a: number; b: number }[] = [];
  const add = ( key: string, label: string, unit: string, a: unknown, b: unknown ) => {
    if ( finiteClimate( a ) && finiteClimate( b ) && a >= 0 && b >= 0 ) rows.push( { key, label, unit, a, b } );
  };
  if ( mode === 'air' ) {
    for ( const p of first.air?.pollutants || [] ) {
      const other = second.air?.pollutants.find( item => item.code === p.code && item.unit === p.unit );
      if ( p.unit ) add( p.code, p.label, p.unit, p.value, other?.value );
    }
  } else {
    const a = first.weather, b = second.weather;
    if ( a?.humidity !== undefined && b?.humidity !== undefined && a.humidity <= 100 && b.humidity <= 100 ) add( 'humidity', 'Humidity', '%', a.humidity, b.humidity );
    add( 'uv', 'UV index', '', a?.uv, b?.uv );
    add( 'visibility', 'Visibility', 'km', a?.visibilityKm, b?.visibilityKm );
  }
  return rows;
}

/** Only compare provider-reported temperatures or values on the common universal AQI scale. */
export function comparisonDifference( mode: 'air' | 'weather', first: ComparisonReading, second: ComparisonReading, units: ClimateUnits, secondName: string ) {
  const a = mode === 'air' ? ( first.air ? airIndexValue( first.air, 'uaqi' ) : null ) : first.weather?.temp;
  const b = mode === 'air' ? ( second.air ? airIndexValue( second.air, 'uaqi' ) : null ) : second.weather?.temp;
  if ( !finiteClimate( a ) || !finiteClimate( b ) ) return null;
  const delta = b - a;
  if ( mode === 'air' ) return delta === 0 ? 'Same Universal AQI' : formatPollutantValue( Math.abs( delta ), true ) + ' AQI points ' + ( delta > 0 ? 'higher' : 'lower' ) + ' in ' + secondName;
  return delta === 0 ? 'Same temperature' : formatClimateMeasure( Math.abs( delta ), '°C', units, true ) + ( delta > 0 ? ' warmer in ' : ' cooler in ' ) + secondName;
}

export default function NanoClimateCompare( { place, air, weather, mode, combined = false, units, resolve, load, searchPlaces }: Props ) {
  const [ extraMetric, setExtraMetric ] = useState( '' );
  const [ search, setSearch ] = useState( '' );
  const [ optionsOpen, setOptionsOpen ] = useState( false );
  const [ options, setOptions ] = useState<SearchResult[]>( [] );
  const [ active, setActive ] = useState( 0 );
  const [ searchPending, setSearchPending ] = useState( false );
  const [ target, setTarget ] = useState<SearchResult | null>( null );
  const session = useRef<{ token?: unknown }>( {} );
  const searchController = useRef<AbortController | null>( null );
  const [ busy, setBusy ] = useState( false );
  const [ status, setStatus ] = useState( '' );
  const [ result, setResult ] = useState<{ place: PlaceState; reading: ComparisonReading } | null>( null );
  const controller = useRef<AbortController | null>( null );

  useEffect( () => () => { controller.current?.abort(); searchController.current?.abort(); }, [] );
  useEffect( () => {
    if ( !optionsOpen || !search.trim() || target ) return;
    const ac = new AbortController(); searchController.current = ac;
    const timer = window.setTimeout( async () => {
      const point = coordinatePlace( search );
      try {
        const hits = searchPlaces ? await searchPlaces( search, ac.signal, session.current ) : point ? [ { name: point.name, addr: point.addr, place: point } ] : localCityResults( search );
        if ( !ac.signal.aborted ) { setOptions( hits.filter( hit => !hit.place || !samePoint( hit.place, place ) ) ); setActive( 0 ); }
      } catch { if ( !ac.signal.aborted ) setOptions( [] ); }
      finally { if ( !ac.signal.aborted ) setSearchPending( false ); }
    }, 300 );
    return () => { window.clearTimeout( timer ); ac.abort(); };
  }, [ search, optionsOpen, target, searchPlaces, place ] );
  const cancel = () => { controller.current?.abort(); controller.current = null; setBusy( false ); };
  const applySearch = ( value: string ) => { cancel(); searchController.current?.abort(); setTarget( null ); setResult( null ); setStatus( '' ); setSearch( value ); setOptions( [] ); setActive( 0 ); setSearchPending( Boolean( value.trim() ) ); setOptionsOpen( Boolean( value.trim() ) ); if ( !value.trim() ) session.current = {}; };
  const compare = async ( target: SearchResult ) => {
    const ac = new AbortController();
    controller.current?.abort();
    controller.current = ac;
    setBusy( true ); setResult( null ); setStatus( 'Loading comparison…' );
    try {
      const other = await resolve( target, ac.signal );
      if ( ac.signal.aborted ) return;
      if ( !other ) { setStatus( 'Location unavailable. Try another location.' ); return; }
      if ( samePoint( place, other ) ) { setStatus( 'Choose a different location.' ); return; }
      let reading: ComparisonReading;
      if ( combined ) {
        const [airResult,weatherResult] = await Promise.allSettled([load(other,'air',ac.signal),load(other,'weather',ac.signal)]);
        reading={air:airResult.status==='fulfilled'?airResult.value.air:null,weather:weatherResult.status==='fulfilled'?weatherResult.value.weather:null};
      } else reading = await load( other, mode, ac.signal );
      if ( ac.signal.aborted ) return;
      if ( !( combined ? reading.air || reading.weather : mode === 'air' ? reading.air : reading.weather ) ) { setStatus( 'Comparison readings unavailable. Try again later.' ); return; }
      setResult( { place: other, reading } ); setStatus( '' );
    } catch {
      if ( !ac.signal.aborted ) setStatus( 'Comparison unavailable. Try again later.' );
    } finally {
      if ( controller.current === ac ) { controller.current = null; setBusy( false ); }
    }
  };
  const pick = ( item: SearchResult ) => {
    searchController.current?.abort(); cancel(); setTarget( item ); setSearch( item.name ); setOptions( [] ); setSearchPending( false ); setResult( null ); setStatus( '' ); setOptionsOpen( false ); session.current = {};
    void compare( item );
  };
  const difference = result ? comparisonDifference( mode, { air, weather }, result.reading, units, result.place.name ) : null;
  const extraMetrics = result ? additionalComparisonMetrics( mode, { air, weather }, result.reading ) : [];
  const selectedExtra = extraMetrics.find( item => item.key === extraMetric );
  const extraValue = ( value: number, unit: string ) => mode === 'air' ? formatPollutantValue( value, true ) + ' ' + unit : formatClimateMeasure( value, unit, units );
  const primaryStamp = mode === 'air' ? air?.updatedAt : weather?.currentTime;
  const secondaryStamp = mode === 'air' ? result?.reading.air?.updatedAt : result?.reading.weather?.currentTime;

  return (
    <section className="nc-compare" data-compare-mode={ mode } data-has-comparison={ Boolean( result ) } aria-labelledby="nc-v10-compare-title">
      <div className="nc-v13-compare-intro"><h2 id="nc-v10-compare-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg>Compare locations</h2></div>
      <div className="nc-compare-pair">
        <section aria-label={ place.name + ' comparison readings' }>
          <h3>{ place.name }</h3>
          <strong className="nc-v13-compare-value" data-wc-no-translate="true">{ mode === 'air' ? universal( air ) : formatClimateMeasure( weather?.temp, '°C', units ) }</strong>
          <p className="nc-v13-compare-label">{ mode === 'air' ? 'Universal AQI · higher is better' : [ 'Current temperature', weather?.condition ].filter( Boolean ).join( ' · ' ) }</p>{combined&&<><strong className="nc-v13-compare-value" data-wc-no-translate="true">{formatClimateMeasure(weather?.temp,'°C',units)}</strong><p className="nc-v13-compare-label">Current temperature</p></>}
        </section>
        <section aria-label="Second location" aria-busy={ busy }>
          <div className="nc-compare-search-block">
          <div className="nc-compare-search" onBlur={ event => { if ( !event.currentTarget.contains( event.relatedTarget as Node ) ) setOptionsOpen( false ); } }>
            <div className="nc-compare-search-field" data-public-search-field="compact">
              <PublicSearchLabel>{ 'Search second location' }</PublicSearchLabel>
              <input id="nc-compare-target" aria-label="Search second location" type="search" role="combobox" value={ search }
                aria-autocomplete="list" aria-expanded={ optionsOpen && options.length > 0 }
                aria-controls={ optionsOpen && options.length ? 'nc-compare-results' : undefined }
                aria-activedescendant={ optionsOpen && options.length ? 'nc-compare-option-' + active : undefined }
                onFocus={ () => { if ( search.trim() && !target ) { setSearchPending( true ); setOptionsOpen( true ); } } }
                onChange={ event => applySearch( event.target.value ) }
                onKeyDown={ event => { if ( event.nativeEvent.isComposing ) return; if ( event.key === 'Escape' ) { setOptionsOpen( false ); return; } if ( optionsOpen && options.length && ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) ) { event.preventDefault(); setActive( index => ( index + ( event.key === 'ArrowDown' ? 1 : -1 ) + options.length ) % options.length ); } if ( event.key === 'Enter' && optionsOpen && options[active] ) { event.preventDefault(); pick( options[active] ); } } }
                placeholder="Search city, locality or PIN code" autoComplete="off" autoCorrect="off" spellCheck={ false } />
              <PublicSearchAccessories query={ search } onClear={ () => applySearch( '' ) } ariaLabel="Search second location by voice" onTranscript={ applySearch } />
            </div>
            { optionsOpen && options.length > 0 && <div className="nc-compare-panel" data-public-picker-panel=""><ul className="nc-compare-options" id="nc-compare-results" role="listbox" aria-label="Matching places">{ options.map( ( row, index ) => <li key={ row.name + ':' + row.addr + ':' + index } role="option" data-public-picker-option="" aria-selected={ index === active } id={ 'nc-compare-option-' + index } onPointerDown={ event => { event.preventDefault(); pick( row ); } }><strong>{ row.name }</strong>{ row.addr && <small>{ row.addr }</small> }</li> ) }</ul><div className="nc-compare-credit">{ options.length } { options.length === 1 ? 'result' : 'results' }{ !OMIT_GOOGLE_ATTRIBUTION && options.some( row => row.prediction ) && <span translate="no" data-wc-no-translate="true">Google Maps</span> }</div></div> }
            { optionsOpen && searchPending && <span className="nc-compare-sr" role="status">Searching places…</span> }
            { optionsOpen && !searchPending && !options.length && <p role="status">0 results</p> }
          </div>
          { status && <p className="nc-compare-status" role="status">{ status }</p> }{ status && !busy && target && <Button data-wcs="components-nanoclimatecompare" variant="primary" size="sm" className="nc-compare-action" onClick={ () => { void compare( target ); } }>Try again</Button> }
          </div>
          { result && <div className="nc-compare-result" role="group" aria-label={ result.place.name + ' comparison readings' }><h3 className="nc-compare-result-name">{ result.place.name }</h3><strong className="nc-v13-compare-value" data-wc-no-translate="true">{ mode === 'air' ? universal( result.reading.air ) : formatClimateMeasure( result.reading.weather?.temp, '°C', units ) }</strong><p className="nc-v13-compare-label">{ mode === 'air' ? 'Universal AQI · higher is better' : [ 'Current temperature', result.reading.weather?.condition ].filter( Boolean ).join( ' · ' ) }</p>{combined&&<><strong className="nc-v13-compare-value" data-wc-no-translate="true">{formatClimateMeasure(result.reading.weather?.temp,'°C',units)}</strong><p className="nc-v13-compare-label">Current temperature</p></>}</div> }
        </section>
        { result && <div className="nc-compare-difference" role="status"><span>{ mode === 'air' ? 'Universal AQI difference' : 'Temperature difference' }</span><strong>{ difference ?? 'Comparable readings unavailable' }</strong>{combined&&<><span>Temperature difference</span><strong>{comparisonDifference("weather",{air,weather},result.reading,units,result.place.name)??"Comparable readings unavailable"}</strong></>}</div> }
      </div>
      { result && !combined && extraMetrics.length > 0 && <div className="nc-v14-extra-comparison"><Select label="Additional comparison" menuClassName="public-checkout-select" options={ [ { value: '', label: 'More measurements' }, ...extraMetrics.map( item => ( { value: item.key, label: item.label } ) ) ] } value={ selectedExtra?.key || '' } onChange={ setExtraMetric } />{ selectedExtra && <div className="nc-v14-extra-values"><span>{ place.name } <strong data-wc-no-translate="true">{ extraValue( selectedExtra.a, selectedExtra.unit ) }</strong></span><span>{ result.place.name } <strong data-wc-no-translate="true">{ extraValue( selectedExtra.b, selectedExtra.unit ) }</strong></span></div> }</div> }
      { combined && result && <Table appearance="public" ariaLabel="Comparable measurements" keyField="id" data={(['air','weather'] as const).flatMap(kind=>additionalComparisonMetrics(kind,{air,weather},result.reading).map(row=>({...row,kind,id:kind+':'+row.key})))} columns={[{key:'measurement',header:'Measurement',rowHeader:true,render:row=>row.label},{key:'first',header:place.name,render:row=>row.kind==='air'?formatPollutantValue(row.a,true)+' '+row.unit:formatClimateMeasure(row.a,row.unit,units)},{key:'second',header:result.place.name,render:row=>row.kind==='air'?formatPollutantValue(row.b,true)+' '+row.unit:formatClimateMeasure(row.b,row.unit,units)}]} emptyMessage="No additional comparable measurements." /> }
      { combined && (weather||result?.reading.weather) && <div className="nc-compare-attribution">{weather&&<NanoClimateAttribution type="weather" regionCode={place.regionCode}/>}{result?.reading.weather&&(!weather||result.place.regionCode!==place.regionCode)&&<NanoClimateAttribution type="weather" regionCode={result.place.regionCode}/>}</div> }
      { ( mode === 'air' ? air || result?.reading.air : weather || result?.reading.weather ) && <div className="nc-compare-attribution">{ ( mode === 'air' ? air : weather ) && <NanoClimateAttribution type={ mode } regionCode={ place.regionCode } /> }{ result && ( mode === 'air' ? result.reading.air : result.reading.weather ) && ( !( mode === 'air' ? air : weather ) || result.place.regionCode !== place.regionCode ) && <NanoClimateAttribution type={ mode } regionCode={ result.place.regionCode } /> }</div> }
      { result && <p className="nc-compare-note">Readings may have different update times. <span data-wc-no-translate="true">{ place.name }: { timeLabel( primaryStamp ) } · { result.place.name }: { timeLabel( secondaryStamp ) }</span>{combined&&<span data-wc-no-translate="true"> · Weather: {place.name}: {timeLabel(weather?.currentTime)} · {result.place.name}: {timeLabel(result.reading.weather?.currentTime)}</span>}</p> }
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
        .nc-compare-options button{width:100%;text-align:left;min-height:44px;background:transparent;border:0;color:var(--public-body);font:inherit;cursor:pointer;padding:8px 12px} .nc-compare-options :global(button[data-wcs="components-nanoclimatecompare"]){width:100%;text-align:left;min-height:44px;background:transparent;border:0;color:var(--public-body);font:inherit;cursor:pointer;padding:8px 12px}
        .nc-compare-options button:hover,.nc-compare-options button:focus-visible{background:var(--public-brand-lime)} .nc-compare-options :global(button[data-wcs="components-nanoclimatecompare"]:hover), .nc-compare-options :global(button[data-wcs="components-nanoclimatecompare"]:focus-visible){background:var(--public-brand-lime)}
        .nc-compare-action{margin:14px 0} :global([data-wcs="components-nanoclimatecompare"].nc-compare-action){margin:14px 0}
        :is(button,input):focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}
        dl,dd{margin:0}dl>div{padding:10px 0;border-bottom:1px solid var(--public-hairline)}
        dl>div:first-child dd{font-size:32px;line-height:1.2;font-weight:700;color:var(--public-brand-green)}
        dt,p{font-size:max(14px,var(--public-phone-text-floor));line-height:1.5;overflow-wrap:anywhere}
        dd{font-size:20px;font-weight:600;color:var(--public-heading);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .nc-coordinates{display:block;margin-top:12px;font-size:16px}
        @media(max-width:767px){.nc-compare{margin-top:64px}h2{font-size:var(--public-mobile-section-size)}.nc-compare-pair{grid-template-columns:minmax(0,1fr)}}
      
        .nc-compare{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start;margin:38px 0 0}
        .nc-v13-compare-intro{min-width:0}
        .nc-v13-compare-intro h2{display:flex;align-items:center;gap:9px;font-size:26px;font-weight:730;line-height:1.2;letter-spacing:-.6px;color:#101d20;margin:0}
        .nc-v13-compare-intro h2 svg{width:24px;height:24px;flex:none;fill:none;stroke:#40584a;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
        .nc-compare-pair{grid-template-columns:minmax(0,1fr) minmax(0,1.14fr);gap:13px;margin:0;align-items:stretch}
        .nc-compare-pair>section,.nc-compare-result{padding:18px 20px;min-height:129px;box-sizing:border-box;border:1px solid var(--public-card-hairline);border-radius:var(--nc-card-radius,var(--public-card-radius));background:var(--nc-air-surface,#f2f9de);min-width:0}
        .nc-compare-pair>section:last-child{background:#fff}
        .nc-compare-pair>section h3{font-size:17px;font-weight:700;line-height:1.27;margin:0 0 12px;color:#101d20}
        .nc-v13-compare-value{display:block;font-size:var(--public-measure-large-size);line-height:1.2;font-weight:720;letter-spacing:-.02em;color:#101d20;overflow-wrap:break-word;font-variant-numeric:tabular-nums;margin-top:6px}
        .nc-v13-compare-label{font-size:max(14px,var(--public-phone-text-floor));line-height:1.5;color:#25302d;margin:0}
        .nc-compare-label{font-size:max(15px,var(--public-phone-text-floor));font-weight:600;line-height:1.45;color:#293731;margin:0 0 6px}
        .nc-compare-search-field input[type=search]{flex:1 1 96px;width:auto;min-height:var(--public-search-compact-height);padding-block:0;padding-inline:10px 10px;border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);background:transparent;font-size:var(--public-mobile-form-font-size);font-weight:400;outline:none}
        .nc-compare-search-field input[type=search]:focus{outline:none;box-shadow:var(--public-search-focus-shadow)}
        .nc-compare-search-field input::placeholder{color:var(--public-muted)}
        .nc-compare-search-field input::-webkit-search-cancel-button{appearance:none;display:none}
        .nc-compare-panel{position:absolute;z-index:40;inset-inline:0;top:100%;border-top:0;border-radius:0 0 var(--public-search-shell-radius) var(--public-search-shell-radius);padding:4px 6px;background:var(--public-bg);box-shadow:var(--public-picker-panel-shadow)}
        .nc-compare-panel .nc-compare-options{position:static;max-height:min(280px,42vh);padding:0;box-shadow:none}
        .nc-compare-options li{display:flex;flex-direction:column;justify-content:center;gap:3px;min-height:var(--public-picker-option-height);padding:10px 8px;border-radius:var(--public-picker-option-radius);cursor:pointer;font-size:16px;color:var(--public-brand-green);overflow-wrap:anywhere}
        .nc-compare-options li:hover{background:var(--public-hover-surface)}
        .nc-compare-options li[aria-selected=true]{background:var(--public-brand-lime)}
        .nc-compare-options small{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-muted)}
        .nc-compare-credit{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;padding:8px;font-size:max(12px,var(--public-phone-text-floor));color:var(--public-muted)}
        .nc-compare-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
        @media(forced-colors:active){.nc-compare-search-field input[type=search]:focus{outline:2px solid Highlight}.nc-compare-options li[aria-selected=true]{outline:2px solid Highlight}}
        .nc-compare-action{margin:10px 0 0} :global([data-wcs="components-nanoclimatecompare"].nc-compare-action){margin:10px 0 0}.nc-compare-status{margin:8px 0 0}.nc-compare-attribution{grid-column:1/-1;min-width:0;margin-top:-6px}.nc-compare-attribution:empty{display:none}.nc-compare-credit>span{color:#5e5e5e;font:400 12px/1.4 Roboto,Arial,sans-serif;white-space:nowrap}
        .nc-compare-pair dl{margin-top:12px}.nc-compare-pair>section h3.nc-compare-result-name{margin:0 0 12px}
        .nc-compare>p{grid-column:1/-1;color:#536259}
        @media(max-width:900px){.nc-compare{grid-template-columns:minmax(0,1fr);gap:13px}}
        @media(max-width:640px){.nc-compare{margin-top:28px}.nc-compare-pair{grid-template-columns:minmax(0,1fr);gap:10px}.nc-compare-pair>section{padding:17px;min-height:0}.nc-v13-compare-intro h2{font-size:25px}}

        .nc-compare-pair>section{background:var(--public-bg)}
        .nc-compare-pair>section:first-child{background:var(--nc-air-card,#f3f7e2)}
        .nc-compare[data-compare-mode=weather] .nc-compare-pair>section:first-child{background:var(--nc-weather-surface,#eff6ff);border-color:var(--nc-weather-line,#d6e3f5)}

        .nc-compare[data-has-comparison=true] .nc-compare-pair{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
        .nc-compare[data-has-comparison=true] .nc-compare-pair>section:last-of-type{display:contents}
        .nc-compare[data-has-comparison=true] .nc-compare-pair>section:first-of-type,.nc-compare-result{background:var(--nc-air-card,#f3f7e2)}
        .nc-compare[data-compare-mode=weather][data-has-comparison=true] .nc-compare-pair>section:first-of-type,.nc-compare[data-compare-mode=weather] .nc-compare-result{background:var(--nc-weather-surface,#edf5fc);border-color:var(--nc-weather-line,#d6e3f5)}
        .nc-compare[data-has-comparison=true] .nc-compare-pair>section:first-of-type{grid-column:1;grid-row:1}.nc-compare-result{grid-column:2;grid-row:1;display:flex;flex-direction:column;justify-content:flex-start;min-width:0}
        .nc-compare-difference{grid-column:1/-1;grid-row:2;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;border:1px solid var(--nc-card-border,#e5e8dd);border-radius:12px;background:#f8faf4;font-size:max(14px,var(--public-phone-text-floor));line-height:1.4;color:#536259}
        .nc-compare-difference strong{font-size:max(15px,var(--public-phone-text-floor));color:#101d20;font-weight:650;overflow-wrap:anywhere}
        .nc-compare-search-block{min-width:0}.nc-compare[data-has-comparison=true] .nc-compare-search-block{grid-column:1/-1;grid-row:3;padding:4px 0 0}.nc-compare[data-has-comparison=true] .nc-compare-label{color:#536259;font-size:max(13px,var(--public-phone-text-floor))}
        .nc-v14-extra-comparison{grid-column:1/-1;min-width:0;display:grid;grid-template-columns:minmax(0,280px) minmax(0,1fr);align-items:center;gap:12px}.nc-v14-extra-values{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;color:#536259;font-size:max(13px,var(--public-phone-text-floor));overflow-wrap:anywhere}.nc-v14-extra-values strong{display:block;color:#101d20;font-size:17px;font-weight:650;font-variant-numeric:tabular-nums;margin-top:3px}
        @media(max-width:640px){.nc-v14-extra-comparison{grid-template-columns:minmax(0,1fr)}}
        .nc-compare-note{grid-column:1/-1;font-size:max(12px,var(--public-phone-text-floor));line-height:1.45;margin:0;color:#536259;overflow-wrap:anywhere}
        @media(max-width:640px){.nc-compare{margin-top:32px}.nc-compare-pair,.nc-compare[data-has-comparison=true] .nc-compare-pair{grid-template-columns:minmax(0,1fr);gap:12px}.nc-compare-pair>section,.nc-compare-result{padding:17px;min-height:0}.nc-compare-result{grid-column:1;grid-row:2}.nc-compare-difference{grid-row:3}.nc-compare[data-has-comparison=true] .nc-compare-search-block{grid-row:4}}
        @media(max-width:360px){.nc-compare-difference{flex-direction:column;align-items:flex-start;gap:4px}}
`}</style>
    </section>
  );
}
