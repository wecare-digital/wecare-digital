import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE } from '../config/constants';
import { glyphs } from '../lib/iconGlyphs';
import { NanoClimateCompactPill } from './NanoClimateUiPrimitives';
import { buildAirAiBrief, buildWeatherAiBrief, type AirAiFocus, type WeatherAiFocus } from './NanoClimateAiBrief';
import NanoClimateAiChat from './NanoClimateAiChat';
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
export type OverlayCardView = 'both' | 'weather' | 'air' | 'chat';
export type MapBaseStyle = 'roadmap' | 'terrain' | 'hybrid';
export type PlaceEmbedMode = 'off' | 'streetview' | 'place';
type WxSubTab = 'now' | '24h' | '10d' | 'hist';
type AirSubTab = 'now' | '96h' | 'hist';
type WxMetricKey = 'temp' | 'rain' | 'wind' | 'humidity' | 'uv';
type AirMetricKey = 'aqi' | 'pm25' | 'pm10' | 'no2' | 'o3' | 'co' | 'so2';
interface NearbyPlace { name: string; primaryType?: string; lat?: number; lng?: number; mapUrl?: string; }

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
  rateLimited?: boolean;
  onRetryReadings?: () => void;
  query: string;
  results: SearchResult[];
  searchOpen: boolean;
  searchActive: number;
  searchStatus: 'idle' | 'searching' | 'no-results' | 'unavailable';
  onSearchChange: ( value: string ) => void;
  onSearchFocus: () => void;
  onSearchClose?: () => void;
  onSearchKeyDown: ( e: React.KeyboardEvent<HTMLInputElement> ) => void;
  onChooseResult: ( result: SearchResult ) => void;
  onQuickCity: ( city: PlaceState ) => void;
  onRequestForecast: ( minAirHours?: 24 | 48 | 96 ) => void;
  onRequestAirHistory: () => void;
  onRequestWeatherHistory: () => void;
  mapLayer: OverlayLayer;
  onMapLayerChange: ( next: OverlayLayer ) => void;
  mapBaseStyle?: MapBaseStyle;
  onMapBaseStyleChange?: ( next: MapBaseStyle ) => void;
  precipitationAvailable?: boolean;
  placeEmbedMode?: PlaceEmbedMode;
  onPlaceEmbedModeChange?: ( next: PlaceEmbedMode ) => void;
  placeEmbedUrl?: string;
  streetViewStatus?: 'idle' | 'checking' | 'ok' | 'none';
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

