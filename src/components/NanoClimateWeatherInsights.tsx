import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  NanoClimateCompactPill,
  NanoClimateFreshnessStamp,
  NanoClimateSectionHeading,
  NanoClimateUiStyles,
} from './NanoClimateUiPrimitives';

type Range = '7d' | '30d';

interface WeatherInsightsSummary {
  ok?: boolean;
  range: Range;
  coverageStart?: string | null;
  coverageEnd?: string | null;
  gridDistanceKm?: number | null;
  sampleHours: number;
  meanTemperatureC?: number | null;
  minTemperatureC?: number | null;
  maxTemperatureC?: number | null;
  precipitationMm?: number | null;
  meanHumidityPct?: number | null;
  expectedHours: number;
  temperatureHours?: number | null;
  precipitationHours?: number | null;
  humidityHours?: number | null;
  daily: Array<{
    day: string;
    sampleHours: number;
    temperatureHours: number;
    meanTemperatureC?: number | null;
    minTemperatureC?: number | null;
    maxTemperatureC?: number | null;
    precipitationMm?: number | null;
    meanHumidityPct?: number | null;
  }>;
  cached?: boolean;
  stale?: boolean;
  generatedAt?: string;
}

interface Props {
  lat: number;
  lng: number;
  placeName?: string;
  timeZoneId?: string;
  zoneLabel?: string;
  includeUiStyles?: boolean;
}

const INSIGHTS_URL = ( process.env.NEXT_PUBLIC_VAYULOK_WEATHER_INSIGHTS_URL || '' ).replace( /\/$/, '' );
export const WEATHER_INSIGHTS_ENABLED = process.env.NEXT_PUBLIC_VAYULOK_WEATHER_INSIGHTS_ENABLED === 'true' && Boolean( INSIGHTS_URL );
// Match the server's 0.1-degree cache grid across remounts and reloads.
const LOCAL_HISTORY_STORE = 'vayulok-weather-history-cache-v2';
const HISTORY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const HISTORY_STALE_FALLBACK_MS = 7 * HISTORY_CACHE_TTL_MS;

type SavedHistory = { ts: number; data: WeatherInsightsSummary };

function readHistoryCache( key: string ): SavedHistory | null {
  if ( typeof window === 'undefined' ) return null;
  try {
    const all = JSON.parse( window.localStorage.getItem( LOCAL_HISTORY_STORE ) || '{}' ) as Record<string, SavedHistory>;
    const item = all[ key ];
    if ( !item || !Number.isFinite( item.ts ) || Date.now() - item.ts >= HISTORY_STALE_FALLBACK_MS
      || item.ts > Date.now() || !item.data || !Number.isFinite( item.data.sampleHours ) ) return null;
    return item;
  } catch { return null; }
}

function saveHistoryCache( key: string, item: SavedHistory ) {
  if ( typeof window === 'undefined' ) return;
  try {
    const stored = JSON.parse( window.localStorage.getItem( LOCAL_HISTORY_STORE ) || '{}' ) as Record<string, SavedHistory>;
    stored[ key ] = item;
    const valid = Object.entries( stored ).filter( ( [ , entry ] ) => entry
      && Number.isFinite( entry.ts ) && Date.now() - entry.ts < HISTORY_STALE_FALLBACK_MS
      && entry.ts <= Date.now() && entry.data && Number.isFinite( entry.data.sampleHours ) );
    // Bound storage space; keep the 48 most recent grid/range summaries.
    const recent = valid.sort( ( a, b ) => b[ 1 ].ts - a[ 1 ].ts ).slice( 0, 48 );
    window.localStorage.setItem( LOCAL_HISTORY_STORE, JSON.stringify( Object.fromEntries( recent ) ) );
  } catch { /* Storage is optional (private browsing, quota, unavailable). */ }
}

function analyticsEvent( event: string, range: Range, status?: string ) {
  if ( typeof window === 'undefined' ) return;
  const w = window as typeof window & { dataLayer?: Array<Record<string, unknown>> };
  w.dataLayer = w.dataLayer || [];
  w.dataLayer.push( {
    event,
    vayulok_range: range,
    ...( status ? { vayulok_status: status } : {} ),
  } );
}

function fmt( value: number | null | undefined, suffix = '', digits = 1 ) {
  if ( !Number.isFinite( value ) ) return '—';
  return Number( value ).toFixed( digits ).replace( /\.0$/, '' ) + suffix;
}

