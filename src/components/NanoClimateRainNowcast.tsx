import React, { useState } from 'react';
import { PublicProgressSlider } from './PublicProgress';
import type { WeatherMinuteSegment } from './NanoClimateLive.types';

interface Props {
  segments: WeatherMinuteSegment[];
  loading: boolean;
  timeZoneId?: string;
}

function intensityLabel( value: string ): string {
  const clean = value.replace( /_/g, ' ' ).toLowerCase();
  if ( !clean || clean === 'no intensity' || clean === 'none' ) return 'None';
  return clean.charAt( 0 ).toUpperCase() + clean.slice( 1 );
}

function shortTime( iso: string, timeZoneId?: string ): string {
  const ms = Date.parse( iso );
  if ( !Number.isFinite( ms ) ) return '';
  try {
    return new Date( ms ).toLocaleTimeString( 'en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...( timeZoneId ? { timeZone: timeZoneId } : {} ),
    } );
  } catch {
    return '';
  }
}

/**
 * Compact precipitation nowcast (up to 6 hours) strip backed by Google Weather forecast/minutes:lookup.
 * Uses only the approved WECARE no-red palette and the shared accessible slider primitive.
 */
const NanoClimateRainNowcast: React.FC<Props> = ( { segments, loading, timeZoneId } ) => {
  const [ selectedIndex, setSelectedIndex ] = useState( 0 );
  if ( !loading && !segments.length ) return null;

  const safeIndex = Math.min( selectedIndex, Math.max( 0, segments.length - 1 ) );
  const active = segments[ safeIndex ];
  const peak = segments.reduce<WeatherMinuteSegment | null>(
    ( best, cur ) => !best || cur.probability > best.probability || ( cur.probability === best.probability && cur.qpfMm > best.qpfMm ) ? cur : best,
    null
  );
  const spanMs = segments.length ? Date.parse( segments[ segments.length - 1 ].endTime ) - Date.parse( segments[ 0 ].startTime ) : 0;
  const spanMin = Number.isFinite( spanMs ) && spanMs > 0 ? Math.round( spanMs / 60000 ) : 360;
  const coverage = spanMin >= 60 ? `${ Number( ( spanMin / 60 ).toFixed( 1 ) ) } hours` : `${ spanMin } minutes`;
  const hasRain = Boolean( peak && ( peak.probability >= 10 || peak.qpfMm > 0 || peak.type !== 'NONE' ) );
  const summary = loading && !segments.length
    ? 'Loading rain nowcast…'
    : !hasRain
      ? `No rain expected in the next ${ coverage }`
      : `Peak ${ peak!.probability }% chance${ shortTime( peak!.startTime, timeZoneId ) ? ` around ${ shortTime( peak!.startTime, timeZoneId ) }` : '' }`;

  return (
    <section className="nc-rain-nowcast" aria-labelledby="nc-rain-nowcast-title" aria-busy={ loading }>
      <div className="nc-rain-head">
        <h3 id="nc-rain-nowcast-title">Next { coverage }</h3>
        <span className="nc-rain-summary">{ summary }</span>
      </div>
      { segments.length > 0 && <>
        <div className="nc-rain-bars" aria-hidden="true" style={ { gridTemplateColumns: `repeat(${ segments.length },minmax(0,1fr))`, gap: segments.length > 48 ? 1 : 3 } }>
          { segments.map( ( seg, idx ) => {
            const cls = seg.probability >= 65 ? 'is-heavy' : seg.probability >= 40 ? 'is-mod' : seg.probability >= 15 || seg.qpfMm > 0 ? 'is-light' : '';
            const heightPct = Math.max( 8, Math.min( 100, seg.probability || ( seg.qpfMm > 0 ? 18 : 6 ) ) );
            return (
              <div
                key={ seg.startTime }
                className={ `nc-rain-bar ${ cls } ${ idx === safeIndex ? 'is-selected' : '' }`.trim() }
                onClick={ () => setSelectedIndex( idx ) }
              >
                <span style={ { height: `${ heightPct }%` } } />
              </div>
            );
          } ) }
        </div>
        { segments.length > 1 && (
          <div className="nc-rain-scrubber">
            <PublicProgressSlider
              min={ 0 }
              max={ segments.length - 1 }
              value={ safeIndex }
              onChange={ setSelectedIndex }
              aria-label="Inspect rain forecast segment"
              valueText={ active ? `${ shortTime( active.startTime, timeZoneId ) } · ${ active.probability }% chance` : '' }
            />
          </div>
        ) }
        <div className="nc-rain-axis" aria-hidden="true">
          <span>{ shortTime( segments[ 0 ].startTime, timeZoneId ) || 'Now' }</span>
          <span>{ shortTime( segments[ segments.length - 1 ].endTime, timeZoneId ) || `+${ coverage }` }</span>
        </div>
        { active && (
          <div className="nc-rain-detail" data-wc-no-translate="true">
            <span>{ shortTime( active.startTime, timeZoneId ) }–{ shortTime( active.endTime, timeZoneId ) }</span>
            <span>Chance <strong>{ active.probability }%</strong></span>
            <span>Intensity <strong>{ intensityLabel( active.intensity ) }</strong></span>
            <span>Rain <strong>{ active.qpfMm.toFixed( 1 ) } mm</strong></span>
          </div>
        ) }
      </> }
      <style jsx>{`
        .nc-rain-nowcast{margin-top:16px;padding:20px 22px;border:1px solid var(--nc-weather-line,#d6e3f5);border-radius:var(--nc-card-radius,20px);background:linear-gradient(180deg,#f4f8ff 0%,#ffffff 100%);box-shadow:var(--nc-shadow,0 1px 2px rgba(17,24,21,.04),0 10px 28px rgba(17,24,21,.04));min-width:0}
        .nc-rain-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px 16px;flex-wrap:wrap}
        .nc-rain-head h3{margin:0;font-size:max(15px,var(--public-phone-text-floor,15px));font-weight:700;color:var(--public-heading,#111815);letter-spacing:-.01em}
        .nc-rain-summary{font-size:max(13px,var(--public-phone-text-floor,13px));font-weight:600;color:var(--public-brand-green,#1a3a2a);padding:3px 10px;border-radius:999px;background:#eef5fc}
        .nc-rain-bars{display:grid;align-items:end;height:74px;margin:16px 0 6px}
        .nc-rain-bar{display:flex;align-items:flex-end;height:100%;padding:0;cursor:pointer;border-radius:5px}
        .nc-rain-bar>span{display:block;width:100%;min-height:4px;border-radius:5px 5px 2px 2px;background:#dceaff;transition:height .18s ease}
        .nc-rain-bar.is-light>span{background:#9fc2f0}
        .nc-rain-bar.is-mod>span{background:#4f85dc}
        .nc-rain-bar.is-heavy>span{background:#1a3a2a}
        .nc-rain-bar.is-selected>span,.nc-rain-bar:hover>span{outline:2px solid #1a3a2a;outline-offset:1px}
        .nc-rain-scrubber{margin:2px 0 6px}
        .nc-rain-axis{display:flex;justify-content:space-between;font-size:12px;color:var(--public-muted,#5a665f);font-variant-numeric:tabular-nums}
        .nc-rain-detail{margin-top:12px;padding-top:12px;border-top:1px solid var(--nc-weather-line,#d6e3f5);display:flex;flex-wrap:wrap;gap:8px 20px;font-size:max(13px,var(--public-phone-text-floor,13px));color:var(--public-muted,#5a665f);font-variant-numeric:tabular-nums}
        .nc-rain-detail strong{color:var(--public-heading,#111815)}
        @media(max-width:640px){.nc-rain-nowcast{padding:16px 18px;border-radius:18px}}
      `}</style>
    </section>
  );
};

export default NanoClimateRainNowcast;
