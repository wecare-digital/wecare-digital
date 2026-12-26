import React, { useCallback, useMemo, useState } from 'react';
import { NanoClimateCompactPill } from './NanoClimateUiPrimitives';
import type {
  AirPoint,
  AirState,
  HealthRecommendationKey,
  PlaceState,
  SearchResult,
  WeatherDay,
  WeatherHour,
  WeatherMinuteSegment,
  WeatherState,
} from './NanoClimateLive.types';

export type OverlayLayer = 'weather' | 'air' | 'clean';
export type OverlayCardView = 'both' | 'weather' | 'air';
type WxSubTab = 'now' | '24h' | '10d' | 'hist';
type AirSubTab = 'now' | '96h' | 'hist';

export interface NanoClimateMapOverlayProps {
  place: PlaceState;
  displayTimeZoneId: string;
  air: AirState | null;
  displayAir: AirState | null;
  weather: WeatherState | null;
  weatherMinutes: WeatherMinuteSegment[];
  weatherHourly: WeatherHour[];
  weatherHistory: WeatherHour[];
  forecastDays: WeatherDay[];
  airForecast: AirPoint[];
  airHistory: AirPoint[];
  units: 'metric' | 'imperial';
  onUnitsChange: ( units: 'metric' | 'imperial' ) => void;
  aqiScalePref: 'local' | 'uaqi';
  onAqiScaleChange: ( next: 'local' | 'uaqi' ) => void;
  canToggleAqiScale: boolean;
  healthPersonaId: string;
  onHealthPersonaChange: ( key: string ) => void;
  dataLoading: boolean;
  query: string;
  results: SearchResult[];
  searchOpen: boolean;
  searchActive: number;
  searchStatus: 'idle' | 'searching' | 'no-results' | 'unavailable';
  onSearchChange: ( value: string ) => void;
  onSearchFocus: () => void;
  onSearchKeyDown: ( e: React.KeyboardEvent<HTMLInputElement> ) => void;
  onChooseResult: ( result: SearchResult ) => void;
  onQuickCity: ( city: PlaceState ) => void;
  onRequestForecast: ( minAirHours?: 24 | 48 | 96 ) => void;
  onRequestAirHistory: () => void;
  onRequestWeatherHistory: () => void;
  mapLayer: OverlayLayer;
  onMapLayerChange: ( next: OverlayLayer ) => void;
  mapReady: boolean;
  mapVisible: boolean;
  mapFailed: boolean;
  hasMapBrowserKey: boolean;
  onRetryMap: () => void;
  mapSlot: React.ReactNode;
}

const QUICK_CITIES: PlaceState[] = [
  { name: 'Kolkata', addr: 'West Bengal, India', lat: 22.5726, lng: 88.3639, regionCode: 'IN' },
  { name: 'New Delhi', addr: 'Delhi, India', lat: 28.6139, lng: 77.209, regionCode: 'IN' },
  { name: 'Mumbai', addr: 'Maharashtra, India', lat: 19.076, lng: 72.8777, regionCode: 'IN' },
  { name: 'Bengaluru', addr: 'Karnataka, India', lat: 12.9716, lng: 77.5946, regionCode: 'IN' },
];

const PERSONA_MAP: Array<{ id: string; key: HealthRecommendationKey; label: string }> = [
  { id: 'general', key: 'generalPopulation', label: 'General' },
  { id: 'children', key: 'children', label: 'Children' },
  { id: 'elderly', key: 'elderly', label: 'Elderly' },
  { id: 'athletes', key: 'athletes', label: 'Athletes' },
  { id: 'pregnant', key: 'pregnantWomen', label: 'Pregnant' },
  { id: 'heart', key: 'heartDiseasePopulation', label: 'Heart' },
  { id: 'respiratory', key: 'lungDiseasePopulation', label: 'Lung' },
];

const FALLBACK_COORDS: Record<string, { x: number; y: number }> = {
  Kolkata: { x: 858, y: 462 },
  'New Delhi': { x: 642, y: 284 },
  Mumbai: { x: 556, y: 546 },
  Bengaluru: { x: 656, y: 694 },
};

function fmtTemp( c: number | undefined, units: 'metric' | 'imperial', decimals = 0 ): string {
  if ( typeof c !== 'number' || !Number.isFinite( c ) ) return '—';
  const v = units === 'metric' ? c : ( c * 9 ) / 5 + 32;
  return ( decimals > 0 ? v.toFixed( decimals ) : String( Math.round( v ) ) ) + '°';
}

function fmtSpeed( kmh: number | undefined, units: 'metric' | 'imperial' ): string {
  if ( typeof kmh !== 'number' || !Number.isFinite( kmh ) ) return '—';
  return units === 'metric' ? `${Math.round( kmh )} km/h` : `${Math.round( kmh * 0.621371 )} mph`;
}

function fmtClock( value: string | number | undefined, timeZone: string, short = false ): string {
  if ( value === undefined || value === '' ) return '—';
  const ms = typeof value === 'number' ? value : Date.parse( value );
  if ( !Number.isFinite( ms ) ) return '—';
  try {
    return new Intl.DateTimeFormat( 'en-IN', short
      ? { hour: 'numeric', hour12: true, timeZone }
      : { hour: 'numeric', minute: '2-digit', hour12: true, timeZone } ).format( new Date( ms ) );
  } catch {
    return '—';
  }
}

function moonLabel( raw: string | undefined ): string {
  if ( !raw ) return '';
  return raw.toLowerCase().replace( /_/g, ' ' ).replace( /\b\w/g, ch => ch.toUpperCase() );
}

function aqiTone( isCpcb: boolean, val: number ): { color: string; bg: string; track: string; pct: number } {
  if ( isCpcb ) {
    if ( val <= 50 ) return { color: '#1a3a2a', bg: '#d1f470', track: '#e4f2be', pct: Math.min( 100, val / 5 ) };
    if ( val <= 100 ) return { color: '#4d6114', bg: '#eef6cf', track: '#e5ecd3', pct: Math.min( 100, val / 5 ) };
    if ( val <= 200 ) return { color: '#8a5a00', bg: '#fef3c7', track: '#efe5be', pct: Math.min( 100, val / 5 ) };
    if ( val <= 300 ) return { color: '#7c4a03', bg: '#fde68a', track: '#eee0b2', pct: Math.min( 100, val / 5 ) };
    return { color: '#374151', bg: '#e5e7eb', track: '#d1d5db', pct: Math.min( 100, val / 5 ) };
  }
  if ( val >= 80 ) return { color: '#1a3a2a', bg: '#d1f470', track: '#e4f2be', pct: val };
  if ( val >= 60 ) return { color: '#4d6114', bg: '#eef6cf', track: '#e5ecd3', pct: val };
  if ( val >= 40 ) return { color: '#8a5a00', bg: '#fef3c7', track: '#efe5be', pct: val };
  if ( val >= 20 ) return { color: '#7c4a03', bg: '#fde68a', track: '#eee0b2', pct: val };
  return { color: '#374151', bg: '#e5e7eb', track: '#d1d5db', pct: Math.max( 8, val ) };
}

function pollBar( code: string, val: number ): { width: number; color: string } {
  const maxes: Record<string, number> = { pm25: 160, pm10: 250, no2: 80, o3: 100, co: 2500, so2: 40, nh3: 100 };
  const ratio = Math.min( 1, Math.max( 0, val / ( maxes[ code.toLowerCase() ] || 100 ) ) );
  return {
    width: Math.max( 5, Math.round( ratio * 100 ) ),
    color: ratio > 0.72 ? '#374151' : ratio > 0.45 ? '#8a5a00' : '#1a3a2a',
  };
}