function formatWeatherHistoryStamp( value: number, timeZoneId: string, zoneLabel: string ) {
  try {
    const label = new Intl.DateTimeFormat( 'en-IN', {
      timeZone: timeZoneId,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    } ).format( new Date( value ) );
    const zoneSuffix = zoneLabel.trim();
    return `${label}${zoneSuffix ? ` ${zoneSuffix}` : ''}`;
  } catch {
    return `${new Date( value ).toISOString().slice( 11, 16 )} UTC`;
  }
}

const RANGE_LABELS: Record<Range, string> = { '7d': '7 days', '30d': '30 days' };

const NanoClimateWeatherInsights: React.FC<Props> = ( {
  lat,
  lng,
  placeName,
  timeZoneId = 'Asia/Kolkata',
  zoneLabel = 'IST',
  includeUiStyles = true,
} ) => {
  const [ range, setRange ] = useState<Range | null>( null );
  const [ retry, setRetry ] = useState( 0 );
  const [ data, setData ] = useState<WeatherInsightsSummary | null>( null );
  const [ fetchedAt, setFetchedAt ] = useState<number | null>( null );
  const [ status, setStatus ] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'error'>( 'idle' );
  const [ errorCode, setErrorCode ] = useState( '' );
  const cacheRef = useRef<Record<string, { ts: number; data: WeatherInsightsSummary }>>( {} );


  useEffect( () => {
    if ( !range ) return;
    if ( !INSIGHTS_URL || !Number.isFinite( lat ) || !Number.isFinite( lng ) ) {
      setStatus( 'unavailable' );
      return;
    }

    const gridLat = Math.round( lat * 10 ) / 10;
    const gridLng = Math.round( lng * 10 ) / 10;
    const key = `${gridLat.toFixed( 1 )},${gridLng.toFixed( 1 )}:${range}`;
    const saved = cacheRef.current[ key ] || readHistoryCache( key );
    if ( saved && Date.now() - saved.ts < HISTORY_CACHE_TTL_MS ) {
      cacheRef.current[ key ] = saved;
      setData( saved.data );
      const generatedAt = Date.parse( saved.data.generatedAt || '' );
      setFetchedAt( Number.isFinite( generatedAt ) ? generatedAt : saved.ts );
      setStatus( 'ready' );
      return;
    }

    const ac = new AbortController();
    setStatus( 'loading' );
    setData( null );
    setErrorCode( '' );

    const showStaleOrError = ( code: string, unavailable: boolean ) => {
      if ( saved && Date.now() - saved.ts < HISTORY_STALE_FALLBACK_MS ) {
        setData( { ...saved.data, cached: true, stale: true } );
        const generatedAt = Date.parse( saved.data.generatedAt || '' );
        setFetchedAt( Number.isFinite( generatedAt ) ? generatedAt : saved.ts );
        setStatus( 'ready' );
      } else {
        setData( null );
        setStatus( unavailable ? 'unavailable' : 'error' );
      }
      setErrorCode( code );
      analyticsEvent( 'vayulok_weather_insights_error', range, code );
    };

    const run = async () => {
      try {
        // Fail closed for *every* uncached range, including automatic 30D history.
        // An older independent Cloud Run revision may still permit 1.2/15/40GB
        // per request. Do not bill Google BigQuery until the live service attests
        // a bounded maximum for this range; cached summaries remain available.
        const guardResponse = await fetch( `${INSIGHTS_URL}/v1/weather-insights/status`, { signal: ac.signal } )
          .catch( () => null );
        if ( ac.signal.aborted ) return;
        if ( !guardResponse ) {
          showStaleOrError( 'query_budget_reached', true );
          return;
        }
        const guard = await guardResponse.json().catch( () => ( {} ) );
        if ( ac.signal.aborted ) return;
        const allowedBytes = Number( guard?.costGuard?.maxBytesBilledByRange?.[ range ] );
        if ( !guardResponse.ok || guard?.costGuard?.projectQuotaVerified !== true || !Array.isArray( guard?.historyRanges ) || !guard.historyRanges.includes( range ) || !Number.isFinite( allowedBytes )
          || allowedBytes <= 0 || allowedBytes > 1_073_741_824 ) {
          showStaleOrError( 'query_budget_reached', true );
          return;
        }
        // Do not trigger a new paid BigQuery query for every nearby street address.
        const url = `${INSIGHTS_URL}/v1/weather-insights?lat=${encodeURIComponent( gridLat )}&lng=${encodeURIComponent( gridLng )}&range=${range}`;
        const res = await fetch( url, { signal: ac.signal } );
        const body = await res.json().catch( () => ( {} ) );
        if ( ac.signal.aborted ) return;

        if ( !res.ok || !body?.ok || body.range !== range || !Number.isFinite( body?.sampleHours ) || !Array.isArray( body.daily ) || !body.daily.length ) {
          const code = String( body?.error || 'unavailable' );
          showStaleOrError( code, [
            'linked_dataset_missing', 'linked_dataset_empty', 'column_configuration_required',
            'table_configuration_required', 'query_cost_cap_exceeded', 'query_budget_reached',
          ].includes( code ) );
          return;
        }

        const next = body as WeatherInsightsSummary;
        const receivedAt = Date.now();
        const fresh = { ts: receivedAt, data: next };
        cacheRef.current[ key ] = fresh;
        saveHistoryCache( key, fresh );
        setData( next );
        const generatedAt = Date.parse( next.generatedAt || '' );
        setFetchedAt( Number.isFinite( generatedAt ) ? generatedAt : receivedAt );
        setStatus( 'ready' );
        analyticsEvent( 'vayulok_weather_insights_viewed', range, 'ready' );
      } catch {
        if ( ac.signal.aborted ) return;
        showStaleOrError( 'network_error', false );
      }
    };

    void run();
    return () => ac.abort();
  }, [ lat, lng, range, retry ] );

  const daily = useMemo( () => ( Array.isArray( data?.daily ) ? data.daily : [] )
    .filter( row => /^\d{4}-\d{2}-\d{2}$/.test( row.day ) && Number.isFinite( Date.parse( row.day + 'T00:00:00Z' ) ) )
    .slice().sort( ( a, b ) => a.day.localeCompare( b.day ) ), [ data ] );

  if ( !INSIGHTS_URL ) return null;

  return (
    <section className="vl-wi" aria-label="Historical weather model data">
      { includeUiStyles && <NanoClimateUiStyles /> }
      <div className="vl-wi-head">
        <div>
          <NanoClimateSectionHeading>Past weather</NanoClimateSectionHeading>
          <p>Estimated past conditions for { placeName || 'this place' }</p>
        </div>
        <div className="vl-wi-range" role="group" aria-label="Weather history range">
          { ( Object.keys( RANGE_LABELS ) as Range[] ).map( item => (
            <NanoClimateCompactPill
              key={ item }
              className={ range === item ? 'is-active' : '' }
              aria-pressed={ range === item }
              onClick={ () => {
                setData( null ); setStatus( 'loading' ); setRange( item ); setRetry( value => value + 1 );
                analyticsEvent( 'vayulok_weather_insights_range', item );
              } }
            >
              { RANGE_LABELS[ item ] }
            </NanoClimateCompactPill>
          ) ) }
        </div>
      </div>

      <p className="vl-wi-source-note">
        Weather data: Google, estimated
      </p>
      { status === 'loading' && <p className="vl-wi-note" role="status">Loading past weather…</p> }

      { status === 'unavailable' && (
        <div className="vl-wi-note" role="status">
          { errorCode === 'query_budget_reached' || errorCode === 'query_cost_cap_exceeded'
            ? 'History is temporarily unavailable. Try again later.'
            : 'No history here yet.' }
        </div>
      ) }

      { status === 'error' && (
        <div className="vl-wi-note" role="status">
          { errorCode === 'query_budget_reached' || errorCode === 'query_cost_cap_exceeded'
            ? 'History is temporarily unavailable. Try again later.'
            : 'History unavailable.' }
        </div>
      ) }

      { ( status === 'unavailable' || status === 'error' ) && range && <NanoClimateCompactPill onClick={ () => setRetry( value => value + 1 ) }>Try again</NanoClimateCompactPill> }
      { status === 'ready' && data && (
        <>
          { data.stale && (
            <div className="vl-wi-note" role="status">
              Last available readings.
            </div>
          ) }
          { data.coverageStart && data.coverageEnd && (
            <p className="vl-wi-coverage" data-wc-no-translate="true">
              Date range: { new Date( data.coverageStart ).toLocaleDateString( 'en-IN', { timeZone: 'UTC' } ) } – { new Date( data.coverageEnd ).toLocaleDateString( 'en-IN', { timeZone: 'UTC' } ) }
              { ( data.sampleHours < data.expectedHours || [ data.temperatureHours, data.precipitationHours, data.humidityHours ].some( count => Number.isFinite( count ) && Number( count ) < data.expectedHours ) ) ? ' · Partial coverage' : '' }
            </p>
          ) }
          <div className="vl-wi-grid">
            <div><span>Avg temp</span><strong data-wc-no-translate="true">{ fmt( data.meanTemperatureC, '°C' ) }</strong></div>
            <div><span>Low</span><strong data-wc-no-translate="true">{ fmt( data.minTemperatureC, '°C' ) }</strong></div>
            <div><span>High</span><strong data-wc-no-translate="true">{ fmt( data.maxTemperatureC, '°C' ) }</strong></div>
            <div><span>Rain</span><strong data-wc-no-translate="true">{ fmt( data.precipitationMm, ' mm' ) }</strong></div>
            <div><span>Humidity</span><strong data-wc-no-translate="true">{ fmt( data.meanHumidityPct, '%' ) }</strong></div>
            <div><span>Hours available</span><strong data-wc-no-translate="true">{ Number( data.sampleHours || 0 ).toLocaleString( 'en-IN' ) }</strong></div>
          </div>

          { daily.length > 0 && <div className="vl-wi-trend">
            <div className="vl-wi-trend-head"><strong>Daily temperatures</strong><span>UTC dates</span></div>
            <div className="vl-wi-daily" role="group" aria-label="Daily estimated weather">
              { daily.map( row => <div key={ row.day } className="vl-wi-day">
                <span>{ new Intl.DateTimeFormat( 'en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' } ).format( new Date( row.day + 'T00:00:00Z' ) ) }</span>
                <strong>{ fmt( row.maxTemperatureC, '°', 0 ) } <small>{ fmt( row.minTemperatureC, '°', 0 ) }</small></strong>
                { Number.isFinite( row.precipitationMm ) && <small>Rain { fmt( row.precipitationMm, ' mm' ) }</small> }
                { ( row.sampleHours < 24 || row.temperatureHours < 24 ) && <small>Partial readings</small> }
              </div> ) }
            </div>
          </div> }

          { fetchedAt && (
            <NanoClimateFreshnessStamp
              className="vl-wi-stamp"
              aria-label="Weather history updated time"
              iconPath="m612-292 56-56-148-148v-184h-80v216l172 172ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54 54 127 85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q133 0 226.5-93.5T800-480q0-133-93.5-226.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160Z"
              iconClassName="vl-wi-stamp-icon"
              text={ formatWeatherHistoryStamp( fetchedAt, timeZoneId, zoneLabel ) }
              data-wc-no-translate="true"
            />
          ) }
        </>
      ) }

      <style jsx>{`
        .vl-wi{margin-top:var(--vl-section-gap);padding-top:var(--vl-section-gap);border:0;font-family:var(--font-sans)}
        .vl-wi-head>div,.vl-wi-head h4,.vl-wi-head p{min-width:0;overflow-wrap:break-word}.vl-wi-grid span{min-width:0;overflow-wrap:break-word}.vl-wi-grid strong{white-space:nowrap}.vl-wi-bar-slot strong,.vl-wi-bar-slot span{overflow-wrap:normal;white-space:nowrap}.vl-wi-day small,.vl-wi-trend-head span{overflow-wrap:break-word}
        .vl-wi-head{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--space-4)}
        .vl-wi-head h4{margin:0;color:var(--public-heading);font-size:var(--vl-panel-heading-size,var(--public-data-size));font-weight:var(--vl-panel-heading-weight,700);line-height:var(--vl-panel-heading-lh,1.35);letter-spacing:var(--vl-panel-heading-track,-.18px)}
        .vl-wi-head p{margin:6px 0 0;color:var(--public-muted);font-size:var(--vl-subtext-size,var(--public-supporting-size));font-weight:600;line-height:1.4;letter-spacing:0}
        .vl-wi-range{display:flex;flex:0 0 auto;gap:6px;overflow-x:auto;padding:0;background:transparent;scrollbar-width:thin}
        .vl-wi-range::-webkit-scrollbar{height:6px}
        .vl-wi-note{margin-top:var(--space-3);padding:var(--space-3) var(--space-4);border:1px solid var(--hair);border-radius:var(--radius-lg);background:#fff;color:var(--public-muted);font-size:var(--vl-subtext-size,var(--public-supporting-size));font-weight:600;line-height:1.4;letter-spacing:0}
        .vl-wi-coverage{margin:var(--space-3) 0 0;color:var(--public-muted);font-size:var(--vl-meta-size,var(--public-meta-size));line-height:1.5}
         .vl-wi-source-note{min-width:0;overflow-wrap:anywhere;margin:var(--space-3) 0 0;color:var(--public-muted);font-size:var(--vl-meta-size,var(--public-meta-size));line-height:1.5}
        .vl-wi-sr{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
        .vl-wi-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:var(--space-3);border:0;border-radius:0;overflow:hidden;background:transparent}
        .vl-wi-grid>div{min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:var(--space-3);padding:var(--space-4);background:#f3f5f0;border-radius:8px}
        .vl-wi-grid span{color:var(--public-muted);font-size:var(--vl-subtext-size,var(--public-supporting-size));font-weight:600;line-height:1.4}
        .vl-wi-grid strong{color:var(--public-heading);font-size:var(--vl-data-size,var(--public-cta-font-size));font-weight:700;line-height:1.35;font-variant-numeric:tabular-nums;text-align:end}
        .vl-wi-trend{margin-top:var(--space-4)}
        .vl-wi-daily{display:flex;gap:8px;overflow-x:auto;padding:4px 0 12px;scrollbar-color:var(--lime) #edf0e9;scrollbar-width:thin;scroll-snap-type:x proximity}
        .vl-wi-day{flex:1 0 100px;min-width:100px;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;padding:12px 8px;background:#f3f5f0;color:var(--public-heading);border-radius:8px;text-align:center;scroll-snap-align:start;font-size:var(--public-meta-size)}
        .vl-wi-day strong{font-size:var(--public-card-size)}.vl-wi-day small{font-size:var(--public-meta-size);color:var(--public-muted)}
        .vl-wi-trend-head{display:flex;justify-content:space-between;gap:var(--space-3);align-items:baseline}
        .vl-wi-trend-head strong{font-size:var(--vl-data-size,var(--public-cta-font-size));font-weight:700;color:var(--public-body)}
        .vl-wi-trend-head span{font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:600;color:var(--public-muted)}
        .vl-wi-bars{display:grid;min-width:0;grid-template-columns:repeat(12,minmax(0,1fr));gap:4px;align-items:end;height:138px;margin-top:var(--space-2);padding:10px 8px 6px;border:1px solid var(--hair);border-radius:var(--radius-lg);background:#fff}
        .vl-wi-bar-slot{display:grid;grid-template-rows:1fr auto auto;gap:3px;min-width:0;height:100%;text-align:center}
        .vl-wi-bar-wrap{display:flex;align-items:flex-end;justify-content:center;min-height:0}
        .vl-wi-bar{width:min(16px,80%);min-height:6px;border-radius:5px 5px 2px 2px;background:var(--lime)}
        .vl-wi-bar-slot strong{font-size:var(--vl-meta-size,var(--public-meta-size));color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-wi-bar-slot span{font-size:var(--vl-meta-size,var(--public-meta-size));color:var(--public-muted)}
        .vl-wi-stamp{display:flex;width:fit-content;align-items:center;gap:6px;margin:var(--space-3) auto 0;padding:6px 12px;border-radius:var(--radius-full);background:#fff;color:var(--public-brand-green);font-size:var(--vl-meta-size,var(--public-meta-size));font-weight:700;line-height:1.4;white-space:nowrap}
        .vl-wi-stamp-icon{flex:0 0 15px;width:15px;height:15px;fill:var(--public-brand-green)}
        @media(max-width:767px){
          .vl-wi{margin-top:var(--public-mobile-section-gap);padding-top:var(--space-6)}
          .vl-wi-head{flex-direction:column;gap:var(--space-3)}
          .vl-wi-head p{font-size:var(--vl-subtext-size,var(--public-supporting-size));font-weight:600;line-height:1.4}
          .vl-wi-range{width:100%}
          .vl-wi-range :global(.vl-ui-compact-pill){flex:0 0 auto}
          .vl-wi-note{font-size:var(--vl-subtext-size,var(--public-supporting-size))}
          .vl-wi-grid{grid-template-columns:1fr}
          .vl-wi-grid>div{padding:var(--space-4)}
          .vl-wi-grid span{font-size:var(--vl-subtext-size,var(--public-supporting-size))}
          .vl-wi-grid strong{font-size:var(--vl-data-size,var(--public-cta-font-size))}
          .vl-wi-trend-head{align-items:flex-start;flex-direction:column;gap:2px}
          .vl-wi-trend-head strong{font-size:var(--vl-data-size,var(--public-cta-font-size))}
          .vl-wi-trend-head span{font-size:var(--vl-meta-size,var(--public-meta-size))}
          .vl-wi-bars{gap:2px;padding-inline:4px}
          .vl-wi-bar-slot strong{font-size:var(--vl-meta-size,var(--public-meta-size))}
          .vl-wi-bar-slot span{font-size:var(--vl-meta-size,var(--public-meta-size))}
          .vl-wi-stamp{font-size:var(--vl-meta-size,var(--public-meta-size))}
        }
      `}</style>
    </section>
  );
};

export default NanoClimateWeatherInsights;