// Curated zero-cost Bharat directory for instant 0ms autocomplete before/without provider calls.
const INDIA_DIRECTORY: Array<PlaceState & { aliases?: string[] }> = [
  ...QUICK_CITIES,
  { name: 'Chennai', addr: 'Tamil Nadu, India', lat: 13.0827, lng: 80.2707, regionCode: 'IN', aliases: [ 'madras' ] },
  { name: 'Hyderabad', addr: 'Telangana, India', lat: 17.385, lng: 78.4867, regionCode: 'IN' },
  { name: 'Pune', addr: 'Maharashtra, India', lat: 18.5204, lng: 73.8567, regionCode: 'IN' },
  { name: 'Ahmedabad', addr: 'Gujarat, India', lat: 23.0225, lng: 72.5714, regionCode: 'IN' },
  { name: 'Jaipur', addr: 'Rajasthan, India', lat: 26.9124, lng: 75.7873, regionCode: 'IN' },
  { name: 'Lucknow', addr: 'Uttar Pradesh, India', lat: 26.8467, lng: 80.9462, regionCode: 'IN' },
  { name: 'Kochi', addr: 'Kerala, India', lat: 9.9312, lng: 76.2673, regionCode: 'IN', aliases: [ 'cochin' ] },
  { name: 'Chandigarh', addr: 'Chandigarh, India', lat: 30.7333, lng: 76.7794, regionCode: 'IN' },
  { name: 'Bhubaneswar', addr: 'Odisha, India', lat: 20.2961, lng: 85.8245, regionCode: 'IN' },
  { name: 'Guwahati', addr: 'Assam, India', lat: 26.1445, lng: 91.7362, regionCode: 'IN' },
  { name: 'Patna', addr: 'Bihar, India', lat: 25.5941, lng: 85.1376, regionCode: 'IN' },
  { name: 'Bhopal', addr: 'Madhya Pradesh, India', lat: 23.2599, lng: 77.4126, regionCode: 'IN' },
  { name: 'Indore', addr: 'Madhya Pradesh, India', lat: 22.7196, lng: 75.8577, regionCode: 'IN' },
  { name: 'Surat', addr: 'Gujarat, India', lat: 21.1702, lng: 72.8311, regionCode: 'IN' },
  { name: 'Panaji', addr: 'Goa, India', lat: 15.4909, lng: 73.8278, regionCode: 'IN', aliases: [ 'goa' ] },
  { name: 'Srinagar', addr: 'Jammu and Kashmir, India', lat: 34.0837, lng: 74.7973, regionCode: 'IN' },
  { name: 'Shimla', addr: 'Himachal Pradesh, India', lat: 31.1048, lng: 77.1734, regionCode: 'IN' },
  { name: 'Dehradun', addr: 'Uttarakhand, India', lat: 30.3165, lng: 78.0322, regionCode: 'IN' },
  { name: 'Varanasi', addr: 'Uttar Pradesh, India', lat: 25.3176, lng: 82.9739, regionCode: 'IN', aliases: [ 'kashi', 'banaras' ] },
  { name: 'Amritsar', addr: 'Punjab, India', lat: 31.634, lng: 74.8723, regionCode: 'IN' },
  { name: 'Visakhapatnam', addr: 'Andhra Pradesh, India', lat: 17.6868, lng: 83.2185, regionCode: 'IN', aliases: [ 'vizag' ] },
  { name: 'Coimbatore', addr: 'Tamil Nadu, India', lat: 11.0168, lng: 76.9558, regionCode: 'IN' },
  { name: 'Nagpur', addr: 'Maharashtra, India', lat: 21.1458, lng: 79.0882, regionCode: 'IN' },
  { name: 'Thiruvananthapuram', addr: 'Kerala, India', lat: 8.5241, lng: 76.9366, regionCode: 'IN', aliases: [ 'trivandrum' ] },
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

function fmtDaylightDuration( sunrise?: string, sunset?: string ): string {
  if ( !sunrise || !sunset ) return '';
  const a = Date.parse( sunrise );
  const b = Date.parse( sunset );
  if ( !Number.isFinite( a ) || !Number.isFinite( b ) || b <= a ) return '';
  const mins = Math.round( ( b - a ) / 60000 );
  return `${Math.floor( mins / 60 )}h ${mins % 60}m`;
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

function Sparkline( { values, stroke, fill, height = 56 }: { values: number[]; stroke: string; fill: string; height?: number } ) {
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
    rateLimited,
    onRetryReadings,
    query,
    results,
    searchOpen,
    searchActive,
    searchStatus,
    onSearchChange,
    onSearchFocus,
    onSearchClose,
    onSearchKeyDown,
    onChooseResult,
    onQuickCity,
    onRequestForecast,
    onRequestAirHistory,
    onRequestWeatherHistory,
    mapLayer,
    onMapLayerChange,
    mapBaseStyle = 'roadmap',
    onMapBaseStyleChange,
    precipitationAvailable,
    placeEmbedMode = 'off',
    onPlaceEmbedModeChange,
    placeEmbedUrl = '',
    streetViewStatus = 'idle',
    mapVisible,
    mapFailed,
    hasMapBrowserKey,
    onRetryMap,
    mapSlot,
  } = props;

  const [ cardView, setCardView ] = useState<OverlayCardView>( 'weather' );
  const swapped = false;
  const switchCard = ( v: 'weather' | 'air' | 'chat' ) => {
    setCardView( v );
    if ( v !== 'chat' && mapLayer !== 'clean' ) onMapLayerChange( v );
  };
  const cardSwitch = (
    <div className="nco-card-switch" role="group" aria-label="Choose card">
      <NanoClimateCompactPill className={ cardView === 'weather' || cardView === 'both' ? 'is-active' : '' } aria-pressed={ cardView === 'weather' || cardView === 'both' } onClick={ () => switchCard( 'weather' ) }>Weather</NanoClimateCompactPill>
      <NanoClimateCompactPill className={ cardView === 'air' ? 'is-active' : '' } aria-pressed={ cardView === 'air' } onClick={ () => switchCard( 'air' ) }>Air quality</NanoClimateCompactPill>
      <NanoClimateCompactPill className={ cardView === 'chat' ? 'is-active' : '' } aria-pressed={ cardView === 'chat' } onClick={ () => switchCard( 'chat' ) }>Ask AI</NanoClimateCompactPill>
    </div>
  );
  const [ wxTab, setWxTab ] = useState<WxSubTab>( 'now' );
  const [ airTab, setAirTab ] = useState<AirSubTab>( 'now' );
  const [ wxMetric, setWxMetric ] = useState<WxMetricKey>( 'temp' );
  const [ airMetric, setAirMetric ] = useState<AirMetricKey>( 'aqi' );
  const [ selWxHour, setSelWxHour ] = useState<number>( 0 );
  const [ selAirFcHour, setSelAirFcHour ] = useState<number>( 0 );
  const [ elevationEntry, setElevationEntry ] = useState<{ key: string; meters: number } | null>( null );
  const [ nearbyEntry, setNearbyEntry ] = useState<{ key: string; category: 'park' | 'hospital'; items: NearbyPlace[] } | null>( null );
  const [ nearbyBusy, setNearbyBusy ] = useState<'idle' | 'park' | 'hospital'>( 'idle' );
  const [ nearbyErr, setNearbyErr ] = useState<string>( '' );
  const [ openDay, setOpenDay ] = useState<number>( 0 );
  const [ openPoll, setOpenPoll ] = useState<string | null>( null );
  const [ wxAiFocus, setWxAiFocus ] = useState<WeatherAiFocus>( 'overview' );
  const [ airAiFocus, setAirAiFocus ] = useState<AirAiFocus>( 'overview' );
  const [ localDropdownOpen, setLocalDropdownOpen ] = useState( false );
  const searchWrapRef = useRef<HTMLDivElement | null>( null );

  const weatherAiBrief = useMemo(
    () => buildWeatherAiBrief( weather, forecastDays, weatherMinutes, weatherHourly, units, wxAiFocus ),
    [ weather, forecastDays, weatherMinutes, weatherHourly, units, wxAiFocus ],
  );
  const airAiBrief = useMemo(
    () => buildAirAiBrief( displayAir, airForecast, airAiFocus ),
    [ displayAir, airForecast, airAiFocus ],
  );

  // Instant 0ms Bharat directory matches merged with live provider suggestions.
  const combinedResults = useMemo<SearchResult[]>( () => {
    const q = query.trim().toLowerCase();
    if ( !q ) return [];
    const instant: SearchResult[] = INDIA_DIRECTORY.filter( item =>
      item.name.toLowerCase().startsWith( q )
      || item.addr.toLowerCase().includes( q )
      || ( item.aliases || [] ).some( alias => alias.startsWith( q ) || alias.includes( q ) )
    ).slice( 0, 6 ).map( item => ( {
      name: item.name,
      addr: item.addr,
      place: { name: item.name, addr: item.addr, lat: item.lat, lng: item.lng, regionCode: item.regionCode },
    } ) );
    const seen = new Set( instant.map( r => r.name.toLowerCase() ) );
    for ( const r of results ) {
      const k = r.name.toLowerCase();
      if ( !seen.has( k ) ) {
        seen.add( k );
        instant.push( r );
      }
    }
    return instant.slice( 0, 7 );
  }, [ query, results ] );

  const menuOpen = localDropdownOpen && query.trim().length > 0 && ( searchOpen || combinedResults.length > 0 );

  const elevCoordKey = `${place.lat.toFixed( 2 )},${place.lng.toFixed( 2 )}`;
  const elevationM = elevationEntry?.key === elevCoordKey ? elevationEntry.meters : null;
  const activeNearby = nearbyEntry?.key === elevCoordKey ? nearbyEntry : null;

  useEffect( () => {
    let alive = true;
    const ac = new AbortController();
    fetch( API_BASE + '/vayulok/environment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify( { operation: 'elevation', latitude: place.lat, longitude: place.lng } ),
      signal: ac.signal,
    } )
      .then( r => ( r.ok ? r.json() : null ) )
      .then( ( data: { results?: Array<{ elevation?: number }> } | null ) => {
        if ( !alive ) return;
        const elev = data?.results?.[ 0 ]?.elevation;
        if ( typeof elev === 'number' && Number.isFinite( elev ) ) {
          setElevationEntry( { key: elevCoordKey, meters: Math.round( elev ) } );
        }
      } )
      .catch( () => { /* optional metadata */ } );
    return () => { alive = false; ac.abort(); };
  }, [ place.lat, place.lng, elevCoordKey ] );

  const loadNearby = async ( category: 'park' | 'hospital' ) => {
    setNearbyBusy( category );
    setNearbyErr( '' );
    try {
      const res = await fetch( API_BASE + '/vayulok/environment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( { operation: 'nearby_places', latitude: place.lat, longitude: place.lng, category } ),
      } );
      if ( res.ok ) {
        const data = ( await res.json() ) as { places?: NearbyPlace[] };
        const items = Array.isArray( data?.places ) ? data.places : [];
        setNearbyEntry( { key: elevCoordKey, category, items } );
        if ( !items.length ) setNearbyErr( `No nearby ${category}s found within 5 km.` );
      } else {
        setNearbyErr( 'Nearby places lookup unavailable right now.' );
      }
    } catch {
      setNearbyErr( 'Nearby places lookup unavailable right now.' );
    }
    setNearbyBusy( 'idle' );
  };

  const closeDropdown = useCallback( () => {
    setLocalDropdownOpen( false );
    onSearchClose?.();
  }, [ onSearchClose ] );

  useEffect( () => {
    if ( !menuOpen ) return;
    const onPointer = ( e: MouseEvent | TouchEvent ) => {
      if ( searchWrapRef.current && e.target instanceof Node && !searchWrapRef.current.contains( e.target ) ) {
        closeDropdown();
      }
    };
    document.addEventListener( 'mousedown', onPointer, true );
    document.addEventListener( 'touchstart', onPointer, true );
    return () => {
      document.removeEventListener( 'mousedown', onPointer, true );
      document.removeEventListener( 'touchstart', onPointer, true );
    };
  }, [ menuOpen, closeDropdown ] );

  const today = forecastDays[ 0 ];
  const daylightLength = fmtDaylightDuration( today?.sunrise, today?.sunset );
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
  const pickAirMetric = useCallback( ( pt: AirPoint, metric: AirMetricKey ): number | null => {
    if ( metric === 'aqi' ) return pickAirValue( pt );
    if ( metric === 'pm25' ) {
      if ( typeof pt.pm25 === 'number' && Number.isFinite( pt.pm25 ) ) return pt.pm25;
      const found = pt.pollutants?.find( p => p.code.toLowerCase() === 'pm25' );
      return typeof found?.value === 'number' && Number.isFinite( found.value ) ? found.value : null;
    }
    const found = pt.pollutants?.find( p => p.code.toLowerCase() === metric );
    return typeof found?.value === 'number' && Number.isFinite( found.value ) ? found.value : null;
  }, [ pickAirValue ] );

  const airFcVals = useMemo( () => airForecast.map( pickAirValue ).filter( ( v ): v is number => v !== null ), [ airForecast, pickAirValue ] );
  const airFcMetricVals = useMemo( () => airForecast.map( p => pickAirMetric( p, airMetric ) ).filter( ( v ): v is number => v !== null ), [ airForecast, pickAirMetric, airMetric ] );
  const airHistVals = useMemo( () => airHistory.map( pickAirValue ).filter( ( v ): v is number => v !== null ), [ airHistory, pickAirValue ] );
  const airHistMetricVals = useMemo( () => airHistory.map( p => pickAirMetric( p, airMetric ) ).filter( ( v ): v is number => v !== null ), [ airHistory, pickAirMetric, airMetric ] );

  const pm25Reading = useMemo( () => displayAir?.pollutants.find( p => p.code.toLowerCase() === 'pm25' ), [ displayAir ] );
  const whoPm25Ratio = pm25Reading && Number.isFinite( pm25Reading.value ) ? pm25Reading.value / 15 : null;

  const pressureTrend = useMemo( () => {
    const samples = weatherHistory.filter( h => typeof h.pressureHpa === 'number' && Number.isFinite( h.pressureHpa ) );
    if ( samples.length < 3 ) return '';
    const latest = samples[ samples.length - 1 ].pressureHpa as number;
    const prevIdx = Math.max( 0, samples.length - 4 );
    const delta = latest - ( samples[ prevIdx ].pressureHpa as number );
    if ( delta >= 1.2 ) return 'Rising';
    if ( delta <= -1.2 ) return 'Falling';
    return 'Steady';
  }, [ weatherHistory ] );

  const bestCleanHour = useMemo( () => {
    if ( airForecast.length < 4 ) return null;
    const sample = airForecast.slice( 0, 24 );
    let best: AirPoint | null = null;
    let bestVal = isCpcb ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    for ( const pt of sample ) {
      const v = pickAirValue( pt );
      if ( v === null ) continue;
      if ( isCpcb ? v < bestVal : v > bestVal ) {
        bestVal = v;
        best = pt;
      }
    }
    return best ? { time: best.time, value: bestVal } : null;
  }, [ airForecast, isCpcb, pickAirValue ] );

  const bestOutdoorHour = useMemo( () => {
    if ( weatherHourly.length < 4 ) return null;
    const sample = weatherHourly.slice( 0, 12 );
    let best = sample[ 0 ];
    for ( const h of sample ) {
      const score = ( h.rainProb ?? 0 ) * 2 + Math.abs( ( h.temp ?? 24 ) - 24 );
      const bestScore = ( best.rainProb ?? 0 ) * 2 + Math.abs( ( best.temp ?? 24 ) - 24 );
      if ( score < bestScore ) best = h;
    }
    return best;
  }, [ weatherHourly ] );

  const wxMetricSeries = useMemo( () => {
    if ( wxMetric === 'rain' ) return { label: 'Next 24h rain chance (%)', unit: '%', stroke: '#2c6a91', fill: 'rgba(44,106,145,0.22)', vals: weatherHourly.map( h => h.rainProb ?? 0 ) };
    if ( wxMetric === 'wind' ) return { label: `Next 24h wind (${units === 'metric' ? 'km/h' : 'mph'})`, unit: units === 'metric' ? ' km/h' : ' mph', stroke: '#1a3a2a', fill: 'rgba(26,58,42,0.16)', vals: weatherHourly.map( h => Math.round( ( h.windSpeed ?? 0 ) * ( units === 'metric' ? 1 : 0.621371 ) ) ) };
    if ( wxMetric === 'humidity' ) return { label: 'Next 24h humidity (%)', unit: '%', stroke: '#0f766e', fill: 'rgba(15,118,110,0.20)', vals: weatherHourly.map( h => h.humidity ?? 0 ) };
    if ( wxMetric === 'uv' ) return { label: 'Next 24h UV index', unit: '', stroke: '#8a5a00', fill: 'rgba(254,243,199,0.65)', vals: weatherHourly.map( h => h.uv ?? 0 ) };
    return { label: 'Next 24h temperature', unit: '°', stroke: '#1a3a2a', fill: 'rgba(209,244,112,0.45)', vals: hourlyTemps };
  }, [ wxMetric, weatherHourly, units, hourlyTemps ] );

  const airMetricMeta: Record<AirMetricKey, { label: string; unit: string; stroke: string; fill: string }> = {
    aqi: { label: isCpcb ? 'CPCB AQI' : 'AQI', unit: '', stroke: tone.color, fill: tone.bg },
    pm25: { label: 'PM2.5', unit: ' µg/m³', stroke: '#374151', fill: 'rgba(55,65,81,0.16)' },
    pm10: { label: 'PM10', unit: ' µg/m³', stroke: '#8a5a00', fill: 'rgba(138,90,0,0.16)' },
    no2: { label: 'NO₂', unit: ' ppb', stroke: '#2c6a91', fill: 'rgba(44,106,145,0.18)' },
    o3: { label: 'O₃', unit: ' ppb', stroke: '#0f766e', fill: 'rgba(15,118,110,0.18)' },
    co: { label: 'CO', unit: ' ppb', stroke: '#6b7280', fill: 'rgba(107,114,128,0.18)' },
    so2: { label: 'SO₂', unit: ' ppb', stroke: '#7c4a03', fill: 'rgba(124,74,3,0.16)' },
  };

  const precipTypeLabel = weather?.precipitationType && !/^none$/i.test( weather.precipitationType )
    ? moonLabel( weather.precipitationType )
    : '';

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
  const layerClass = `nco-cards${swapped ? ' is-swapped' : ''}${cardView === 'air' ? ' only-air' : cardView === 'chat' ? ' only-chat' : ' only-weather'}`;

  return (
    <div className="nco-stage" data-nc-map-overlay="true" data-map-layer={ mapLayer } data-card-view={ cardView }>
      {/* Full-bleed live map canvas or free place / street view embed */}
      <div className="nco-map-canvas-layer" aria-label="Interactive location map">
        { mapSlot }
        { placeEmbedMode !== 'off' && placeEmbedUrl && (
          <div className="nco-embed-wrap">
            <iframe
              src={ placeEmbedUrl }
              title="Place view"
              className="nco-embed-frame"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
            <div className="nco-embed-bar" role="status">
              <span>{ placeEmbedMode === 'streetview' && streetViewStatus === 'ok' ? 'Street view' : 'Place view' }</span>
              { onPlaceEmbedModeChange && (
                <NanoClimateCompactPill onClick={ () => onPlaceEmbedModeChange( 'off' ) }>Back to map</NanoClimateCompactPill>
              ) }
            </div>
          </div>
        ) }
        { placeEmbedMode !== 'off' && !placeEmbedUrl && streetViewStatus === 'checking' && (
          <div className="nco-map-notice" role="status">Checking street imagery…</div>
        ) }
        { placeEmbedMode === 'off' && ( !hasMapBrowserKey || mapFailed || !mapVisible ) && (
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
                    <text className="nco-pin-label" x="13" y="4" data-wc-no-translate="true">{ city.name }</text>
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
        <span className="nco-brand" data-wc-no-translate="true"><i aria-hidden="true" />Nano Climate</span>
        <div className="nco-search-wrap" ref={ searchWrapRef }>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            { glyphs.search }
          </svg>
          <input
            type="search"
            role="combobox"
            aria-autocomplete="list"
            value={ query }
            onChange={ e => {
              setLocalDropdownOpen( true );
              onSearchChange( e.target.value );
            } }
            onFocus={ () => {
              setLocalDropdownOpen( true );
              onSearchFocus();
            } }
            onKeyDown={ e => {
              if ( e.key === 'Escape' ) {
                e.preventDefault();
                if ( menuOpen ) closeDropdown();
                else if ( query ) onSearchChange( '' );
                return;
              }
              if ( e.key === 'Enter' && combinedResults.length > 0 ) {
                e.preventDefault();
                const pick = combinedResults[ Math.max( 0, Math.min( searchActive, combinedResults.length - 1 ) ) ];
                if ( pick ) {
                  // Clear first: clearing starts a new selection sequence, so clearing after
                  // choosing cancels a Geocoder-backed pick (PIN codes, non-listed places).
                  closeDropdown();
                  onSearchChange( '' );
                  onChooseResult( pick );
                }
                return;
              }
              onSearchKeyDown( e );
            } }
            placeholder="Search city or PIN"
            aria-label="Search city or PIN"
            aria-expanded={ menuOpen }
            aria-controls="nco-search-results"
            autoComplete="off"
          />
          { query.length > 0 && (
            <NanoClimateCompactPill
              className="nco-clear-btn"
              aria-label="Clear search"
              onClick={ () => { onSearchChange( '' ); closeDropdown(); } }
            >
              ×
            </NanoClimateCompactPill>
          ) }
          { menuOpen && combinedResults.length > 0 && (
            <ul id="nco-search-results" className="nco-search-menu" role="listbox" aria-label="Matching places" data-wc-no-translate="true">
              { combinedResults.map( ( r, i ) => (
                <li
                  key={ `${r.name}-${r.addr}-${i}` }
                  role="option"
                  aria-selected={ i === Math.max( 0, searchActive ) }
                  onPointerDown={ e => {
                    e.preventDefault();
                    closeDropdown();
                    onSearchChange( '' );
                    onChooseResult( r );
                  } }
                >
                  <strong>{ r.name }</strong>
                  { r.addr && <span>{ r.addr }</span> }
                </li>
              ) ) }
            </ul>
          ) }
          { localDropdownOpen && query.trim().length >= 2 && combinedResults.length === 0 && searchStatus === 'searching' && (
            <div className="nco-search-note" role="status">Searching places…</div>
          ) }
          { localDropdownOpen && query.trim().length >= 2 && combinedResults.length === 0 && searchStatus === 'no-results' && (
            <div className="nco-search-note" role="status">No matching place. Try a city, town or PIN code.</div>
          ) }
          { localDropdownOpen && query.trim().length >= 2 && combinedResults.length === 0 && searchStatus === 'unavailable' && (
            <div className="nco-search-note" role="status">Live place search is temporarily unavailable. Try a major city or latitude, longitude.</div>
          ) }
        </div>
        <div className="nco-unit-seg" role="group" aria-label="Temperature unit" data-wc-no-translate="true">
          <NanoClimateCompactPill className={ units === 'metric' ? 'is-active' : '' } aria-pressed={ units === 'metric' } aria-label="Celsius" onClick={ () => onUnitsChange( 'metric' ) }>°C</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ units === 'imperial' ? 'is-active' : '' } aria-pressed={ units === 'imperial' } aria-label="Fahrenheit" onClick={ () => onUnitsChange( 'imperial' ) }>°F</NanoClimateCompactPill>
        </div>
      </div>

      {/* Quick Indian city pills */}
      <nav className="nco-city-strip" aria-label="Quick locations" data-wc-no-translate="true">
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

      {/* Single Floating Card followed by Weather / Air quality switch */}
      <div className={ layerClass }>
        <div className="nco-card-column">
        {/* WEATHER CARD */}
        <article className="nco-card nco-card-weather" aria-label="Weather">
          <div className="nco-card-head">
            <div>
              <h2>Weather</h2>
              <p className="nco-loc" data-wc-no-translate="true">{ place.name }{ place.addr && place.addr !== place.name ? ` · ${place.addr.split( ',' )[ 0 ]}` : '' }{ elevationM !== null ? ` · ${elevationM} m elev` : '' }</p>
            </div>
            <span className="nco-pill-meta tnum" data-wc-no-translate="true">{ weather?.currentTime ? fmtClock( weather.currentTime, displayTimeZoneId ) : ( dataLoading ? '…' : 'Live' ) }</span>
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
                    <div className="nco-wx-temp tnum" data-wc-no-translate="true">{ fmtTemp( weather.temp, units ) }</div>
                    <div className="nco-wx-cond">{ weather.condition || 'Current conditions' }</div>
                    <div className="nco-wx-hl tnum">
                      { typeof weather.feelsLike === 'number' && <><span>Feels like </span><b data-wc-no-translate="true">{ fmtTemp( weather.feelsLike, units ) }</b></> }
                      { today?.max !== undefined && today?.min !== undefined && <span data-wc-no-translate="true">{ ` · H ${fmtTemp( today.max, units )} L ${fmtTemp( today.min, units )}` }</span> }
                    </div>
                  </div>
                  <div className="nco-wx-glyph"><WeatherGlyph label={ weather.condition } size={ 40 } /></div>
                </div>

                { weatherAiBrief && (
                  <div className="nco-ai-box" aria-label="AI Weather Brief">
                    <div className="nco-ai-head">
                      <span className="nco-ai-badge">AI Weather Brief</span>
                      <span className="nco-ai-meta">Live insights</span>
                    </div>
                    <div className="nco-ai-tabs" role="group" aria-label="Weather brief focus">
                      { ( [ [ 'overview', 'Overview' ], [ 'outdoor', 'Outdoor' ], [ 'commute', 'Commute' ], [ 'uv', 'UV' ] ] as const ).map( ( [ k, label ] ) => (
                        <NanoClimateCompactPill key={ k } className={ wxAiFocus === k ? 'is-dark-active' : '' } aria-pressed={ wxAiFocus === k } onClick={ () => setWxAiFocus( k ) }>{ label }</NanoClimateCompactPill>
                      ) ) }
                    </div>
                    <div className="nco-ai-headline">{ weatherAiBrief.headline }</div>
                    <p className="nco-ai-summary">{ weatherAiBrief.summary }</p>
                    <div className="nco-ai-chips tnum">
                      { weatherAiBrief.chips.map( chip => (
                        <span key={ chip.label } className="nco-ai-chip">{ chip.label }: <strong>{ chip.value }</strong></span>
                      ) ) }
                    </div>
                  </div>
                ) }

                { forecastDays.length > 0 && (
                  <div className="nco-days-grid">
                    { forecastDays.slice( 0, 3 ).map( ( day, idx ) => (
                      <div key={ day.time } className="nco-day-tile">
                        <span className="nco-day-name">{ idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : day.label }</span>
                        <div className="nco-day-icon"><WeatherGlyph label={ day.condition } size={ 20 } /></div>
                        <div className="nco-day-temps tnum" data-wc-no-translate="true">{ fmtTemp( day.max, units ) }<span>{ fmtTemp( day.min, units ) }</span></div>
                        <span className="nco-day-rain tnum" data-wc-no-translate="true">{ day.dayDetails?.rainProb ?? day.rainProb ?? 0 }%{ typeof day.dayDetails?.rainMm === 'number' ? ` · ${day.dayDetails.rainMm.toFixed( 1 )}mm` : '' }</span>
                      </div>
                    ) ) }
                  </div>
                ) }

                { weatherMinutes.length > 0 && (
                  <div className="nco-nowcast">
                    <div className="nco-nowcast-head">
                      <strong>6-hour rain nowcast</strong>
                      <span className="tnum">{ peakRainPct > 0 ? `Peak ${peakRainPct}% rain` : 'No rain expected for 6 hours' }</span>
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
                    <div className="nco-nowcast-axis tnum" data-wc-no-translate="true">
                      <span>{ fmtClock( weatherMinutes[ 0 ]?.startTime, displayTimeZoneId ) }</span>
                      <span>+3h</span>
                      <span>+6h</span>
                    </div>
                  </div>
                ) }

                <div className="nco-metrics-grid">
                  { typeof weather.humidity === 'number' && (
                    <div className="nco-metric"><span>Humidity</span><strong className="tnum" data-wc-no-translate="true">{ weather.humidity }%</strong>{ typeof weather.dewPoint === 'number' && <small className="tnum">Dew <b data-wc-no-translate="true">{ fmtTemp( weather.dewPoint, units, 1 ) }</b></small> }</div>
                  ) }
                  { ( typeof weather.heatIndex === 'number' || typeof weather.windChill === 'number' ) && (
                    <div className="nco-metric"><span>Heat / Chill</span><strong className="tnum" data-wc-no-translate="true">{ fmtTemp( weather.heatIndex, units ) } / { fmtTemp( weather.windChill, units ) }</strong>{ typeof weatherHourly[ 0 ]?.wetBulb === 'number' && <small className="tnum">Wet-bulb <b data-wc-no-translate="true">{ fmtTemp( weatherHourly[ 0 ].wetBulb, units, 1 ) }</b></small> }</div>
                  ) }
                  { typeof weather.windSpeed === 'number' && (
                    <div className="nco-metric"><span>Wind</span><strong className="tnum" data-wc-no-translate="true">{ fmtSpeed( weather.windSpeed, units ) } { weather.windDir || '' }</strong><small className="tnum" data-wc-no-translate="true">{ typeof weather.windDeg === 'number' ? `${weather.windDeg}°` : '' }{ typeof weather.windGust === 'number' ? ` · Gust ${fmtSpeed( weather.windGust, units )}` : '' }</small></div>
                  ) }
                  { typeof weather.pressureHpa === 'number' && (
                    <div className="nco-metric"><span>Pressure</span><strong className="tnum" data-wc-no-translate="true">{ Math.round( weather.pressureHpa ) } hPa</strong><small>{ pressureTrend ? `${pressureTrend} · Sea level` : 'Sea level' }</small></div>
                  ) }
                  { ( typeof weather.uv === 'number' || typeof weather.cloudCover === 'number' ) && (
                    <div className="nco-metric"><span>UV / Cloud</span><strong className="tnum" data-wc-no-translate="true">UV { weather.uv ?? '—' } · { weather.cloudCover ?? '—' }%</strong>{ typeof weather.visibilityKm === 'number' && <small className="tnum">Visibility <b data-wc-no-translate="true">{ weather.visibilityKm } km</b></small> }</div>
                  ) }
                  { ( typeof weather.rainProb === 'number' || typeof weather.stormProb === 'number' ) && (
                    <div className="nco-metric"><span>Rain / Storm</span><strong className="tnum" data-wc-no-translate="true">{ weather.rainProb ?? 0 }% / { weather.stormProb ?? 0 }%</strong><small className="tnum" data-wc-no-translate="true">{ precipTypeLabel ? `${precipTypeLabel} · ` : '' }{ ( weather.rainMm ?? 0 ).toFixed( 1 ) } mm{ typeof weather.recentQpf === 'number' ? ` · 24h ${weather.recentQpf.toFixed( 1 )} mm` : '' }</small></div>
                  ) }
                  { ( ( typeof weather.snowMm === 'number' && weather.snowMm > 0 ) || ( typeof weather.recentSnowMm === 'number' && weather.recentSnowMm > 0 ) ) && (
                    <div className="nco-metric"><span>Snowfall</span><strong className="tnum" data-wc-no-translate="true">{ ( weather.snowMm ?? 0 ).toFixed( 1 ) } mm</strong><small className="tnum">{ typeof weather.recentSnowMm === 'number' && weather.recentSnowMm > 0 ? `24h ${weather.recentSnowMm.toFixed( 1 )} mm` : 'Past hour' }</small></div>
                  ) }
                  { bestOutdoorHour && (
                    <div className="nco-metric"><span>Best window</span><strong className="tnum" data-wc-no-translate="true">{ fmtClock( bestOutdoorHour.time, displayTimeZoneId, true ) }</strong><small className="tnum">{ fmtTemp( bestOutdoorHour.temp, units ) } · { bestOutdoorHour.rainProb ?? 0 }% rain</small></div>
                  ) }
                </div>

                { ( today?.sunrise || today?.moonPhase || typeof weather.dayMin === 'number' ) && (
                  <div className="nco-metrics-grid cols-2">
                    { ( today?.sunrise || today?.sunset ) && (
                      <div className="nco-metric">
                        <span>Daylight{ daylightLength ? ` (${daylightLength})` : '' }</span>
                        <strong className="tnum" data-wc-no-translate="true">{ fmtClock( today.sunrise, displayTimeZoneId ) } → { fmtClock( today.sunset, displayTimeZoneId ) }</strong>
                        <small className="tnum" data-wc-no-translate="true">
                          { typeof weather.temperatureChange === 'number' ? `24h Δ ${weather.temperatureChange >= 0 ? '+' : ''}${weather.temperatureChange.toFixed( 1 )}°C` : '' }
                          { typeof weather.dayMin === 'number' && typeof weather.dayMax === 'number' ? ` · ${fmtTemp( weather.dayMin, units )}–${fmtTemp( weather.dayMax, units )}` : '' }
                        </small>
                      </div>
                    ) }
                    { today?.moonPhase && (
                      <div className="nco-metric">
                        <span>Moon</span>
                        <strong>{ moonLabel( today.moonPhase ) }</strong>
                        <small className="tnum">Rise <b data-wc-no-translate="true">{ fmtClock( today.moonrise, displayTimeZoneId ) }</b> · Set <b data-wc-no-translate="true">{ fmtClock( today.moonset, displayTimeZoneId ) }</b></small>
                      </div>
                    ) }
                  </div>
                ) }
              </>
            ) : rateLimited ? (
              <div className="nco-empty" role="status">
                <p>Request limit reached for this session. Please wait a moment and try again.</p>
                { onRetryReadings && <NanoClimateCompactPill onClick={ onRetryReadings }>Retry readings</NanoClimateCompactPill> }
              </div>
            ) : <p className="nco-empty" role="status">{ dataLoading ? 'Loading live weather…' : 'Weather unavailable for this location.' }</p>
          ) }

          { wxTab === '24h' && (
            weatherHourly.length > 0 ? (
              <>
                <div className="nco-metric-tabs" role="group" aria-label="Hourly weather metric">
                  { ( [ [ 'temp', 'Temp' ], [ 'rain', 'Rain %' ], [ 'wind', 'Wind' ], [ 'humidity', 'Humidity' ], [ 'uv', 'UV' ] ] as const ).map( ( [ k, label ] ) => (
                    <NanoClimateCompactPill key={ k } className={ wxMetric === k ? 'is-dark-active' : '' } aria-pressed={ wxMetric === k } onClick={ () => setWxMetric( k ) }>{ label }</NanoClimateCompactPill>
                  ) ) }
                </div>
                <div className="nco-spark-box">
                  <div className="nco-row-head">
                    <span>{ wxMetricSeries.label }</span>
                    <strong className="tnum" data-wc-no-translate="true">
                      { wxMetric === 'temp'
                        ? ( hourlyTemps.length ? `${fmtTemp( Math.min( ...hourlyTemps ), units )} – ${fmtTemp( Math.max( ...hourlyTemps ), units )}` : '' )
                        : ( wxMetricSeries.vals.length ? `${Math.min( ...wxMetricSeries.vals )}${wxMetricSeries.unit} – ${Math.max( ...wxMetricSeries.vals )}${wxMetricSeries.unit}` : '' ) }
                    </strong>
                  </div>
                  <Sparkline values={ wxMetricSeries.vals } stroke={ wxMetricSeries.stroke } fill={ wxMetricSeries.fill } />
                  <div className="nco-spark-stats tnum">
                    <span>Peak rain <strong data-wc-no-translate="true">{ Math.max( ...weatherHourly.map( h => h.rainProb ?? 0 ) ) }%</strong></span>
                    <span>Max UV <strong data-wc-no-translate="true">{ Math.max( ...weatherHourly.map( h => h.uv ?? 0 ) ) }</strong></span>
                    <span>Peak gust <strong data-wc-no-translate="true">{ fmtSpeed( Math.max( ...weatherHourly.map( h => h.windGust ?? 0 ) ), units ) }</strong></span>
                  </div>
                </div>
                <div className="nco-hour-strip" data-wc-no-translate="true">
                  { weatherHourly.slice( 0, 24 ).map( ( h, idx ) => (
                    <NanoClimateCompactPill
                      key={ h.time }
                      className={ `nco-hour-chip-btn tnum${selWxHour === idx ? ' is-selected-chip' : ''}` }
                      aria-pressed={ selWxHour === idx }
                      onClick={ () => setSelWxHour( idx ) }
                    >
                      <span>{ fmtClock( h.time, displayTimeZoneId, true ) }</span>
                      <WeatherGlyph label={ h.condition } size={ 20 } />
                      <strong>{ fmtTemp( h.temp, units ) }</strong>
                      <small>{ h.rainProb ?? 0 }%</small>
                    </NanoClimateCompactPill>
                  ) ) }
                </div>
                { ( () => {
                  const sh = weatherHourly[ selWxHour ] || weatherHourly[ 0 ];
                  if ( !sh ) return null;
                  return (
                    <div className="nco-hour-detail tnum" aria-label="Selected hour weather details">
                      <div className="nco-row-head">
                        <strong>{ fmtClock( sh.time, displayTimeZoneId ) } · { sh.isDaytime === false ? 'Night' : 'Day' }{ sh.condition ? ` · ${sh.condition}` : '' }</strong>
                        <span>{ sh.precipitationType && !/^none$/i.test( sh.precipitationType ) ? moonLabel( sh.precipitationType ) : 'Dry / Clear' }</span>
                      </div>
                      <div className="nco-metrics-grid">
                        <div className="nco-metric"><span>Rain / Storm</span><strong>{ ( sh.rainMm ?? 0 ).toFixed( 1 ) } mm · { sh.stormProb ?? 0 }%</strong><small>Prob { sh.rainProb ?? 0 }%</small></div>
                        <div className="nco-metric"><span>Dew / Wet-bulb</span><strong>{ fmtTemp( sh.dewPoint, units, 1 ) } / { fmtTemp( sh.wetBulb, units, 1 ) }</strong><small>Humidity { sh.humidity ?? '—' }%</small></div>
                        <div className="nco-metric"><span>Heat / Chill</span><strong>{ fmtTemp( sh.heatIndex, units ) } / { fmtTemp( sh.windChill, units ) }</strong><small>Feels { fmtTemp( sh.feelsLike, units ) }</small></div>
                        <div className="nco-metric"><span>Pressure</span><strong>{ typeof sh.pressureHpa === 'number' ? `${Math.round( sh.pressureHpa )} hPa` : '—' }</strong><small>Cloud { sh.cloudCover ?? '—' }%</small></div>
                        <div className="nco-metric"><span>Visibility</span><strong>{ typeof sh.visibilityKm === 'number' ? `${sh.visibilityKm} km` : '—' }</strong><small>UV { sh.uv ?? '—' }</small></div>
                        <div className="nco-metric"><span>Wind / Gust</span><strong>{ fmtSpeed( sh.windSpeed, units ) } { sh.windDir || '' }</strong><small>Gust { fmtSpeed( sh.windGust, units ) }</small></div>
                        { ( ( typeof sh.snowMm === 'number' && sh.snowMm > 0 ) || ( typeof sh.iceThicknessMm === 'number' && sh.iceThicknessMm > 0 ) ) && (
                          <div className="nco-metric"><span>Snow / Ice</span><strong>{ ( sh.snowMm ?? 0 ).toFixed( 1 ) } mm · { ( sh.iceThicknessMm ?? 0 ).toFixed( 1 ) } mm</strong><small>Hourly accumulation</small></div>
                        ) }
                      </div>
                    </div>
                  );
                } )() }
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
                        <span className="nco-d-label">{ idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : day.label } <small data-wc-no-translate="true">{ day.dateLabel }</small></span>
                        <WeatherGlyph label={ day.condition } size={ 18 } />
                        <span className="nco-d-rain tnum" data-wc-no-translate="true">{ day.dayDetails?.rainProb ?? day.rainProb ?? 0 }%</span>
                        <span className="nco-range"><i style={ { left: `${left}%`, width: `${width}%` } } /></span>
                        <strong className="tnum" data-wc-no-translate="true">{ fmtTemp( day.min, units ) } / { fmtTemp( day.max, units ) }</strong>
                      </NanoClimateCompactPill>
                      { isOpen && (
                        <div className="nco-day-expand">
                          <div className="nco-d-meta tnum">
                            { typeof day.feelsLikeMin === 'number' && typeof day.feelsLikeMax === 'number' ? `Feels like ${fmtTemp( day.feelsLikeMin, units )}–${fmtTemp( day.feelsLikeMax, units )} · ` : '' }
                            { typeof day.heatIndex === 'number' ? `Heat ${fmtTemp( day.heatIndex, units )} · ` : '' }
                            { typeof day.windChill === 'number' ? `Chill ${fmtTemp( day.windChill, units )} · ` : '' }
                            { typeof day.pressureHpa === 'number' ? `${Math.round( day.pressureHpa )} hPa · ` : '' }
                            { typeof day.visibilityKm === 'number' ? `Vis ${day.visibilityKm} km · ` : '' }
                            { typeof day.windGust === 'number' ? `Gust ${fmtSpeed( day.windGust, units )} · ` : '' }
                            { day.precipitationType && !/^none$/i.test( day.precipitationType ) ? `${moonLabel( day.precipitationType )} · ` : '' }
                            { typeof day.iceThicknessMm === 'number' && day.iceThicknessMm > 0 ? `Ice ${day.iceThicknessMm.toFixed( 1 )} mm · ` : '' }
                            { day.sunrise ? `${fmtClock( day.sunrise, displayTimeZoneId )}–${fmtClock( day.sunset, displayTimeZoneId )}` : '' }
                            { day.moonPhase ? ` · ${moonLabel( day.moonPhase )}` : '' }
                          </div>
                          <div className="nco-dn-grid">
                            <div className="nco-dn-col">
                              <strong>Day · { day.dayDetails?.condition || day.condition || '—' }</strong>
                              <span className="tnum">Rain { day.dayDetails?.rainProb ?? 0 }% ({ ( day.dayDetails?.rainMm ?? 0 ).toFixed( 1 ) } mm) · Storm { day.dayDetails?.stormProb ?? 0 }%</span>
                              <span className="tnum">Wind { fmtSpeed( day.dayDetails?.windSpeed, units ) } { day.dayDetails?.windDir || '' } · Humidity { day.dayDetails?.humidity ?? '—' }% · UV { day.dayDetails?.uv ?? '—' }</span>
                            </div>
                            <div className="nco-dn-col">
                              <strong>Night · { day.nightDetails?.condition || day.nightCondition || '—' }</strong>
                              <span className="tnum">Rain { day.nightDetails?.rainProb ?? 0 }% ({ ( day.nightDetails?.rainMm ?? 0 ).toFixed( 1 ) } mm) · Storm { day.nightDetails?.stormProb ?? 0 }%</span>
                              <span className="tnum">Wind { fmtSpeed( day.nightDetails?.windSpeed, units ) } { day.nightDetails?.windDir || '' } · Humidity { day.nightDetails?.humidity ?? '—' }% · Cloud { day.nightDetails?.cloudCover ?? '—' }%</span>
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
                  <div className="nco-row-head"><span>Past 24h temperature</span><strong className="tnum" data-wc-no-translate="true">{ histTemps.length ? `${fmtTemp( Math.min( ...histTemps ), units )} – ${fmtTemp( Math.max( ...histTemps ), units )}` : '' }</strong></div>
                  <Sparkline values={ histTemps } stroke="#52635a" fill="rgba(82,99,90,0.18)" />
                  <div className="nco-spark-stats tnum">
                    <span>Rain total <strong data-wc-no-translate="true">{ histRainTotal.toFixed( 1 ) } mm</strong></span>
                    <span>Max humidity <strong data-wc-no-translate="true">{ Math.max( ...weatherHistory.map( h => h.humidity ?? 0 ) ) }%</strong></span>
                    <span>Hours <strong data-wc-no-translate="true">{ weatherHistory.length }h</strong></span>
                  </div>
                </div>
                <div className="nco-hour-strip" data-wc-no-translate="true">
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

        {/* AIR QUALITY CARD */}
        <article className="nco-card nco-card-air" aria-label="Air quality">
          <div className="nco-card-head">
            <div>
              <h2>Air quality</h2>
              <p className="nco-loc" data-wc-no-translate="true">{ place.name }{ place.addr && place.addr !== place.name ? ` · ${place.addr.split( ',' )[ 0 ]}` : '' }{ elevationM !== null ? ` · ${elevationM} m elev` : '' }</p>
            </div>
            { canToggleAqiScale && (
              <div className="nco-aqi-seg" role="group" aria-label="Air quality index scale" data-wc-no-translate="true">
                <NanoClimateCompactPill className={ aqiScalePref === 'local' ? 'is-active' : '' } aria-pressed={ aqiScalePref === 'local' } onClick={ () => onAqiScaleChange( 'local' ) }>{ air?.localIndex?.code === 'ind_cpcb' ? 'CPCB' : 'Local' }</NanoClimateCompactPill>
                <NanoClimateCompactPill className={ aqiScalePref === 'uaqi' ? 'is-active' : '' } aria-pressed={ aqiScalePref === 'uaqi' } onClick={ () => onAqiScaleChange( 'uaqi' ) }>UAQI</NanoClimateCompactPill>
              </div>
            ) }
          </div>

          <div className="nco-sub-seg" role="group" aria-label="Air quality sections">
            { ( [ [ 'now', 'Now' ], [ '96h', '96h forecast' ], [ 'hist', 'Past 24h' ] ] as const ).map( ( [ k, label ] ) => (
              <NanoClimateCompactPill key={ k } className={ airTab === k ? 'is-active' : '' } aria-pressed={ airTab === k } onClick={ () => selectAirTab( k ) }>{ label }</NanoClimateCompactPill>
            ) ) }
          </div>

          { airTab === 'now' && (
            displayAir ? (
              <>
                <div className="nco-aqi-hero">
                  <div className="nco-gauge" data-wc-no-translate="true">
                    <svg viewBox="0 0 74 74" width="74" height="74" aria-hidden="true">
                      <circle cx="37" cy="37" r="30" fill="none" stroke={ tone.track } strokeWidth="7" />
                      <circle cx="37" cy="37" r="30" fill="none" stroke={ tone.color } strokeWidth="7" strokeLinecap="round" strokeDasharray={ `${dash} ${circ.toFixed( 1 )}` } transform="rotate(-90 37 37)" />
                    </svg>
                    <span className="tnum">{ displayAir.aqiDisplay || String( displayAir.aqi ) }</span>
                  </div>
                  <div>
                    <div className="nco-aqi-cat">{ displayAir.word }</div>
                    <div className="nco-aqi-badges">
                      <span className="nco-aqi-pill" data-wc-no-translate="true" style={ { background: tone.bg, color: tone.color } }><i style={ { background: tone.color } } />{ displayAir.indexName || ( isCpcb ? 'NAQI (IN)' : 'Universal AQI' ) }</span>
                      { displayAir.dominant && <span className="nco-aqi-pill">Primary: <strong data-wc-no-translate="true">{ displayAir.dominant.toUpperCase().replace( 'PM25', 'PM2.5' ) }</strong></span> }
                      { whoPm25Ratio !== null && (
                        <span className="nco-who-badge tnum" data-wc-no-translate="true">{ whoPm25Ratio.toFixed( 1 ) }× WHO</span>
                      ) }
                    </div>
                    { ( air?.localIndex || air?.universalIndex || ( air?.indexes && air.indexes.length > 0 ) ) && (
                      <div className="nco-dual-aqi tnum" data-wc-no-translate="true">
                        { air?.localIndex && <span><strong>CPCB</strong> { air.localIndex.aqiDisplay || air.localIndex.aqi }</span> }
                        { air?.universalIndex && <span><strong>UAQI</strong> { air.universalIndex.aqiDisplay || air.universalIndex.aqi }</span> }
                        { ( air?.indexes || [] )
                          .filter( ix => ix.code !== air.localIndex?.code && ix.code !== air.universalIndex?.code )
                          .map( ix => (
                            <span key={ ix.code }><strong>{ ix.displayName || ix.code.toUpperCase() }</strong> { ix.aqiDisplay || ix.aqi }</span>
                          ) ) }
                        { bestCleanHour && <span><strong>Cleanest</strong> { fmtClock( bestCleanHour.time, displayTimeZoneId, true ) } ({ bestCleanHour.value })</span> }
                      </div>
                    ) }
                  </div>
                </div>

                { air?.advisory && (
                  <div className="nco-advisory-box" role="note">{ air.advisory }</div>
                ) }

                { airAiBrief && (
                  <div className="nco-ai-box" aria-label="AI Air Brief">
                    <div className="nco-ai-head">
                      <span className="nco-ai-badge">AI Air Brief</span>
                      <span className="nco-ai-meta">Live insights</span>
                    </div>
                    <div className="nco-ai-tabs" role="group" aria-label="Air brief focus">
                      { ( [ [ 'overview', 'Overview' ], [ 'workout', 'Workout' ], [ 'indoors', 'Indoors' ], [ 'sensitive', 'Sensitive' ] ] as const ).map( ( [ k, label ] ) => (
                        <NanoClimateCompactPill key={ k } className={ airAiFocus === k ? 'is-dark-active' : '' } aria-pressed={ airAiFocus === k } onClick={ () => setAirAiFocus( k ) }>{ label }</NanoClimateCompactPill>
                      ) ) }
                    </div>
                    <div className="nco-ai-headline">{ airAiBrief.headline }</div>
                    <p className="nco-ai-summary">{ airAiBrief.summary }</p>
                    <div className="nco-ai-chips tnum">
                      { airAiBrief.chips.map( chip => (
                        <span key={ chip.label } className="nco-ai-chip">{ chip.label }: <strong>{ chip.value }</strong></span>
                      ) ) }
                    </div>
                  </div>
                ) }

                { displayAir.pollutants.length > 0 && (
                  <div className="nco-poll-list">
                    <div className="nco-row-head"><span>Pollutants ({ displayAir.pollutants.length } live)</span><small>Tap for sources &amp; effects</small></div>
                    { displayAir.pollutants.map( p => {
                      const bar = pollBar( p.code, p.value );
                      const isOpen = openPoll === p.code;
                      return (
                        <div key={ p.code } className={ `nco-poll-card${isOpen ? ' is-open' : ''}` }>
                          <NanoClimateCompactPill className="nco-poll-btn" aria-expanded={ isOpen } onClick={ () => setOpenPoll( isOpen ? null : p.code ) }>
                            <span className="nco-p-name" data-wc-no-translate="true">{ p.label }</span>
                            <span className="nco-p-track"><i style={ { width: `${bar.width}%`, background: bar.color } } /></span>
                            <span className="nco-p-val tnum" data-wc-no-translate="true">{ p.value.toFixed( 1 ) } <small>{ p.unit }</small></span>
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
                    <div className="nco-row-head"><span>Health guidance</span></div>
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

                <div className="nco-nearby-wrap" aria-label="Nearby clean-air spots and hospitals">
                  <div className="nco-row-head"><span>Nearby (on-demand · 5 km)</span><small>Uses search only when tapped</small></div>
                  <div className="nco-metric-tabs">
                    <NanoClimateCompactPill className={ activeNearby?.category === 'park' ? 'is-dark-active' : '' } onClick={ () => { void loadNearby( 'park' ); } }>
                      { nearbyBusy === 'park' ? 'Finding parks…' : 'Parks nearby' }
                    </NanoClimateCompactPill>
                    <NanoClimateCompactPill className={ activeNearby?.category === 'hospital' ? 'is-dark-active' : '' } onClick={ () => { void loadNearby( 'hospital' ); } }>
                      { nearbyBusy === 'hospital' ? 'Finding care…' : 'Hospitals nearby' }
                    </NanoClimateCompactPill>
                  </div>
                  { nearbyErr && <p className="nco-nearby-note" role="status">{ nearbyErr }</p> }
                  { activeNearby && activeNearby.items.length > 0 && (
                    <ul className="nco-nearby-list" data-wc-no-translate="true">
                      { activeNearby.items.map( ( item, idx ) => (
                        <li key={ `${item.name}-${idx}` }>
                          <div>
                            <strong>{ item.name }</strong>
                            <small>{ moonLabel( item.primaryType ) }</small>
                          </div>
                          { item.mapUrl && (
                            <a href={ item.mapUrl } target="_blank" rel="noopener noreferrer">Open map</a>
                          ) }
                        </li>
                      ) ) }
                    </ul>
                  ) }
                </div>
              </>
            ) : rateLimited ? (
              <div className="nco-empty" role="status">
                <p>Request limit reached for this session. Please wait a moment and try again.</p>
                { onRetryReadings && <NanoClimateCompactPill onClick={ onRetryReadings }>Retry readings</NanoClimateCompactPill> }
              </div>
            ) : <p className="nco-empty" role="status">{ dataLoading ? 'Loading live air quality…' : 'Air quality unavailable for this location.' }</p>
          ) }

          { airTab === '96h' && (
            airFcVals.length > 0 ? (
              <>
                <div className="nco-metric-tabs" role="group" aria-label="Air forecast metric">
                  { ( [ [ 'aqi', 'AQI' ], [ 'pm25', 'PM2.5' ], [ 'pm10', 'PM10' ], [ 'no2', 'NO₂' ], [ 'o3', 'O₃' ], [ 'co', 'CO' ], [ 'so2', 'SO₂' ] ] as const ).map( ( [ k, label ] ) => (
                    <NanoClimateCompactPill key={ k } className={ airMetric === k ? 'is-dark-active' : '' } aria-pressed={ airMetric === k } onClick={ () => setAirMetric( k ) }>{ label }</NanoClimateCompactPill>
                  ) ) }
                </div>
                { airFcMetricVals.length > 1 ? (
                  <div className="nco-spark-box">
                    <div className="nco-row-head"><span>Next { airForecast.length }h { airMetricMeta[ airMetric ].label } forecast</span><strong className="tnum" data-wc-no-translate="true">{ Math.min( ...airFcMetricVals ).toFixed( airMetric === 'aqi' ? 0 : 1 ) } – { Math.max( ...airFcMetricVals ).toFixed( airMetric === 'aqi' ? 0 : 1 ) }{ airMetricMeta[ airMetric ].unit }</strong></div>
                    <Sparkline values={ airFcMetricVals } stroke={ airMetricMeta[ airMetric ].stroke } fill={ airMetricMeta[ airMetric ].fill } height={ 64 } />
                  </div>
                ) : (
                  <p className="nco-empty" role="status">No hourly { airMetricMeta[ airMetric ].label } series returned for this location. Select AQI or PM2.5.</p>
                ) }
                <div className="nco-hour-strip" data-wc-no-translate="true">
                  { airForecast.filter( ( _, i ) => i % 6 === 0 ).map( ( pt, idx ) => {
                    const mv = pickAirMetric( pt, airMetric );
                    return (
                      <NanoClimateCompactPill
                        key={ pt.time }
                        className={ `nco-hour-chip-btn tnum${selAirFcHour === idx ? ' is-selected-chip' : ''}` }
                        aria-pressed={ selAirFcHour === idx }
                        onClick={ () => setSelAirFcHour( idx ) }
                      >
                        <span>{ fmtClock( pt.time, displayTimeZoneId, true ) }</span>
                        <strong>{ mv !== null ? mv.toFixed( airMetric === 'aqi' ? 0 : 1 ) : '—' }</strong>
                        <small>{ airMetric === 'aqi' ? ( typeof pt.pm25 === 'number' ? `PM2.5 ${pt.pm25.toFixed( 0 )}` : 'AQI' ) : airMetricMeta[ airMetric ].label }</small>
                      </NanoClimateCompactPill>
                    );
                  } ) }
                </div>
                { ( () => {
                  const sampled = airForecast.filter( ( _, i ) => i % 6 === 0 );
                  const sp = sampled[ selAirFcHour ] || sampled[ 0 ];
                  const recText = sp?.healthRecommendations?.[ activePersona.key ] || sp?.healthRecommendations?.generalPopulation;
                  if ( !sp || !recText ) return null;
                  return (
                    <div className="nco-guidance-box">
                      <strong style={ { display: 'block', marginBottom: 3 } }>{ fmtClock( sp.time, displayTimeZoneId ) } forecast guidance ({ activePersona.label })</strong>
                      { recText }
                    </div>
                  );
                } )() }
              </>
            ) : <p className="nco-empty" role="status">Loading 96-hour air forecast…</p>
          ) }

          { airTab === 'hist' && (
            airHistVals.length > 0 ? (
              <>
                <div className="nco-metric-tabs" role="group" aria-label="Air history metric">
                  { ( [ [ 'aqi', 'AQI' ], [ 'pm25', 'PM2.5' ], [ 'pm10', 'PM10' ], [ 'no2', 'NO₂' ], [ 'o3', 'O₃' ], [ 'co', 'CO' ], [ 'so2', 'SO₂' ] ] as const ).map( ( [ k, label ] ) => (
                    <NanoClimateCompactPill key={ k } className={ airMetric === k ? 'is-dark-active' : '' } aria-pressed={ airMetric === k } onClick={ () => setAirMetric( k ) }>{ label }</NanoClimateCompactPill>
                  ) ) }
                </div>
                { airHistMetricVals.length > 1 ? (
                  <div className="nco-spark-box">
                    <div className="nco-row-head"><span>Past 24h { airMetricMeta[ airMetric ].label }</span><strong className="tnum" data-wc-no-translate="true">{ Math.min( ...airHistMetricVals ).toFixed( airMetric === 'aqi' ? 0 : 1 ) } – { Math.max( ...airHistMetricVals ).toFixed( airMetric === 'aqi' ? 0 : 1 ) }{ airMetricMeta[ airMetric ].unit }</strong></div>
                    <Sparkline values={ airHistMetricVals } stroke={ airMetricMeta[ airMetric ].stroke } fill={ airMetricMeta[ airMetric ].fill } height={ 64 } />
                  </div>
                ) : (
                  <p className="nco-empty" role="status">No past 24h { airMetricMeta[ airMetric ].label } series returned for this location. Select AQI or PM2.5.</p>
                ) }
                <div className="nco-hour-strip" data-wc-no-translate="true">
                  { airHistory.filter( ( _, i ) => i % 2 === 0 ).map( pt => {
                    const mv = pickAirMetric( pt, airMetric );
                    return (
                      <div key={ pt.time } className="nco-hour-chip tnum">
                        <span>{ fmtClock( pt.time, displayTimeZoneId, true ) }</span>
                        <strong>{ mv !== null ? mv.toFixed( airMetric === 'aqi' ? 0 : 1 ) : '—' }</strong>
                        <small>{ airMetric === 'aqi' ? ( typeof pt.pm25 === 'number' ? `PM2.5 ${pt.pm25.toFixed( 0 )}` : 'AQI' ) : airMetricMeta[ airMetric ].label }</small>
                      </div>
                    );
                  } ) }
                </div>
              </>
            ) : <p className="nco-empty" role="status">Loading past 24h air history…</p>
          ) }
        </article>

        {/* ASK AI CHATBOT CARD */}
        <article className="nco-card nco-card-chat" aria-label="Ask Nano AI">
          <div className="nco-card-head">
            <div>
              <h2>Ask Nano AI</h2>
              <p className="nco-loc" data-wc-no-translate="true">{ place.name } · Live climate assistant</p>
            </div>
            <span className="nco-ai-badge">AI Chat</span>
          </div>
          <NanoClimateAiChat
            key={ `${place.lat.toFixed( 3 )},${place.lng.toFixed( 3 )}` }
            place={ place }
            displayTimeZoneId={ displayTimeZoneId }
            air={ displayAir || air }
            weather={ weather }
            weatherMinutes={ weatherMinutes }
            weatherHourly={ weatherHourly }
            forecastDays={ forecastDays }
            airForecast={ airForecast }
            units={ units }
          />
        </article>

        <div className="nco-card-choice-wrap">
          { cardSwitch }
        </div>
        </div>
      </div>

      { mapLayer === 'weather' && precipitationAvailable === false && mapVisible && !mapFailed && placeEmbedMode === 'off' && (
        <div className="nco-map-notice" role="status">Radar tiles cover US &amp; EU · Live rain nowcast shown in card</div>
      ) }

      {/* Bottom Floating Pill Dock: Map Layers + Base Style / Street View */}
      <div className="nco-bottom-dock" role="toolbar" aria-label="Map layers and views">
        <div className="nco-dock-pill" role="group" aria-label="Map layer">
          <NanoClimateCompactPill className={ mapLayer === 'weather' ? 'is-active' : '' } aria-pressed={ mapLayer === 'weather' } onClick={ () => { onPlaceEmbedModeChange?.( 'off' ); onMapLayerChange( 'weather' ); } }>Weather</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ mapLayer === 'air' ? 'is-active' : '' } aria-pressed={ mapLayer === 'air' } onClick={ () => { onPlaceEmbedModeChange?.( 'off' ); onMapLayerChange( 'air' ); } }>Air quality</NanoClimateCompactPill>
          <NanoClimateCompactPill className={ `nco-desktop-only${mapLayer === 'clean' ? ' is-active' : ''}` } aria-pressed={ mapLayer === 'clean' } onClick={ () => { onPlaceEmbedModeChange?.( 'off' ); onMapLayerChange( 'clean' ); } }>Clean</NanoClimateCompactPill>
        </div>
        { ( onMapBaseStyleChange || onPlaceEmbedModeChange ) && (
          <div className="nco-dock-pill nco-dock-views" role="group" aria-label="Map view style">
            { onMapBaseStyleChange && (
              <>
                <NanoClimateCompactPill className={ `nco-desktop-only${placeEmbedMode === 'off' && mapBaseStyle === 'roadmap' ? ' is-dark-active' : ''}` } aria-pressed={ placeEmbedMode === 'off' && mapBaseStyle === 'roadmap' } onClick={ () => { onPlaceEmbedModeChange?.( 'off' ); onMapBaseStyleChange( 'roadmap' ); } }>Map</NanoClimateCompactPill>
                <NanoClimateCompactPill className={ `nco-desktop-only${placeEmbedMode === 'off' && mapBaseStyle === 'terrain' ? ' is-dark-active' : ''}` } aria-pressed={ placeEmbedMode === 'off' && mapBaseStyle === 'terrain' } onClick={ () => { onPlaceEmbedModeChange?.( 'off' ); onMapBaseStyleChange( 'terrain' ); } }>Terrain</NanoClimateCompactPill>
                <NanoClimateCompactPill className={ `nco-desktop-only${placeEmbedMode === 'off' && mapBaseStyle === 'hybrid' ? ' is-dark-active' : ''}` } aria-pressed={ placeEmbedMode === 'off' && mapBaseStyle === 'hybrid' } onClick={ () => { onPlaceEmbedModeChange?.( 'off' ); onMapBaseStyleChange( 'hybrid' ); } }>Satellite</NanoClimateCompactPill>
              </>
            ) }
            { onPlaceEmbedModeChange && (
              <NanoClimateCompactPill className={ placeEmbedMode !== 'off' ? 'is-dark-active' : '' } aria-pressed={ placeEmbedMode !== 'off' } onClick={ () => onPlaceEmbedModeChange( placeEmbedMode === 'off' ? 'streetview' : 'off' ) }>Street view</NanoClimateCompactPill>
            ) }
          </div>
        ) }
      </div>

      <style jsx global>{`
        .nco-stage{position:relative;width:min(1360px,calc(100% - 32px));margin:14px auto 24px;min-height:580px;height:calc(100svh - var(--public-shell-header-height,72px) - 38px);max-height:920px;border-radius:28px;border:1px solid rgba(26,58,42,.10);box-shadow:0 18px 46px rgba(26,58,42,.08);overflow:hidden;background:#d4e9f0;font-family:var(--font-sans);color:#1a3a2a}
        .nco-map-canvas-layer{position:absolute;inset:0;z-index:1;border-radius:inherit;overflow:hidden}
        .nco-map-canvas-layer .vl-live-side-map-canvas{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-height:100%!important;opacity:0;transition:opacity .3s ease}
        .nco-map-canvas-layer .vl-live-side-map-canvas.is-visible{opacity:1}
        .nco-fallback-map{position:absolute;inset:0;z-index:2;border-radius:inherit;overflow:hidden}
        .nco-fallback-svg{width:100%;height:100%;display:block}
        .nco-pin-label{font-family:var(--font-sans);font-size:12px;font-weight:700;fill:#1a3a2a;paint-order:stroke fill;stroke:#fff;stroke-width:4px;stroke-linejoin:round}
        .nco-map-retry-bar{position:absolute;bottom:84px;right:20px;display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.95);padding:6px 6px 6px 14px;border-radius:999px;box-shadow:0 8px 24px rgba(26,58,42,.12);font-size:12.5px;z-index:10}
        .nco-embed-wrap{position:absolute;inset:0;z-index:3;background:#e6efe8;border-radius:inherit;overflow:hidden}
        .nco-embed-frame{position:absolute;inset:0;width:100%;height:100%;border:0}
        .nco-embed-bar{position:absolute;top:14px;right:18px;z-index:5;display:inline-flex;align-items:center;gap:8px;background:rgba(255,255,255,.96);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid rgba(26,58,42,.09);border-radius:999px;padding:4px 6px 4px 14px;box-shadow:0 8px 24px rgba(26,58,42,.12);font-size:12.5px;font-weight:650;color:#1a3a2a}
        .nco-map-notice{position:absolute;bottom:74px;left:50%;transform:translateX(-50%);z-index:28;background:rgba(255,255,255,.95);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(26,58,42,.10);border-radius:999px;padding:7px 14px;box-shadow:0 8px 22px rgba(26,58,42,.10);font-size:12px;font-weight:600;color:#384e43;white-space:nowrap;max-width:calc(100% - 24px);overflow:hidden;text-overflow:ellipsis}

        /* Enforce the 44x44px accessibility & devicecheck tap-target floor on every interactive pill. */
        .nco-stage .vl-ui-compact-pill{min-height:44px;min-width:44px;padding:0 12px;border-color:transparent;background:transparent;color:#52635a;font-size:12.5px;font-weight:650;border-radius:999px;display:inline-flex;align-items:center;justify-content:center}
        .nco-stage .vl-ui-compact-pill:hover{color:#1a3a2a;background:rgba(26,58,42,.05)}
        .nco-stage .vl-ui-compact-pill.is-active{background:#d1f470;color:#1a3a2a;border-color:transparent}
        .nco-stage .vl-ui-compact-pill.is-dark-active{background:#1a3a2a;color:#fff;border-color:transparent}
        /* Design parity: units are ink-active, card sub-tabs are white-active, AQI scale and dock layers stay lime. */
        .nco-stage .nco-unit-seg .vl-ui-compact-pill.is-active{background:#1a3a2a;color:#fff}
        .nco-stage .nco-sub-seg .vl-ui-compact-pill.is-active{background:#fff;color:#1a3a2a;border-color:transparent;box-shadow:0 1px 4px rgba(26,58,42,.10)}
        .nco-stage .vl-ui-compact-pill:focus-visible,.nco-topbar:focus-within,.nco-chat-form:focus-within{outline:2px solid #1a3a2a;outline-offset:2px}
        @media(prefers-reduced-motion:reduce){.nco-stage *{animation:none!important;transition:none!important}}

        .nco-topbar{position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:35;display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.96);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(26,58,42,.09);border-radius:999px;padding:4px 6px 4px 14px;box-shadow:0 10px 28px rgba(26,58,42,.13);width:min(520px,calc(100% - 24px))}
        .nco-brand{display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:#1a3a2a;white-space:nowrap;padding-right:10px;border-right:1px solid rgba(26,58,42,.10)}
        .nco-brand i{width:9px;height:9px;border-radius:50%;background:#d1f470;box-shadow:0 0 0 2px #1a3a2a;display:inline-block}
        .nco-search-wrap{position:relative;display:flex;align-items:center;flex:1;min-width:0}
        .nco-search-wrap svg{width:15px;height:15px;color:#52635a;flex-shrink:0}
        .nco-search-wrap input{border:0;outline:0;background:transparent;font:inherit;font-size:14px;color:#1a3a2a;width:100%;min-width:0;height:44px;padding:0 8px}
        .nco-search-wrap input::-webkit-search-cancel-button{display:none;-webkit-appearance:none}
        .nco-stage .nco-clear-btn{padding:0;font-size:18px;line-height:1;flex-shrink:0}
        .nco-search-menu{position:absolute;top:calc(100% + 8px);left:-10px;width:min(320px,86vw);list-style:none;margin:0;padding:6px;background:#fff;border:1px solid rgba(26,58,42,.10);border-radius:16px;box-shadow:0 16px 36px rgba(26,58,42,.16);z-index:55;max-height:280px;overflow-y:auto}
        .nco-search-menu li{display:flex;flex-direction:column;justify-content:center;gap:2px;min-height:44px;padding:8px 12px;border-radius:10px;cursor:pointer;font-size:13.5px}
        .nco-search-menu li[aria-selected=true],.nco-search-menu li:hover{background:#f4f7f5}
        .nco-search-menu span{font-size:11.5px;color:#52635a}
        .nco-search-note{position:absolute;top:calc(100% + 8px);left:-10px;background:#fff;padding:10px 14px;border-radius:12px;font-size:12.5px;color:#52635a;box-shadow:0 8px 20px rgba(26,58,42,.12);z-index:55}

        .nco-unit-seg,.nco-aqi-seg{display:inline-flex;background:#f4f7f5;border-radius:999px;padding:2px;gap:2px;border:1px solid rgba(26,58,42,.08);flex-shrink:0}

        .nco-city-strip{position:absolute;top:72px;left:50%;transform:translateX(-50%);z-index:25;display:flex;gap:6px;flex-wrap:nowrap}
        .nco-city-strip .vl-ui-compact-pill{background:rgba(255,255,255,.92);border:1px solid rgba(26,58,42,.09);color:#1a3a2a;box-shadow:0 3px 10px rgba(26,58,42,.06);padding:0 14px}

        /* Leave center map wide open and keep bottom >= 96px so the card + switch clears bottom bars */
        .nco-cards{position:absolute;inset:20px 18px 96px 18px;z-index:20;display:flex;justify-content:space-between;align-items:stretch;gap:18px;pointer-events:none}
        .nco-cards.is-swapped{flex-direction:row-reverse}
        .nco-card-column{display:flex;flex-direction:column;gap:10px;width:392px;max-width:calc(100vw - 24px);max-height:100%;pointer-events:none}
        .nco-card-choice-wrap{pointer-events:auto;flex-shrink:0;background:rgba(255,255,255,.96);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(26,58,42,.09);border-radius:999px;padding:4px;box-shadow:0 10px 28px rgba(26,58,42,.13)}
        .nco-card-switch{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));background:#f4f7f5;border-radius:999px;padding:3px;gap:2px;border:1px solid rgba(26,58,42,.08)}
        .nco-stage .nco-card-switch .vl-ui-compact-pill{font-size:13px;font-weight:700;padding:0 8px;white-space:nowrap}
        .nco-cards.only-weather .nco-card-air,.nco-cards.only-weather .nco-card-chat,.nco-cards.only-air .nco-card-weather,.nco-cards.only-air .nco-card-chat,.nco-cards.only-chat .nco-card-weather,.nco-cards.only-chat .nco-card-air{display:none}
        .nco-cards.only-weather,.nco-cards.only-air,.nco-cards.only-chat{justify-content:flex-start}
        .nco-cards.is-swapped.only-weather,.nco-cards.is-swapped.only-air,.nco-cards.is-swapped.only-chat{justify-content:flex-end}

        .nco-card{pointer-events:auto;width:100%;flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:thin;background:rgba(255,255,255,.96);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);border:1px solid rgba(26,58,42,.09);border-radius:26px;padding:18px;box-shadow:0 18px 46px rgba(26,58,42,.12),0 2px 8px rgba(26,58,42,.05);display:flex;flex-direction:column;gap:12px}
        .nco-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
        .nco-card-head h2{margin:0;font-size:16px;font-weight:700;color:#1a3a2a;letter-spacing:-.02em}
        .nco-loc{margin:2px 0 0;font-size:12px;color:#52635a;font-weight:500}
        .nco-pill-meta{font-size:11px;font-weight:600;color:#52635a;background:#f4f7f5;padding:5px 10px;border-radius:999px;white-space:nowrap}

        .nco-sub-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;background:#f4f7f5;border-radius:14px;padding:3px;gap:2px}
        .nco-sub-seg .vl-ui-compact-pill{border-radius:11px;font-size:12px;padding:0 6px}
        .nco-sub-seg .vl-ui-compact-pill.is-active{background:#fff;color:#1a3a2a;box-shadow:0 1px 4px rgba(26,58,42,.10)}

        .nco-wx-hero{display:flex;align-items:center;justify-content:space-between;gap:10px}
        .nco-wx-temp{font-size:44px;font-weight:700;letter-spacing:-.04em;line-height:1;color:#1a3a2a}
        .nco-wx-cond{font-size:13.5px;font-weight:650;color:#384e43;margin-top:3px}
        .nco-wx-hl{font-size:12px;color:#52635a}
        .nco-wx-hl b{font-weight:600;color:#1a3a2a}
        .nco-wx-glyph{width:58px;height:58px;border-radius:16px;background:#f4f7f5;display:grid;place-items:center;flex-shrink:0}

        .nco-days-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
        .nco-day-tile{background:#f4f7f5;border-radius:15px;padding:10px 6px;display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}
        .nco-day-name{font-size:11px;font-weight:600;color:#52635a}
        .nco-day-icon{width:30px;height:30px;border-radius:50%;background:#fff;display:grid;place-items:center}
        .nco-day-temps{font-size:13px;font-weight:700;color:#1a3a2a}
        .nco-day-temps span{font-size:11px;font-weight:500;color:#52635a;margin-left:3px}
        .nco-day-rain{font-size:10.5px;color:#52635a}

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
        .nco-metric small b{font-weight:600;color:#384e43}

        .nco-hour-strip{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin}
        .nco-hour-chip{flex:0 0 64px;background:#f4f7f5;border-radius:13px;padding:8px 5px;display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center}
        .nco-hour-chip span{font-size:10px;color:#52635a;font-weight:600}
        .nco-hour-chip strong{font-size:13px;color:#1a3a2a;font-weight:700}
        .nco-hour-chip small{font-size:9.5px;color:#52635a;white-space:nowrap}

        .nco-day-list{display:flex;flex-direction:column;gap:6px}
        .nco-day-card{background:#f4f7f5;border-radius:13px;overflow:hidden}
        .nco-stage .nco-day-btn{width:100%;display:grid!important;grid-template-columns:82px 22px 34px 1fr auto;align-items:center;gap:6px;padding:6px 10px!important;border-radius:0!important;text-align:left;min-height:44px}
        .nco-d-label{font-size:11.5px;font-weight:650;color:#1a3a2a;white-space:nowrap}
        .nco-d-label small{display:block;font-size:9.5px;font-weight:500;color:#52635a}
        .nco-d-rain{font-size:10.5px;color:#52635a}
        .nco-range{height:4px;border-radius:99px;background:#dde5df;position:relative;overflow:hidden;display:block}
        .nco-range i{position:absolute;top:0;bottom:0;border-radius:99px;background:#1a3a2a;display:block}
        .nco-day-expand{padding:0 10px 9px;border-top:1px solid rgba(26,58,42,.08)}
        .nco-d-meta{margin-top:6px;font-size:10.5px;color:#52635a}
        .nco-dn-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px}
        .nco-dn-col{background:#fff;border-radius:10px;padding:7px;display:flex;flex-direction:column;gap:2px;font-size:10.5px;color:#52635a}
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
        .nco-stage .nco-poll-btn{width:100%;display:grid!important;grid-template-columns:50px 1fr 88px;align-items:center;gap:8px;padding:6px 10px!important;border-radius:0!important;min-height:44px}
        .nco-p-name{font-size:12px;font-weight:700;color:#1a3a2a;text-align:left}
        .nco-p-track{height:5px;border-radius:99px;background:#dde5df;overflow:hidden;display:block}
        .nco-p-track i{display:block;height:100%;border-radius:99px}
        .nco-p-val{font-size:11.5px;font-weight:650;color:#1a3a2a;text-align:right;white-space:nowrap}
        .nco-p-val small{font-size:9.5px;font-weight:500;color:#52635a}
        .nco-poll-info{padding:0 10px 8px;border-top:1px solid rgba(26,58,42,.08);font-size:11.5px;line-height:1.45;color:#384e43}
        .nco-poll-info p{margin:5px 0 0}

        .nco-guidance-wrap{display:flex;flex-direction:column;gap:6px}
        .nco-persona-chips{display:flex;flex-wrap:wrap;gap:6px}
        .nco-persona-chips .vl-ui-compact-pill{padding:0 12px;font-size:11.5px;background:#fff;border:1px solid rgba(26,58,42,.10);color:#52635a}
        .nco-persona-chips .vl-ui-compact-pill.is-active{background:#1a3a2a;color:#fff;border-color:#1a3a2a}
        .nco-guidance-box{background:#f4f7f5;border-radius:13px;padding:10px 11px;font-size:12px;line-height:1.48;color:#384e43;border-left:3px solid #1a3a2a}
        .nco-ai-box{background:#f4f7f5;border:1px solid rgba(26,58,42,.08);border-left:3px solid #1a3a2a;border-radius:15px;padding:11px;display:flex;flex-direction:column;gap:8px}
        .nco-ai-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
        .nco-ai-badge{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;background:#d1f470;color:#1a3a2a;font-size:11px;font-weight:700;letter-spacing:.01em}
        .nco-ai-meta{font-size:10.5px;font-weight:600;color:#52635a}
        .nco-ai-tabs{display:flex;flex-wrap:wrap;gap:4px}
        .nco-stage .nco-ai-tabs .vl-ui-compact-pill{padding:0 10px;font-size:11.5px;background:#fff;border:1px solid rgba(26,58,42,.10);color:#52635a}
        .nco-stage .nco-ai-tabs .vl-ui-compact-pill.is-dark-active{background:#1a3a2a;color:#fff;border-color:#1a3a2a}
        .nco-ai-headline{font-size:13px;font-weight:700;color:#1a3a2a;line-height:1.3}
        .nco-ai-summary{margin:0;font-size:12px;line-height:1.46;color:#384e43}
        .nco-ai-chips{display:flex;flex-wrap:wrap;gap:6px}
        .nco-ai-chip{display:inline-flex;align-items:center;gap:4px;padding:4px 9px;border-radius:999px;background:#fff;border:1px solid rgba(26,58,42,.08);font-size:11px;color:#52635a}
        .nco-ai-chip strong{color:#1a3a2a;font-weight:700}
        .nco-empty{margin:0;padding:14px 12px;background:#f4f7f5;border-radius:14px;font-size:12.5px;color:#52635a;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
        .nco-empty p{margin:0}

        .nco-metric-tabs{display:flex;flex-wrap:wrap;gap:4px}
        .nco-stage .nco-metric-tabs .vl-ui-compact-pill{padding:0 11px;font-size:11.5px;background:#f4f7f5;border:1px solid rgba(26,58,42,.08);color:#52635a}
        .nco-stage .nco-metric-tabs .vl-ui-compact-pill.is-dark-active{background:#1a3a2a;color:#fff;border-color:#1a3a2a}
        .nco-who-badge{display:inline-flex;align-items:center;font-size:10.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:#fef3c7;color:#7c4a03;border:1px solid rgba(124,74,3,.16)}
        .nco-dual-aqi{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;font-size:11px;color:#52635a}
        .nco-dual-aqi span{display:inline-flex;align-items:center;gap:4px;background:#f4f7f5;padding:3px 8px;border-radius:8px}
        .nco-dual-aqi strong{color:#1a3a2a;font-weight:700}

        .nco-chat{display:flex;flex-direction:column;gap:10px;flex:1 1 auto;min-height:280px}
        .nco-chat-chips{display:flex;flex-wrap:wrap;gap:6px}
        .nco-stage .nco-chat-chip{padding:0 11px!important;font-size:11.5px!important;background:#f4f7f5!important;border:1px solid rgba(26,58,42,.10)!important;color:#1a3a2a!important;text-align:left}
        .nco-stage .nco-chat-chip:hover{background:#e7f1ea!important}
        .nco-chat-log{flex:1 1 auto;min-height:140px;max-height:360px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:4px 2px;scrollbar-width:thin}
        .nco-chat-msg{max-width:92%;padding:9px 12px;border-radius:14px;font-size:12.5px;line-height:1.45}
        .nco-chat-msg p{margin:0}
        .nco-chat-msg.is-user{align-self:flex-end;background:#1a3a2a;color:#fff;border-bottom-right-radius:4px}
        .nco-chat-msg.is-assistant{align-self:flex-start;background:#f4f7f5;color:#1a3a2a;border:1px solid rgba(26,58,42,.08);border-bottom-left-radius:4px}
        .nco-chat-msg.is-thinking{opacity:.75;font-style:italic}
        .nco-chat-src{display:block;margin-top:4px;font-size:10px;font-weight:600;color:#52635a}
        .nco-chat-form{display:flex;align-items:center;gap:6px;background:#f4f7f5;border:1px solid rgba(26,58,42,.12);border-radius:999px;padding:3px 4px 3px 14px;flex-shrink:0}
        .nco-chat-form input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:13px;color:#1a3a2a;height:40px}
        .nco-stage .nco-chat-send{padding:0 16px!important;flex-shrink:0}
        .nco-stage .nco-hour-chip-btn{flex:0 0 68px!important;height:auto!important;min-height:82px!important;background:#f4f7f5!important;border:1px solid rgba(26,58,42,.08)!important;border-radius:13px!important;padding:8px 5px!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:2px!important;text-align:center!important;color:#1a3a2a!important}
        .nco-stage .nco-hour-chip-btn.is-selected-chip{background:#fff!important;border-color:#1a3a2a!important;box-shadow:0 2px 8px rgba(26,58,42,.12)}
        .nco-hour-chip-btn span{font-size:10px;color:#52635a;font-weight:600}
        .nco-hour-chip-btn strong{font-size:13px;color:#1a3a2a;font-weight:700}
        .nco-hour-chip-btn small{font-size:9.5px;color:#52635a}
        .nco-hour-detail{background:#f4f7f5;border:1px solid rgba(26,58,42,.08);border-radius:14px;padding:10px;display:flex;flex-direction:column;gap:8px}
        .nco-advisory-box{background:#fef3c7;border:1px solid rgba(124,74,3,.22);border-radius:12px;padding:8px 10px;font-size:11.5px;line-height:1.4;color:#7c4a03;font-weight:500}
        .nco-nearby-wrap{display:flex;flex-direction:column;gap:6px}
        .nco-nearby-note{margin:0;font-size:11.5px;color:#52635a}
        .nco-nearby-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px}
        .nco-nearby-list li{display:flex;align-items:center;justify-content:space-between;gap:8px;background:#f4f7f5;border-radius:11px;padding:7px 10px;font-size:12px}
        .nco-nearby-list strong{display:block;color:#1a3a2a;font-size:12px}
        .nco-nearby-list small{color:#52635a;font-size:10.5px}
        .nco-nearby-list a{color:#1a3a2a;font-weight:700;font-size:11px;text-decoration:underline;white-space:nowrap}
        .nco-commute-box{background:#f4f7f5;border:1px solid rgba(26,58,42,.08);border-radius:14px;padding:9px 10px;display:flex;flex-direction:column;gap:6px;flex-shrink:0}
        .nco-commute-head{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#52635a}
        .nco-commute-head span{font-weight:700;color:#1a3a2a}
        .nco-commute-pills{display:flex;flex-wrap:wrap;gap:4px}
        .nco-stage .nco-commute-pills .vl-ui-compact-pill{padding:0 10px!important;font-size:11px!important;background:#fff!important;border:1px solid rgba(26,58,42,.10)!important;color:#1a3a2a!important}
        .nco-stage .nco-commute-pills .vl-ui-compact-pill.is-dark-active{background:#1a3a2a!important;color:#fff!important;border-color:#1a3a2a!important}
        .nco-commute-note{margin:0;font-size:11.5px;color:#1a3a2a;font-weight:600}

        .nco-bottom-dock{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;max-width:calc(100% - 290px)}
        .nco-dock-pill{display:inline-flex;align-items:center;gap:2px;background:rgba(255,255,255,.96);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(26,58,42,.09);border-radius:999px;padding:4px;box-shadow:0 10px 28px rgba(26,58,42,.13)}
        .tnum{font-variant-numeric:tabular-nums}

        @media(max-width:1280px){
          .nco-city-strip{display:none!important}
          .nco-cards{inset:74px 14px 92px 14px}
          .nco-card-column{width:360px}
        }

        @media(max-width:980px){
          .nco-stage{width:calc(100% - 20px);margin:10px auto 16px;border-radius:22px;height:calc(100svh - var(--public-shell-header-height,64px) - 26px);min-height:460px;max-height:none}
          .nco-city-strip,.nco-brand,.nco-desktop-only{display:none!important}
          .nco-topbar{top:10px;width:calc(100% - 20px);padding:3px 6px 3px 12px}
          .nco-cards{inset:68px 10px 136px 10px;justify-content:center!important}
          .nco-card-column{width:100%;max-width:480px;max-height:100%}
          .nco-card{width:100%}
          .nco-cards.only-weather .nco-card-air,.nco-cards.only-weather .nco-card-chat{display:none}
          .nco-cards.only-air .nco-card-weather,.nco-cards.only-air .nco-card-chat{display:none}
          .nco-cards.only-chat .nco-card-weather,.nco-cards.only-chat .nco-card-air{display:none}
          .nco-map-retry-bar{bottom:136px;right:auto;left:50%;transform:translateX(-50%);white-space:nowrap}
          /* Dock sits on its own row above the sitewide .wc-langbar / chat pill so nothing overlaps */
          .nco-bottom-dock{bottom:80px;left:10px;right:10px;transform:none;gap:6px;max-width:none;justify-content:center;flex-wrap:wrap}
          .nco-dock-pill{padding:2px}
          .nco-dock-pill .vl-ui-compact-pill{padding:0 8px!important}
          .nco-map-notice{bottom:132px;font-size:11.5px}
          .nco-embed-bar{top:68px;right:12px}
          .nco-stage .vl-ui-compact-pill{padding:0 10px;font-size:12px}
        }
      `}</style>
    </div>
  );
}