function WeatherGlyph( { label, size = 22 }: { label?: string; size?: number } ) {
  const t = String( label || '' ).toLowerCase();
  if ( t.includes( 'rain' ) || t.includes( 'shower' ) || t.includes( 'drizzle' ) || t.includes( 'storm' ) ) {
    return (
      <svg width={ size } height={ size } viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M9.5 20h13a4.8 4.8 0 0 0 .6-9.56A6.5 6.5 0 0 0 10.3 9.2 4.3 4.3 0 0 0 9.5 20Z" fill="#dbeafe" stroke="#2c6a91" strokeWidth="1.4" />
        <path d="M12 24l-1.5 3M17 24l-1.5 3M22 24l-1.5 3" stroke="#2c6a91" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  }
  if ( t.includes( 'partly' ) || t.includes( 'mostly clear' ) || t.includes( 'mostly sunny' ) ) {
    return (
      <svg width={ size } height={ size } viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <circle cx="20.5" cy="11.5" r="5" fill="#d1f470" stroke="#1a3a2a" strokeWidth="1.3" />
        <path d="M9.2 23.5h12.2a4.6 4.6 0 0 0 .5-9.18A6 6 0 0 0 10.2 13a4.2 4.2 0 0 0-1 10.5Z" fill="#f1f5f9" stroke="#52635a" strokeWidth="1.35" />
      </svg>
    );
  }
  if ( t.includes( 'cloud' ) || t.includes( 'overcast' ) || t.includes( 'fog' ) || t.includes( 'haze' ) || t.includes( 'mist' ) ) {
    return (
      <svg width={ size } height={ size } viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M9.5 23h13a5.5 5.5 0 0 0 .8-10.94A7 7 0 0 0 9.6 10.6a4.8 4.8 0 0 0-.1 12.4Z" fill="#cbd5e1" stroke="#64748b" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg width={ size } height={ size } viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="6.5" fill="#d1f470" stroke="#1a3a2a" strokeWidth="1.4" />
      <g stroke="#1a3a2a" strokeWidth="1.5" strokeLinecap="round">
        <path d="M16 4.5v2.6M16 24.9v2.6M4.5 16h2.6M24.9 16h2.6M7.9 7.9l1.8 1.8M22.3 22.3l1.8 1.8M24.1 7.9l-1.8 1.8M9.7 22.3l-1.8 1.8" />
      </g>
    </svg>
  );
}

function Sparkline( { values, stroke, fill, height = 58 }: { values: number[]; stroke: string; fill: string; height?: number } ) {
  if ( values.length < 2 ) return null;
  const w = 320;
  const pad = 6;
  const min = Math.min( ...values );
  const max = Math.max( ...values );
  const span = Math.max( 1, max - min );
  const pts = values.map( ( v, i ) => ( {
    x: ( i / ( values.length - 1 ) ) * ( w - pad * 2 ) + pad,
    y: height - pad - ( ( v - min ) / span ) * ( height - pad * 2 ),
  } ) );
  const dLine = pts.map( ( p, i ) => `${i ? 'L' : 'M'}${p.x.toFixed( 1 )} ${p.y.toFixed( 1 )}` ).join( ' ' );
  const dArea = `${dLine} L${pts[ pts.length - 1 ].x.toFixed( 1 )} ${height} L${pts[ 0 ].x.toFixed( 1 )} ${height} Z`;
  return (
    <svg viewBox={ `0 0 ${w} ${height}` } width="100%" height={ height } preserveAspectRatio="none" aria-hidden="true">
      <path d={ dArea } fill={ fill } />
      <path d={ dLine } fill="none" stroke={ stroke } strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export default function NanoClimateMapOverlay( props: NanoClimateMapOverlayProps ) {
  const {
    place,
    displayTimeZoneId,
    air,
    displayAir,
    weather,
    weatherMinutes,
    weatherHourly,
    weatherHistory,
    forecastDays,
    airForecast,
    airHistory,
    units,
    onUnitsChange,
    aqiScalePref,
    onAqiScaleChange,
    canToggleAqiScale,
    healthPersonaId,
    onHealthPersonaChange,
    dataLoading,
    query,
    results,
    searchOpen,
    searchActive,
    searchStatus,
    onSearchChange,
    onSearchFocus,
    onSearchKeyDown,
    onChooseResult,
    onQuickCity,
    onRequestForecast,
    onRequestAirHistory,
    onRequestWeatherHistory,
    mapLayer,
    onMapLayerChange,
    mapVisible,
    mapFailed,
    hasMapBrowserKey,
    onRetryMap,
    mapSlot,
  } = props;

  const [ cardView, setCardView ] = useState<OverlayCardView>( 'both' );
  const [ swapped, setSwapped ] = useState( false );
  const [ wxTab, setWxTab ] = useState<WxSubTab>( 'now' );
  const [ airTab, setAirTab ] = useState<AirSubTab>( 'now' );
  const [ openDay, setOpenDay ] = useState<number>( 0 );
  const [ openPoll, setOpenPoll ] = useState<string | null>( null );

  const today = forecastDays[ 0 ];
  const isCpcb = displayAir?.indexCode === 'ind_cpcb';
  const tone = displayAir ? aqiTone( isCpcb, displayAir.aqi ) : { color: '#52635a', bg: '#f4f7f5', track: '#e5e7eb', pct: 0 };
  const activePersona = PERSONA_MAP.find( p => p.id === healthPersonaId ) || PERSONA_MAP[ 0 ];
  const guidanceText = air?.healthRecommendations?.[ activePersona.key ] || air?.healthRecommendations?.generalPopulation || '';

  const allDayBounds = useMemo( () => {
    const mins = forecastDays.map( d => d.min ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) );
    const maxs = forecastDays.map( d => d.max ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) );
    const min = mins.length ? Math.min( ...mins ) : 0;
    const max = maxs.length ? Math.max( ...maxs ) : 40;
    return { min, max, span: Math.max( 1, max - min ) };
  }, [ forecastDays ] );

  const peakRainPct = useMemo( () => weatherMinutes.reduce( ( m, s ) => Math.max( m, s.probability || 0 ), 0 ), [ weatherMinutes ] );
  const hourlyTemps = useMemo( () => weatherHourly.map( h => h.temp ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) ), [ weatherHourly ] );
  const histTemps = useMemo( () => weatherHistory.map( h => h.temp ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) ), [ weatherHistory ] );
  const histRainTotal = useMemo( () => weatherHistory.reduce( ( s, h ) => s + ( typeof h.rainMm === 'number' ? h.rainMm : 0 ), 0 ), [ weatherHistory ] );

  const pickAirValue = useCallback( ( pt: AirPoint ): number | null => {
    if ( aqiScalePref === 'uaqi' && typeof pt.universalAqi === 'number' ) return pt.universalAqi;
    if ( aqiScalePref === 'local' && typeof pt.localAqi === 'number' ) return pt.localAqi;
    return typeof pt.aqi === 'number' ? pt.aqi : null;
  }, [ aqiScalePref ] );
  const airFcVals = useMemo( () => airForecast.map( pickAirValue ).filter( ( v ): v is number => v !== null ), [ airForecast, pickAirValue ] );
  const airFcPm = useMemo( () => airForecast.map( p => p.pm25 ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) ), [ airForecast ] );
  const airHistVals = useMemo( () => airHistory.map( pickAirValue ).filter( ( v ): v is number => v !== null ), [ airHistory, pickAirValue ] );
  const airHistPm = useMemo( () => airHistory.map( p => p.pm25 ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) ), [ airHistory ] );

  const selectWxTab = ( next: WxSubTab ) => {
    setWxTab( next );
    if ( next === '24h' ) onRequestForecast( 24 );
    if ( next === 'hist' ) onRequestWeatherHistory();
  };

  const selectAirTab = ( next: AirSubTab ) => {
    setAirTab( next );
    if ( next === '96h' ) onRequestForecast( 96 );
    if ( next === 'hist' ) onRequestAirHistory();
  };

  const circ = 2 * Math.PI * 30;
  const dash = ( ( tone.pct / 100 ) * circ ).toFixed( 1 );
  const layerClass = `nco-cards${swapped ? ' is-swapped' : ''}${cardView === 'weather' ? ' only-weather' : cardView === 'air' ? ' only-air' : ''}`;

  return (
    <div className="nco-stage" data-nc-map-overlay="true" data-map-layer={ mapLayer } data-card-view={ cardView }>
      {/* Full-bleed live map backdrop */}
      <div className="nco-map-canvas-layer" aria-label="Interactive location map">
        { mapSlot }
        { ( !hasMapBrowserKey || mapFailed || !mapVisible ) && (
          <div className="nco-fallback-map" aria-hidden={ mapVisible && !mapFailed }>
            <svg className="nco-fallback-svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
              <defs>
                <pattern id="nco-grid" width="90" height="90" patternUnits="userSpaceOnUse">
                  <path d="M 90 0 L 0 0 0 90" fill="none" stroke="rgba(26,58,42,0.045)" strokeWidth="1" />
                </pattern>
                <radialGradient id="nco-rain" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#2b6cb0" stopOpacity="0.30" />
                  <stop offset="100%" stopColor="#63b3ed" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="nco-aqi" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#374151" stopOpacity="0.36" />
                  <stop offset="55%" stopColor="#9a6700" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#d1f470" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="1440" height="900" fill="#d4e9f0" />
              <rect width="1440" height="900" fill="url(#nco-grid)" />
              <path d="M 180 0 L 1440 0 L 1440 520 L 1220 470 L 1090 420 L 1015 390 L 970 315 L 885 270 L 790 225 L 710 140 L 635 120 L 545 190 L 455 245 L 405 330 L 340 420 L 220 435 L 180 410 Z" fill="#dbe6df" stroke="#fff" strokeWidth="1.5" />
              <path d="M 595 148 L 652 126 L 692 142 L 708 188 L 698 228 L 728 262 L 790 296 L 856 322 L 892 316 L 948 336 L 992 318 L 1030 330 L 1014 378 L 978 398 L 948 426 L 920 404 L 892 414 L 876 462 L 842 492 L 798 526 L 764 584 L 738 648 L 718 712 L 692 778 L 656 804 L 626 766 L 600 698 L 574 622 L 550 554 L 538 498 L 496 472 L 442 448 L 430 410 L 468 386 L 448 350 L 494 316 L 544 274 L 566 218 L 595 148 Z" fill="#e6efe8" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M 718 796 C 734 794 746 814 740 834 C 735 852 716 854 710 838 C 706 824 708 798 718 796 Z" fill="#dbe6df" stroke="#fff" strokeWidth="1.5" />
              { mapLayer === 'weather' && <>
                <circle cx="556" cy="546" r="145" fill="url(#nco-rain)" />
                <circle cx="858" cy="462" r="130" fill="url(#nco-rain)" opacity="0.55" />
              </> }
              { mapLayer === 'air' && <>
                <circle cx="642" cy="284" r="185" fill="url(#nco-aqi)" />
                <circle cx="858" cy="462" r="150" fill="url(#nco-aqi)" opacity="0.7" />
              </> }
              { QUICK_CITIES.map( city => {
                const pos = FALLBACK_COORDS[ city.name ] || { x: 700, y: 480 };
                const active = place.name === city.name;
                return (
                  <g key={ city.name } transform={ `translate(${pos.x},${pos.y})` } onClick={ () => onQuickCity( city ) } style={ { cursor: 'pointer' } }>
                    <circle r={ active ? 9 : 6 } fill={ active ? '#1a3a2a' : '#fff' } stroke={ active ? '#d1f470' : '#1a3a2a' } strokeWidth="2.5" />
                    <circle r="2.8" fill={ active ? '#d1f470' : '#1a3a2a' } />
                    <text className="nco-pin-label" x="13" y="4">{ city.name }</text>
                  </g>
                );
              } ) }
            </svg>
            { mapFailed && (
              <div className="nco-map-retry-bar" role="status">
                <span>Could not load map tiles</span>
                <NanoClimateCompactPill onClick={ onRetryMap }>Try again</NanoClimateCompactPill>
              </div>
            ) }
          </div>
        ) }
      </div>

      {/* Top Floating Search Bar + Units */}
      <div className="nco-topbar" role="search" aria-label="Search climate location">
        <span className="nco-brand"><i aria-hidden="true" />Nano Climate</span>
        <div className="nco-search-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            role="combobox"
            aria-autocomplete="list"
            value={ query }
            onChange={ e => onSearchChange( e.target.value ) }
            onFocus={ onSearchFocus }
            onKeyDown={ onSearchKeyDown }
            placeholder="Search city or PIN code"
            aria-label="Search city or PIN code"
            aria-expanded={ searchOpen && results.length > 0 }
            aria-controls="nco-search-results"
            autoComplete="off"
          />
          { searchOpen && results.length > 0 && (
            <ul id="nco-search-results" className="nco-search-menu" role="listbox" aria-label="Matching places">
              { results.map( ( r, i ) => (
                <li
                  key={ `${r.name}-${r.addr}-${i}` }
                  role="option"
                  aria-selected={ i === searchActive }
                  onPointerDown={ e => { e.preventDefault(); onChooseResult( r ); } }
                >
                  <strong>{ r.name }</strong>
                  { r.addr && <span>{ r.addr }</span> }
                </li>
              ) ) }
            </ul>
          ) }
          { searchStatus === 'no-results' && <div className="nco-search-note" role="status">No matching place. Try a city or PIN code.</div> }
        </div>
        <div className="nco-unit-seg" role="group" aria-label="Temperature unit">
          <NanoClimateCompactPill className={ units === 'metric' ? 'is-active' : '' } aria-pressed={ units === 'metric' } onClick={ () => onUnitsChange( 'metric' ) }>°C</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ units === 'imperial' ? 'is-active' : '' } aria-pressed={ units === 'imperial' } onClick={ () => onUnitsChange( 'imperial' ) }>°F</NanoClimateCompactPill>
        </div>
      </div>

      {/* Quick Indian city pills */}
      <nav className="nco-city-strip" aria-label="Quick locations">
        { QUICK_CITIES.map( city => (
          <NanoClimateCompactPill
            key={ city.name }
            className={ place.name === city.name ? 'is-active' : '' }
            onClick={ () => onQuickCity( city ) }
          >
            { city.name }
          </NanoClimateCompactPill>
        ) ) }
      </nav>

      {/* Two Floating Cards on Top of Full Map */}
      <div className={ layerClass }>
        {/* LEFT CARD: WEATHER */}
        <article className="nco-card nco-card-weather" aria-label="Weather">
          <div className="nco-card-head">
            <div>
              <h2>Weather</h2>
              <p className="nco-loc" data-wc-no-translate="true">{ place.name }{ place.addr && place.addr !== place.name ? ` · ${place.addr.split( ',' )[ 0 ]}` : '' }</p>
            </div>
            <span className="nco-pill-meta tnum">{ weather?.currentTime ? fmtClock( weather.currentTime, displayTimeZoneId ) : ( dataLoading ? 'Loading…' : 'Live' ) }</span>
          </div>

          <div className="nco-sub-seg" role="group" aria-label="Weather sections">
            { ( [ [ 'now', 'Now' ], [ '24h', '24h' ], [ '10d', '10 days' ], [ 'hist', 'Past 24h' ] ] as const ).map( ( [ k, label ] ) => (
              <NanoClimateCompactPill key={ k } className={ wxTab === k ? 'is-active' : '' } aria-pressed={ wxTab === k } onClick={ () => selectWxTab( k ) }>{ label }</NanoClimateCompactPill>
            ) ) }
          </div>

          { wxTab === 'now' && (
            weather ? (
              <>
                <div className="nco-wx-hero">
                  <div>
                    <div className="nco-wx-temp tnum">{ fmtTemp( weather.temp, units ) }</div>
                    <div className="nco-wx-cond">{ weather.condition || 'Current conditions' }</div>
                    <div className="nco-wx-hl tnum">
                      { typeof weather.feelsLike === 'number' ? `Feels ${fmtTemp( weather.feelsLike, units )}` : '' }
                      { today?.max !== undefined && today?.min !== undefined ? ` · H ${fmtTemp( today.max, units )} L ${fmtTemp( today.min, units )}` : '' }
                    </div>
                  </div>
                  <div className="nco-wx-glyph"><WeatherGlyph label={ weather.condition } size={ 40 } /></div>
                </div>

                { forecastDays.length > 0 && (
                  <div className="nco-days-grid">
                    { forecastDays.slice( 0, 3 ).map( ( day, idx ) => (
                      <div key={ day.time } className="nco-day-tile">
                        <span className="nco-day-name">{ idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : day.label }</span>
                        <div className="nco-day-icon"><WeatherGlyph label={ day.condition } size={ 20 } /></div>
                        <div className="nco-day-temps tnum">{ fmtTemp( day.max, units ) }<span>{ fmtTemp( day.min, units ) }</span></div>
                        <span className="nco-day-rain tnum">{ day.dayDetails?.rainProb ?? day.rainProb ?? 0 }%{ typeof day.dayDetails?.rainMm === 'number' ? ` · ${day.dayDetails.rainMm.toFixed( 1 )}mm` : '' }</span>
                      </div>
                    ) ) }
                  </div>
                ) }

                { weatherMinutes.length > 0 && (
                  <div className="nco-nowcast">
                    <div className="nco-nowcast-head">
                      <strong>6-hour rain nowcast</strong>
                      <span className="tnum">{ peakRainPct > 0 ? `Peak ${peakRainPct}%` : 'Dry next 6 hours' }</span>
                    </div>
                    <div className="nco-nowcast-bars">
                      { weatherMinutes.slice( 0, 24 ).map( ( seg, i ) => (
                        <div
                          key={ seg.startTime || i }
                          className={ `nco-nowcast-bar${seg.probability > 0 ? ' is-wet' : ''}` }
                          style={ { height: `${seg.probability > 0 ? Math.max( 24, Math.min( 100, seg.probability ) ) : 18}%` } }
                          title={ `${fmtClock( seg.startTime, displayTimeZoneId )}: ${seg.probability}% (${seg.qpfMm.toFixed( 2 )} mm)` }
                        />
                      ) ) }
                    </div>
                    <div className="nco-nowcast-axis tnum">
                      <span>{ fmtClock( weatherMinutes[ 0 ]?.startTime, displayTimeZoneId ) }</span>
                      <span>+3h</span>
                      <span>+6h</span>
                    </div>
                  </div>
                ) }

                <div className="nco-metrics-grid">
                  { typeof weather.humidity === 'number' && (
                    <div className="nco-metric"><span>Humidity</span><strong className="tnum">{ weather.humidity }%</strong>{ typeof weather.dewPoint === 'number' && <small className="tnum">Dew { fmtTemp( weather.dewPoint, units, 1 ) }</small> }</div>
                  ) }
                  { ( typeof weather.heatIndex === 'number' || typeof weather.windChill === 'number' ) && (
                    <div className="nco-metric"><span>Heat / Chill</span><strong className="tnum">{ fmtTemp( weather.heatIndex, units ) } / { fmtTemp( weather.windChill, units ) }</strong>{ typeof weatherHourly[ 0 ]?.wetBulb === 'number' && <small className="tnum">Wet-bulb { fmtTemp( weatherHourly[ 0 ].wetBulb, units, 1 ) }</small> }</div>
                  ) }
                  { typeof weather.windSpeed === 'number' && (
                    <div className="nco-metric"><span>Wind</span><strong className="tnum">{ fmtSpeed( weather.windSpeed, units ) } { weather.windDir || '' }</strong><small className="tnum">{ typeof weather.windDeg === 'number' ? `${weather.windDeg}°` : '' }{ typeof weather.windGust === 'number' ? ` · Gust ${Math.round( weather.windGust )}` : '' }</small></div>
                  ) }
                  { typeof weather.pressureHpa === 'number' && (
                    <div className="nco-metric"><span>Pressure</span><strong className="tnum">{ Math.round( weather.pressureHpa ) } hPa</strong><small>Sea level</small></div>
                  ) }
                  { ( typeof weather.uv === 'number' || typeof weather.cloudCover === 'number' ) && (
                    <div className="nco-metric"><span>UV / Cloud</span><strong className="tnum">UV { weather.uv ?? '—' } · { weather.cloudCover ?? '—' }%</strong>{ typeof weather.visibilityKm === 'number' && <small className="tnum">Vis { weather.visibilityKm } km</small> }</div>
                  ) }
                  { ( typeof weather.rainProb === 'number' || typeof weather.stormProb === 'number' ) && (
                    <div className="nco-metric"><span>Rain / Storm</span><strong className="tnum">{ weather.rainProb ?? 0 }% / { weather.stormProb ?? 0 }%</strong><small className="tnum">QPF { ( weather.rainMm ?? 0 ).toFixed( 1 ) } mm</small></div>
                  ) }
                </div>

                { ( today?.sunrise || today?.moonPhase ) && (
                  <div className="nco-metrics-grid cols-2">
                    { ( today?.sunrise || today?.sunset ) && (
                      <div className="nco-metric">
                        <span>Daylight</span>
                        <strong className="tnum">{ fmtClock( today.sunrise, displayTimeZoneId ) } → { fmtClock( today.sunset, displayTimeZoneId ) }</strong>
                        { typeof weather.temperatureChange === 'number' && <small className="tnum">24h Δ { weather.temperatureChange >= 0 ? '+' : '' }{ weather.temperatureChange.toFixed( 1 ) }°C</small> }
                      </div>
                    ) }
                    { today?.moonPhase && (
                      <div className="nco-metric">
                        <span>Moon</span>
                        <strong>{ moonLabel( today.moonPhase ) }</strong>
                        <small className="tnum">Rise { fmtClock( today.moonrise, displayTimeZoneId ) } · Set { fmtClock( today.moonset, displayTimeZoneId ) }</small>
                      </div>
                    ) }
                  </div>
                ) }
              </>
            ) : <p className="nco-empty" role="status">{ dataLoading ? 'Loading live weather…' : 'Weather unavailable for this location.' }</p>
          ) }

          { wxTab === '24h' && (
            weatherHourly.length > 0 ? (
              <>
                <div className="nco-spark-box">
                  <div className="nco-row-head"><span>Next 24h temperature</span><strong className="tnum">{ hourlyTemps.length ? `${fmtTemp( Math.min( ...hourlyTemps ), units )} – ${fmtTemp( Math.max( ...hourlyTemps ), units )}` : '' }</strong></div>
                  <Sparkline values={ hourlyTemps } stroke="#1a3a2a" fill="rgba(209,244,112,0.45)" />
                  <div className="nco-spark-stats tnum">
                    <span>Peak rain <strong>{ Math.max( ...weatherHourly.map( h => h.rainProb ?? 0 ) ) }%</strong></span>
                    <span>Max UV <strong>{ Math.max( ...weatherHourly.map( h => h.uv ?? 0 ) ) }</strong></span>
                    <span>Peak gust <strong>{ Math.max( ...weatherHourly.map( h => Math.round( h.windGust ?? 0 ) ) ) }</strong></span>
                  </div>
                </div>
                <div className="nco-hour-strip">
                  { weatherHourly.slice( 0, 24 ).map( h => (
                    <div key={ h.time } className="nco-hour-chip tnum">
                      <span>{ fmtClock( h.time, displayTimeZoneId, true ) }</span>
                      <WeatherGlyph label={ h.condition } size={ 20 } />
                      <strong>{ fmtTemp( h.temp, units ) }</strong>
                      { typeof h.wetBulb === 'number' && <small>WB { fmtTemp( h.wetBulb, units ) }</small> }
                      { typeof h.humidity === 'number' && <small>{ h.humidity }% · UV { h.uv ?? 0 }</small> }
                      <small>{ Math.round( h.windSpeed ?? 0 ) } { h.windDir || '' }</small>
                      <small>{ h.rainProb ?? 0 }% rain</small>
                    </div>
                  ) ) }
                </div>
              </>
            ) : <p className="nco-empty" role="status">Loading 24-hour forecast…</p>
          ) }

          { wxTab === '10d' && (
            forecastDays.length > 0 ? (
              <div className="nco-day-list">
                { forecastDays.slice( 0, 10 ).map( ( day, idx ) => {
                  const left = typeof day.min === 'number' ? Math.round( ( ( day.min - allDayBounds.min ) / allDayBounds.span ) * 100 ) : 0;
                  const width = typeof day.min === 'number' && typeof day.max === 'number' ? Math.max( 8, Math.round( ( ( day.max - day.min ) / allDayBounds.span ) * 100 ) ) : 20;
                  const isOpen = openDay === idx;
                  return (
                    <div key={ day.time } className={ `nco-day-card${isOpen ? ' is-open' : ''}` }>
                      <NanoClimateCompactPill className="nco-day-btn" aria-expanded={ isOpen } onClick={ () => setOpenDay( isOpen ? -1 : idx ) }>
                        <span className="nco-d-label">{ idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : day.label } <small>{ day.dateLabel }</small></span>
                        <WeatherGlyph label={ day.condition } size={ 18 } />
                        <span className="nco-d-rain tnum">{ day.dayDetails?.rainProb ?? day.rainProb ?? 0 }%</span>
                        <span className="nco-range"><i style={ { left: `${left}%`, width: `${width}%` } } /></span>
                        <strong className="tnum">{ fmtTemp( day.min, units ) } / { fmtTemp( day.max, units ) }</strong>
                      </NanoClimateCompactPill>
                      { isOpen && (
                        <div className="nco-day-expand">
                          <div className="nco-d-meta tnum">
                            { typeof day.feelsLikeMin === 'number' && typeof day.feelsLikeMax === 'number' ? `Feels ${fmtTemp( day.feelsLikeMin, units )}–${fmtTemp( day.feelsLikeMax, units )} · ` : '' }
                            { day.sunrise ? `${fmtClock( day.sunrise, displayTimeZoneId )}–${fmtClock( day.sunset, displayTimeZoneId )}` : '' }
                            { day.moonPhase ? ` · ${moonLabel( day.moonPhase )}` : '' }
                          </div>
                          <div className="nco-dn-grid">
                            <div className="nco-dn-col">
                              <strong>Day · { day.dayDetails?.condition || day.condition || '—' }</strong>
                              <span className="tnum">Rain { day.dayDetails?.rainProb ?? 0 }% ({ ( day.dayDetails?.rainMm ?? 0 ).toFixed( 1 ) } mm) · Storm { day.dayDetails?.stormProb ?? 0 }%</span>
                              <span className="tnum">Wind { fmtSpeed( day.dayDetails?.windSpeed, units ) } { day.dayDetails?.windDir || '' } · Hum { day.dayDetails?.humidity ?? '—' }% · UV { day.dayDetails?.uv ?? '—' }</span>
                            </div>
                            <div className="nco-dn-col">
                              <strong>Night · { day.nightDetails?.condition || day.nightCondition || '—' }</strong>
                              <span className="tnum">Rain { day.nightDetails?.rainProb ?? 0 }% ({ ( day.nightDetails?.rainMm ?? 0 ).toFixed( 1 ) } mm) · Storm { day.nightDetails?.stormProb ?? 0 }%</span>
                              <span className="tnum">Wind { fmtSpeed( day.nightDetails?.windSpeed, units ) } { day.nightDetails?.windDir || '' } · Hum { day.nightDetails?.humidity ?? '—' }% · Cloud { day.nightDetails?.cloudCover ?? '—' }%</span>
                            </div>
                          </div>
                        </div>
                      ) }
                    </div>
                  );
                } ) }
              </div>
            ) : <p className="nco-empty" role="status">10-day forecast loading…</p>
          ) }

          { wxTab === 'hist' && (
            weatherHistory.length > 0 ? (
              <>
                <div className="nco-spark-box">
                  <div className="nco-row-head"><span>Past 24h temperature</span><strong className="tnum">{ histTemps.length ? `${fmtTemp( Math.min( ...histTemps ), units )} – ${fmtTemp( Math.max( ...histTemps ), units )}` : '' }</strong></div>
                  <Sparkline values={ histTemps } stroke="#52635a" fill="rgba(82,99,90,0.18)" />
                  <div className="nco-spark-stats tnum">
                    <span>Rain total <strong>{ histRainTotal.toFixed( 1 ) } mm</strong></span>
                    <span>Max humidity <strong>{ Math.max( ...weatherHistory.map( h => h.humidity ?? 0 ) ) }%</strong></span>
                    <span>Hours <strong>{ weatherHistory.length }h</strong></span>
                  </div>
                </div>
                <div className="nco-hour-strip">
                  { weatherHistory.map( h => (
                    <div key={ h.time } className="nco-hour-chip tnum">
                      <span>{ fmtClock( h.time, displayTimeZoneId, true ) }</span>
                      <WeatherGlyph label={ h.condition } size={ 18 } />
                      <strong>{ fmtTemp( h.temp, units ) }</strong>
                      { typeof h.wetBulb === 'number' && <small>WB { fmtTemp( h.wetBulb, units ) }</small> }
                      { typeof h.dewPoint === 'number' && <small>Dew { fmtTemp( h.dewPoint, units ) }</small> }
                      <small>{ h.humidity ?? '—' }% · { Math.round( h.pressureHpa ?? 0 ) }</small>
                    </div>
                  ) ) }
                </div>
              </>
            ) : <p className="nco-empty" role="status">Loading past 24h weather…</p>
          ) }
        </article>

        {/* RIGHT CARD: AIR QUALITY */}
        <article className="nco-card nco-card-air" aria-label="Air quality">
          <div className="nco-card-head">
            <div>
              <h2>Air quality</h2>
              <p className="nco-loc" data-wc-no-translate="true">{ place.name }{ place.addr && place.addr !== place.name ? ` · ${place.addr.split( ',' )[ 0 ]}` : '' }</p>
            </div>
            { canToggleAqiScale && (
              <div className="nco-aqi-seg" role="group" aria-label="Air quality index scale">
                <NanoClimateCompactPill className={ aqiScalePref === 'local' ? 'is-active' : '' } aria-pressed={ aqiScalePref === 'local' } onClick={ () => onAqiScaleChange( 'local' ) }>{ air?.localIndex?.code === 'ind_cpcb' ? 'CPCB' : 'Local' }</NanoClimateCompactPill>
                <NanoClimateCompactPill className={ aqiScalePref === 'uaqi' ? 'is-active' : '' } aria-pressed={ aqiScalePref === 'uaqi' } onClick={ () => onAqiScaleChange( 'uaqi' ) }>UAQI</NanoClimateCompactPill>
              </div>
            ) }
          </div>

          <div className="nco-sub-seg" role="group" aria-label="Air quality sections">
            { ( [ [ 'now', 'Now (7+7)' ], [ '96h', '96h forecast' ], [ 'hist', 'Past 24h' ] ] as const ).map( ( [ k, label ] ) => (
              <NanoClimateCompactPill key={ k } className={ airTab === k ? 'is-active' : '' } aria-pressed={ airTab === k } onClick={ () => selectAirTab( k ) }>{ label }</NanoClimateCompactPill>
            ) ) }
          </div>

          { airTab === 'now' && (
            displayAir ? (
              <>
                <div className="nco-aqi-hero">
                  <div className="nco-gauge">
                    <svg viewBox="0 0 74 74" width="74" height="74" aria-hidden="true">
                      <circle cx="37" cy="37" r="30" fill="none" stroke={ tone.track } strokeWidth="7" />
                      <circle cx="37" cy="37" r="30" fill="none" stroke={ tone.color } strokeWidth="7" strokeLinecap="round" strokeDasharray={ `${dash} ${circ.toFixed( 1 )}` } transform="rotate(-90 37 37)" />
                    </svg>
                    <span className="tnum">{ displayAir.aqiDisplay || String( displayAir.aqi ) }</span>
                  </div>
                  <div>
                    <div className="nco-aqi-cat">{ displayAir.word }</div>
                    <div className="nco-aqi-badges">
                      <span className="nco-aqi-pill" style={ { background: tone.bg, color: tone.color } }><i style={ { background: tone.color } } />{ displayAir.indexName || ( isCpcb ? 'NAQI (IN)' : 'Universal AQI' ) }</span>
                      { displayAir.dominant && <span className="nco-aqi-pill">Main: <strong>{ displayAir.dominant.toUpperCase().replace( 'PM25', 'PM2.5' ) }</strong></span> }
                    </div>
                  </div>
                </div>

                { displayAir.pollutants.length > 0 && (
                  <div className="nco-poll-list">
                    <div className="nco-row-head"><span>Pollutants ({ displayAir.pollutants.length } live)</span><small>Tap for sources &amp; effects</small></div>
                    { displayAir.pollutants.map( p => {
                      const bar = pollBar( p.code, p.value );
                      const isOpen = openPoll === p.code;
                      return (
                        <div key={ p.code } className={ `nco-poll-card${isOpen ? ' is-open' : ''}` }>
                          <NanoClimateCompactPill className="nco-poll-btn" aria-expanded={ isOpen } onClick={ () => setOpenPoll( isOpen ? null : p.code ) }>
                            <span className="nco-p-name">{ p.label }</span>
                            <span className="nco-p-track"><i style={ { width: `${bar.width}%`, background: bar.color } } /></span>
                            <span className="nco-p-val tnum">{ p.value.toFixed( 1 ) } <small>{ p.unit }</small></span>
                          </NanoClimateCompactPill>
                          { isOpen && (
                            <div className="nco-poll-info">
                              { p.fullName && <p><strong>{ p.fullName }</strong></p> }
                              { p.sources && <p><strong>Sources:</strong> { p.sources }</p> }
                              { p.effects && <p><strong>Effects:</strong> { p.effects }</p> }
                            </div>
                          ) }
                        </div>
                      );
                    } ) }
                  </div>
                ) }

                { guidanceText && (
                  <div className="nco-guidance-wrap">
                    <div className="nco-row-head"><span>Health guidance (7 groups)</span></div>
                    <div className="nco-persona-chips">
                      { PERSONA_MAP.filter( p => air?.healthRecommendations?.[ p.key ] ).map( p => (
                        <NanoClimateCompactPill
                          key={ p.id }
                          className={ healthPersonaId === p.id ? 'is-active' : '' }
                          aria-pressed={ healthPersonaId === p.id }
                          onClick={ () => onHealthPersonaChange( p.id ) }
                        >
                          { p.label }
                        </NanoClimateCompactPill>
                      ) ) }
                    </div>
                    <div className="nco-guidance-box">{ guidanceText }</div>
                  </div>
                ) }
              </>
            ) : <p className="nco-empty" role="status">{ dataLoading ? 'Loading live air quality…' : 'Air quality unavailable for this location.' }</p>
          ) }

          { airTab === '96h' && (
            airFcVals.length > 0 ? (
              <>
                <div className="nco-spark-box">
                  <div className="nco-row-head"><span>Next { airForecast.length }h AQI forecast</span><strong className="tnum">{ Math.min( ...airFcVals ) } – { Math.max( ...airFcVals ) }</strong></div>
                  <Sparkline values={ airFcVals } stroke={ tone.color } fill={ tone.bg } height={ 66 } />
                </div>
                { airFcPm.length > 1 && (
                  <div className="nco-spark-box">
                    <div className="nco-row-head"><span>Next { airForecast.length }h PM2.5 (µg/m³)</span><strong className="tnum">{ Math.min( ...airFcPm ).toFixed( 0 ) } – { Math.max( ...airFcPm ).toFixed( 0 ) }</strong></div>
                    <Sparkline values={ airFcPm } stroke="#374151" fill="rgba(55,65,81,0.16)" height={ 52 } />
                  </div>
                ) }
                <div className="nco-hour-strip">
                  { airForecast.filter( ( _, i ) => i % 6 === 0 ).map( pt => (
                    <div key={ pt.time } className="nco-hour-chip tnum">
                      <span>{ fmtClock( pt.time, displayTimeZoneId, true ) }</span>
                      <strong>{ pickAirValue( pt ) ?? '—' }</strong>
                      { typeof pt.pm25 === 'number' && <small>PM2.5 { pt.pm25.toFixed( 0 ) }</small> }
                    </div>
                  ) ) }
                </div>
              </>
            ) : <p className="nco-empty" role="status">Loading 96-hour air forecast…</p>
          ) }

          { airTab === 'hist' && (
            airHistVals.length > 0 ? (
              <>
                <div className="nco-spark-box">
                  <div className="nco-row-head"><span>Past 24h AQI</span><strong className="tnum">{ Math.min( ...airHistVals ) } – { Math.max( ...airHistVals ) }</strong></div>
                  <Sparkline values={ airHistVals } stroke="#52635a" fill="rgba(82,99,90,0.18)" height={ 66 } />
                </div>
                { airHistPm.length > 1 && (
                  <div className="nco-spark-box">
                    <div className="nco-row-head"><span>Past 24h PM2.5 (µg/m³)</span><strong className="tnum">{ Math.min( ...airHistPm ).toFixed( 0 ) } – { Math.max( ...airHistPm ).toFixed( 0 ) }</strong></div>
                    <Sparkline values={ airHistPm } stroke="#374151" fill="rgba(55,65,81,0.16)" height={ 52 } />
                  </div>
                ) }
                <div className="nco-hour-strip">
                  { airHistory.filter( ( _, i ) => i % 2 === 0 ).map( pt => (
                    <div key={ pt.time } className="nco-hour-chip tnum">
                      <span>{ fmtClock( pt.time, displayTimeZoneId, true ) }</span>
                      <strong>{ pickAirValue( pt ) ?? '—' }</strong>
                      { typeof pt.pm25 === 'number' && <small>PM2.5 { pt.pm25.toFixed( 0 ) }</small> }
                    </div>
                  ) ) }
                </div>
              </>
            ) : <p className="nco-empty" role="status">Loading past 24h air history…</p>
          ) }
        </article>
      </div>

      {/* Bottom Floating Pill Dock: Map Layers + Card Switch */}
      <div className="nco-bottom-dock" role="toolbar" aria-label="Map layers and card switch">
        <div className="nco-dock-pill" role="group" aria-label="Map layer">
          <NanoClimateCompactPill className={ mapLayer === 'weather' ? 'is-active' : '' } aria-pressed={ mapLayer === 'weather' } onClick={ () => onMapLayerChange( 'weather' ) }>Weather</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ mapLayer === 'air' ? 'is-active' : '' } aria-pressed={ mapLayer === 'air' } onClick={ () => onMapLayerChange( 'air' ) }>Air quality</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ `nco-desktop-only${mapLayer === 'clean' ? ' is-active' : ''}` } aria-pressed={ mapLayer === 'clean' } onClick={ () => onMapLayerChange( 'clean' ) }>Clean</NanoClimateCompactPill>
        </div>
        <div className="nco-dock-pill" role="group" aria-label="Switch cards">
          <NanoClimateCompactPill className={ `nco-desktop-only${cardView === 'both' ? ' is-dark-active' : ''}` } aria-pressed={ cardView === 'both' } onClick={ () => setCardView( 'both' ) }>Both</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ cardView === 'weather' ? 'is-dark-active' : '' } aria-pressed={ cardView === 'weather' } onClick={ () => setCardView( 'weather' ) }>Weather</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ cardView === 'air' ? 'is-dark-active' : '' } aria-pressed={ cardView === 'air' } onClick={ () => setCardView( 'air' ) }>Air</NanoClimateCompactPill>
          <NanoClimateCompactPill className="nco-desktop-only" aria-label="Swap card sides" onClick={ () => setSwapped( s => !s ) }>⇄ Swap</NanoClimateCompactPill>
        </div>
      </div>

      <style jsx global>{`
        .nco-stage{position:relative;width:100%;min-height:calc(100svh - var(--public-shell-header-height,64px));height:calc(100svh - var(--public-shell-header-height,64px));max-height:940px;overflow:hidden;background:#d4e9f0;font-family:var(--font-sans);color:#1a3a2a}
        .nco-map-canvas-layer{position:absolute;inset:0;z-index:1}
        .nco-map-canvas-layer .vl-live-side-map-canvas{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-height:100%!important;opacity:0;transition:opacity .3s ease}
        .nco-map-canvas-layer .vl-live-side-map-canvas.is-visible{opacity:1}
        .nco-fallback-map{position:absolute;inset:0;z-index:2}
        .nco-fallback-svg{width:100%;height:100%;display:block}
        .nco-pin-label{font-family:var(--font-sans);font-size:12px;font-weight:700;fill:#1a3a2a;paint-order:stroke fill;stroke:#fff;stroke-width:4px;stroke-linejoin:round}
        .nco-map-retry-bar{position:absolute;bottom:84px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.95);padding:8px 14px;border-radius:999px;box-shadow:0 8px 24px rgba(26,58,42,.12);font-size:12.5px}

        .nco-topbar{position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.96);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(26,58,42,.09);border-radius:999px;padding:4px 6px 4px 14px;box-shadow:0 10px 28px rgba(26,58,42,.13);max-width:calc(100% - 24px)}
        .nco-brand{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:#1a3a2a;white-space:nowrap;padding-right:10px;border-right:1px solid rgba(26,58,42,.10)}
        .nco-brand i{width:9px;height:9px;border-radius:50%;background:#d1f470;box-shadow:0 0 0 2px #1a3a2a;display:inline-block}
        .nco-search-wrap{position:relative;display:flex;align-items:center;min-width:160px}
        .nco-search-wrap svg{width:14px;height:14px;color:#52635a;flex-shrink:0}
        .nco-search-wrap input{border:0;outline:0;background:transparent;font:inherit;font-size:13.5px;color:#1a3a2a;width:190px;padding:8px;min-width:0}
        .nco-search-menu{position:absolute;top:calc(100% + 10px);left:-14px;width:270px;list-style:none;margin:0;padding:6px;background:#fff;border:1px solid rgba(26,58,42,.10);border-radius:16px;box-shadow:0 16px 36px rgba(26,58,42,.14);z-index:45;max-height:260px;overflow-y:auto}
        .nco-search-menu li{display:flex;flex-direction:column;gap:2px;padding:9px 12px;border-radius:10px;cursor:pointer;font-size:13px}
        .nco-search-menu li[aria-selected=true],.nco-search-menu li:hover{background:#f4f7f5}
        .nco-search-menu span{font-size:11.5px;color:#52635a}
        .nco-search-note{position:absolute;top:calc(100% + 10px);left:-14px;background:#fff;padding:8px 12px;border-radius:12px;font-size:12px;color:#52635a;box-shadow:0 8px 20px rgba(26,58,42,.12);white-space:nowrap}

        .nco-unit-seg,.nco-aqi-seg{display:inline-flex;background:#f4f7f5;border-radius:999px;padding:2px;gap:2px;border:1px solid rgba(26,58,42,.08)}
        .nco-stage .vl-ui-compact-pill{min-height:36px;min-width:36px;padding:0 10px;border-color:transparent;background:transparent;color:#52635a;font-size:12px;font-weight:650;border-radius:999px}
        .nco-stage .vl-ui-compact-pill:hover{color:#1a3a2a;background:rgba(26,58,42,.05)}
        .nco-stage .vl-ui-compact-pill.is-active{background:#d1f470;color:#1a3a2a;border-color:transparent}
        .nco-stage .vl-ui-compact-pill.is-dark-active{background:#1a3a2a;color:#fff;border-color:transparent}

        .nco-city-strip{position:absolute;top:66px;left:50%;transform:translateX(-50%);z-index:25;display:flex;gap:6px;flex-wrap:nowrap}
        .nco-city-strip .vl-ui-compact-pill{background:rgba(255,255,255,.90);border:1px solid rgba(26,58,42,.09);color:#1a3a2a;box-shadow:0 3px 10px rgba(26,58,42,.06);min-height:32px;padding:0 12px}

        .nco-cards{position:absolute;inset:18px 18px 78px 18px;z-index:20;display:flex;justify-content:space-between;align-items:stretch;gap:18px;pointer-events:none}
        .nco-cards.is-swapped{flex-direction:row-reverse}
        .nco-cards.only-weather .nco-card-air,.nco-cards.only-air .nco-card-weather{display:none}
        .nco-cards.only-weather{justify-content:flex-start}
        .nco-cards.only-air{justify-content:flex-end}
        .nco-cards.is-swapped.only-weather{justify-content:flex-end}
        .nco-cards.is-swapped.only-air{justify-content:flex-start}

        .nco-card{pointer-events:auto;width:392px;max-width:calc(100vw - 24px);max-height:100%;overflow-y:auto;scrollbar-width:thin;background:rgba(255,255,255,.96);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);border:1px solid rgba(26,58,42,.09);border-radius:var(--public-card-radius,24px);padding:18px;box-shadow:0 18px 46px rgba(26,58,42,.12),0 2px 8px rgba(26,58,42,.05);display:flex;flex-direction:column;gap:12px}
        .nco-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
        .nco-card-head h2{margin:0;font-size:16px;font-weight:700;color:#1a3a2a;letter-spacing:-.02em}
        .nco-loc{margin:2px 0 0;font-size:12px;color:#52635a;font-weight:500}
        .nco-pill-meta{font-size:11px;font-weight:600;color:#52635a;background:#f4f7f5;padding:4px 9px;border-radius:999px;white-space:nowrap}

        .nco-sub-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;background:#f4f7f5;border-radius:12px;padding:3px;gap:2px}
        .nco-sub-seg .vl-ui-compact-pill{border-radius:9px;min-height:32px;font-size:11.5px;padding:0 6px}
        .nco-sub-seg .vl-ui-compact-pill.is-active{background:#fff;color:#1a3a2a;box-shadow:0 1px 4px rgba(26,58,42,.10)}

        .nco-wx-hero{display:flex;align-items:center;justify-content:space-between;gap:10px}
        .nco-wx-temp{font-size:44px;font-weight:700;letter-spacing:-.04em;line-height:1;color:#1a3a2a}
        .nco-wx-cond{font-size:13.5px;font-weight:650;color:#384e43;margin-top:3px}
        .nco-wx-hl{font-size:12px;color:#52635a}
        .nco-wx-glyph{width:58px;height:58px;border-radius:16px;background:#f4f7f5;display:grid;place-items:center;flex-shrink:0}

        .nco-days-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
        .nco-day-tile{background:#f4f7f5;border-radius:15px;padding:10px 6px;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}
        .nco-day-name{font-size:11px;font-weight:600;color:#52635a}
        .nco-day-icon{width:30px;height:30px;border-radius:50%;background:#fff;display:grid;place-items:center}
        .nco-day-temps{font-size:13px;font-weight:700;color:#1a3a2a}
        .nco-day-temps span{font-size:11px;font-weight:500;color:#52635a;margin-left:3px}
        .nco-day-rain{font-size:10px;color:#52635a}

        .nco-nowcast,.nco-spark-box{background:#f4f7f5;border-radius:14px;padding:10px 11px;display:flex;flex-direction:column;gap:6px}
        .nco-nowcast-head,.nco-row-head,.nco-spark-stats,.nco-nowcast-axis{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11.5px;color:#52635a}
        .nco-nowcast-head strong,.nco-row-head strong,.nco-spark-stats strong{color:#1a3a2a;font-weight:650}
        .nco-nowcast-bars{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:2px;height:22px;align-items:end}
        .nco-nowcast-bar{border-radius:3px 3px 1px 1px;background:#d5e0d8;min-height:4px}
        .nco-nowcast-bar.is-wet{background:#2c6a91}
        .nco-nowcast-axis{font-size:10px}

        .nco-metrics-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
        .nco-metrics-grid.cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}
        .nco-metric{background:#f4f7f5;border-radius:12px;padding:8px 9px;display:flex;flex-direction:column;gap:1px;min-width:0}
        .nco-metric span{font-size:10.5px;color:#52635a;font-weight:500}
        .nco-metric strong{font-size:12px;color:#1a3a2a;font-weight:700;line-height:1.25}
        .nco-metric small{font-size:10px;color:#52635a}

        .nco-hour-strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin}
        .nco-hour-chip{flex:0 0 64px;background:#f4f7f5;border-radius:13px;padding:8px 5px;display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center}
        .nco-hour-chip span{font-size:10px;color:#52635a;font-weight:600}
        .nco-hour-chip strong{font-size:13px;color:#1a3a2a;font-weight:700}
        .nco-hour-chip small{font-size:9.5px;color:#52635a;white-space:nowrap}

        .nco-day-list{display:flex;flex-direction:column;gap:6px}
        .nco-day-card{background:#f4f7f5;border-radius:13px;overflow:hidden}
        .nco-stage .nco-day-btn{width:100%;display:grid!important;grid-template-columns:80px 22px 32px 1fr auto;align-items:center;gap:6px;padding:8px 10px!important;border-radius:0!important;text-align:left;min-height:42px}
        .nco-d-label{font-size:11.5px;font-weight:650;color:#1a3a2a;white-space:nowrap}
        .nco-d-label small{display:block;font-size:9.5px;font-weight:500;color:#52635a}
        .nco-d-rain{font-size:10.5px;color:#52635a}
        .nco-range{height:4px;border-radius:99px;background:#dde5df;position:relative;overflow:hidden;display:block}
        .nco-range i{position:absolute;top:0;bottom:0;border-radius:99px;background:#1a3a2a;display:block}
        .nco-day-expand{padding:0 10px 9px;border-top:1px solid rgba(26,58,42,.08)}
        .nco-d-meta{margin-top:6px;font-size:10px;color:#52635a}
        .nco-dn-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px}
        .nco-dn-col{background:#fff;border-radius:10px;padding:7px;display:flex;flex-direction:column;gap:2px;font-size:10px;color:#52635a}
        .nco-dn-col strong{font-size:11px;color:#1a3a2a}

        .nco-aqi-hero{display:flex;align-items:center;gap:14px}
        .nco-gauge{position:relative;width:74px;height:74px;flex-shrink:0}
        .nco-gauge span{position:absolute;inset:0;display:grid;place-items:center;font-size:21px;font-weight:700;color:#1a3a2a}
        .nco-aqi-cat{font-size:16px;font-weight:700;color:#1a3a2a}
        .nco-aqi-badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
        .nco-aqi-pill{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:3px 9px;border-radius:999px;background:#f4f7f5;color:#1a3a2a}
        .nco-aqi-pill i{width:6px;height:6px;border-radius:50%;display:inline-block}

        .nco-poll-list{display:flex;flex-direction:column;gap:5px}
        .nco-poll-card{background:#f4f7f5;border-radius:12px;overflow:hidden}
        .nco-stage .nco-poll-btn{width:100%;display:grid!important;grid-template-columns:46px 1fr 84px;align-items:center;gap:8px;padding:7px 10px!important;border-radius:0!important;min-height:36px}
        .nco-p-name{font-size:12px;font-weight:700;color:#1a3a2a;text-align:left}
        .nco-p-track{height:5px;border-radius:99px;background:#dde5df;overflow:hidden;display:block}
        .nco-p-track i{display:block;height:100%;border-radius:99px}
        .nco-p-val{font-size:11.5px;font-weight:650;color:#1a3a2a;text-align:right;white-space:nowrap}
        .nco-p-val small{font-size:9.5px;font-weight:500;color:#52635a}
        .nco-poll-info{padding:0 10px 8px;border-top:1px solid rgba(26,58,42,.08);font-size:11px;line-height:1.45;color:#384e43}
        .nco-poll-info p{margin:5px 0 0}

        .nco-guidance-wrap{display:flex;flex-direction:column;gap:6px}
        .nco-persona-chips{display:flex;flex-wrap:wrap;gap:4px}
        .nco-persona-chips .vl-ui-compact-pill{min-height:28px;padding:0 8px;font-size:10.5px;background:#fff;border:1px solid rgba(26,58,42,.10);color:#52635a}
        .nco-persona-chips .vl-ui-compact-pill.is-active{background:#1a3a2a;color:#fff;border-color:#1a3a2a}
        .nco-guidance-box{background:#f4f7f5;border-radius:13px;padding:10px 11px;font-size:12px;line-height:1.48;color:#384e43;border-left:3px solid #1a3a2a}
        .nco-empty{margin:0;padding:16px 12px;background:#f4f7f5;border-radius:14px;font-size:12.5px;color:#52635a}

        .nco-bottom-dock{position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;max-width:calc(100% - 20px)}
        .nco-dock-pill{display:inline-flex;align-items:center;gap:2px;background:rgba(255,255,255,.96);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(26,58,42,.09);border-radius:999px;padding:4px;box-shadow:0 10px 28px rgba(26,58,42,.13)}
        .tnum{font-variant-numeric:tabular-nums}

        @media(max-width:980px){
          .nco-stage{height:calc(100svh - 56px);max-height:none}
          .nco-city-strip,.nco-brand,.nco-desktop-only{display:none!important}
          .nco-topbar{top:10px;padding:4px 6px 4px 12px}
          .nco-search-wrap input{width:140px}
          .nco-cards{inset:auto 10px 68px 10px;height:58svh;justify-content:center!important}
          .nco-card{width:100%;max-width:440px}
          .nco-cards:not(.only-air) .nco-card-air{display:none}
          .nco-cards.only-air .nco-card-weather{display:none}
          .nco-bottom-dock{bottom:10px;gap:6px}
          .nco-stage .vl-ui-compact-pill{padding:0 10px;font-size:11.5px}
        }
      `}</style>
    </div>
  );
}
