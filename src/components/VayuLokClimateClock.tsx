import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClimateClockSnapshot } from './VayuLokLive.types';
import { formatLocationClock, formatLocationDate, moonPhaseLabel, worldDateTimeInput } from './VayuLokLive.helpers';

// The diagram represents elapsed daylight, not astronomical solar elevation.
// The protected text rectangle is separated from the entire marker trajectory.
export const CLOCK_VIEW = { width: 360, height: 230 } as const;
// Include the visible halo in the full protected marker radius.
export const CLOCK_SAFE = { x: 88, y: 100, width: 184, height: 104 } as const;
export const CLOCK_MARKER_RADIUS = 25;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function daylightPosition( now: number, sunrise?: string, sunset?: string ) {
  const start = sunrise ? Date.parse( sunrise ) : NaN;
  const end = sunset ? Date.parse( sunset ) : NaN;
  if ( !Number.isFinite( now ) || !Number.isFinite( start ) || !Number.isFinite( end ) || end <= start || end - start > 86400000 ) return null;
  const minutes = Math.round( ( end - start ) / 60000 );
  const daytime = now >= start && now <= end;
  const phase = Math.min( 1, Math.max( 0, ( now - start ) / ( end - start ) ) );
  return { start, end, minutes, daytime, phase, x: 180 - 154 * Math.cos( Math.PI * phase ), y: 204 - 176 * Math.sin( Math.PI * phase ) };
}

/** Conventional phase pictograms, not local lunar orientation or position. */
const MOON_PHASES: Record<string, string> = {
  NEW_MOON: '',
  WAXING_CRESCENT: 'M12 2 A10 10 0 0 1 12 22 A6 10 0 0 0 12 2Z',
  FIRST_QUARTER: 'M12 2 A10 10 0 0 1 12 22Z',
  WAXING_GIBBOUS: 'M12 2 A10 10 0 0 1 12 22 A6 10 0 0 1 12 2Z',
  FULL_MOON: 'M12 2 A10 10 0 1 1 12 22 A10 10 0 1 1 12 2Z',
  WANING_GIBBOUS: 'M12 2 A10 10 0 0 1 12 22 A6 10 0 0 1 12 2Z',
  LAST_QUARTER: 'M12 2 A10 10 0 0 1 12 22Z',
  WANING_CRESCENT: 'M12 2 A10 10 0 0 1 12 22 A6 10 0 0 0 12 2Z',
};

/** The selected place's returned daily forecast supplies the sun events; no extra API call. */
export default function VayuLokClimateClock( { data }: { data: ClimateClockSnapshot | null } ) {
  const now = data?.now;
  const zone = data?.timeZoneId;
  // An invalid timezone must not silently present UTC as the selected local time.
  const ready = now != null && Number.isFinite( now ) && Boolean( zone && worldDateTimeInput( now, zone ) );
  const daylight = ready ? daylightPosition( now as number, data?.sunrise, data?.sunset ) : null;
  const isDay = Boolean( daylight && daylight.daytime && now != null && now < daylight.end );
  const isNight = Boolean( daylight && !isDay );
  const local = ready ? formatLocationClock( now as number, zone as string ) : '';
  const format = ( time: number ) => formatLocationClock( time, zone as string );
  const date = ready ? formatLocationDate( now as number, zone as string ) : '';
  const dateText = ready ? date + ( data?.zoneLabel ? ' · ' + data.zoneLabel : '' ) : 'Local time unavailable';
  // An independently reported event can still be shown when its counterpart
  // is missing; never imply a solar position or duration without a valid pair.
  const rise = data?.sunrise ? Date.parse( data.sunrise ) : NaN;
  const set = data?.sunset ? Date.parse( data.sunset ) : NaN;
  const invalidPair = Number.isFinite( rise ) && Number.isFinite( set ) && !daylight;
  const sunrise = ready && !invalidPair && Number.isFinite( rise ) ? rise : null;
  const sunset = ready && !invalidPair && Number.isFinite( set ) ? set : null;
  const nextRise = data?.nextSunrise ? Date.parse( data.nextSunrise ) : NaN;
  const nextSunrise = ready && !invalidPair && Number.isFinite( nextRise ) && nextRise > ( sunset ?? sunrise ?? -Infinity ) ? nextRise : null;
  const nextEvent = ready && now != null ? [
    { time: sunrise, label: 'sunrise' },
    { time: sunset, label: 'sunset' },
    { time: nextSunrise, label: 'sunrise' },
  ].filter( ( event ): event is { time: number; label: string } => event.time !== null && event.time > now ).sort( ( a, b ) => a.time - b.time )[ 0 ] : undefined;
  const remaining = now != null && nextEvent ? Math.ceil( ( nextEvent.time - now ) / 60000 ) : null;
  const countdown = remaining == null || !nextEvent ? ( daylight ? ( isDay ? 'Daylight' : 'Nighttime' ) : 'Sun times unavailable' ) : Math.floor( remaining / 60 ) + 'h ' + remaining % 60 + 'm until ' + nextEvent.label;
  const timeParts = local.match( /^(.*?)\s*(AM|PM)$/ );
  const phase = data?.moonPhase?.trim().toUpperCase() || '';
  const knownMoon = Object.prototype.hasOwnProperty.call( MOON_PHASES, phase );
  const phaseLabel = phase && !phase.endsWith( 'UNSPECIFIED' ) ? moonPhaseLabel( phase ) : '—';
  const [ embedded, setEmbedded ] = useState( false );
  const archRef = useRef<SVGSVGElement>( null );
  const readoutRef = useRef<HTMLDivElement>( null );

  // Preserve ordinary accessible HTML, including long translated/place names and
  // browser text zoom. Embed only when the actual text fits the protected rectangle.
  // Keep the same measuring width in both layouts to avoid a resize feedback loop.
  useBrowserLayoutEffect( () => {
    const arch = archRef.current;
    const readout = readoutRef.current;
    if ( !arch || !readout || typeof ResizeObserver === 'undefined' || !window.CSS?.supports( 'container-type', 'inline-size' ) ) return;
    const measure = () => {
      const width = arch.getBoundingClientRect().width;
      const scale = width / CLOCK_VIEW.width;
      const bounds = readout.getBoundingClientRect();
      setEmbedded( width >= 320 && bounds.height <= CLOCK_SAFE.height * scale - 2 && bounds.width <= CLOCK_SAFE.width * scale + .5 && readout.scrollWidth <= readout.clientWidth + 1 );
    };
    measure();
    const observer = new ResizeObserver( measure );
    observer.observe( arch );
    observer.observe( readout );
    return () => observer.disconnect();
  }, [ data?.placeName, local, dateText, countdown ] );

  return (
    <section className="vl-clock-group" aria-label="Climate Clock">
      <div className="vl-clock">
        <div className={ 'vl-clock-stage' + ( embedded ? ' is-embedded' : '' ) + ( isNight ? ' is-night' : '' ) }>
          <svg ref={ archRef } className="vl-clock-arch" viewBox="0 0 360 230" width="100%" aria-hidden="true" focusable="false">
            { daylight && <path className="vl-clock-solar-fill" d="M26 204 A154 176 0 0 1 334 204Z" /> }
            <path className="vl-clock-track" d="M26 204 A154 176 0 0 1 334 204" fill="none" stroke="var(--public-brand-green)" strokeOpacity=".32" strokeWidth="1.5" strokeDasharray="3 5" />
            { isDay && daylight && daylight.phase > 0 && <path className="vl-clock-progress" d={ 'M26 204 A154 176 0 0 1 ' + daylight.x + ' ' + daylight.y } fill="none" stroke="var(--public-brand-lime)" strokeWidth="5" strokeLinecap="round" /> }
            <path d="M26 204H334" stroke="var(--public-brand-green)" strokeOpacity=".35" />
            <circle cx="26" cy="204" r="3" fill="var(--public-brand-green)" /><circle cx="334" cy="204" r="3" fill="var(--public-brand-green)" />
            <rect className="vl-clock-safe-zone" x={ CLOCK_SAFE.x } y={ CLOCK_SAFE.y } width={ CLOCK_SAFE.width } height={ CLOCK_SAFE.height } fill="none" stroke="none" />
            { isDay && daylight && <g className="vl-clock-sun-marker" transform={ 'translate(' + daylight.x + ' ' + daylight.y + ')' }>
              <circle className="vl-clock-sun-halo" r={ CLOCK_MARKER_RADIUS } fill="var(--public-brand-lime)" />
              <circle r="12" fill="var(--public-brand-lime)" stroke="var(--public-brand-green)" strokeWidth="1.5" />
              <path d="M0 -16V-21M0 16V21M-16 0H-21M16 0H21M-11 -11L-15 -15M11 11L15 15M-11 11L-15 15M11 -11L15 -15" stroke="var(--public-brand-green)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            </g> }
            { isNight && <g className="vl-clock-night-symbol" transform="translate(180 28)">
              {/* Fixed night symbol, never a lunar position. */}
              <path d="M5 -11A12 12 0 1 0 11 7A10 10 0 0 1 5 -11Z" fill="var(--public-brand-green)" />
            </g> }
          </svg>
          <div ref={ readoutRef } className="vl-clock-readout">
            { data?.placeName && <strong className="vl-clock-place">{ data.placeName }</strong> }
            <time className="vl-clock-time" dateTime={ ready && now != null ? new Date( now ).toISOString() : undefined }>{ timeParts ? <>{ timeParts[1] } <span className="vl-clock-meridiem">{ timeParts[2] }</span></> : ( local || '—' ) }</time>
            <span className="vl-clock-date">{ dateText }</span>
            <span className="vl-clock-countdown">{ countdown }</span>
          </div>
        </div>
        <dl className="vl-clock-events">
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 21h14M7 15a5 5 0 0 1 10 0M12 9V3M9 6l3-3 3 3M3 10l2 2m16-2-2 2"/></svg>Sunrise</dt><dd>{ sunrise !== null ? format( sunrise ) : '—' }</dd></div>
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 21h14M7 15a5 5 0 0 1 10 0M12 3v6M9 6l3 3 3-3M3 10l2 2m16-2-2 2"/></svg>Sunset</dt><dd>{ sunset !== null ? format( sunset ) : '—' }</dd></div>
        </dl>
        <dl className="vl-clock-events vl-clock-extra">
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></svg>Daylight</dt><dd>{ daylight ? Math.floor( daylight.minutes / 60 ) + 'h ' + daylight.minutes % 60 + 'm' : '—' }</dd></div>
          <div><dt>{ knownMoon && <svg className="vl-clock-moon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="var(--public-brand-green)" />{ MOON_PHASES[phase] && <path d={ MOON_PHASES[phase] } fill="var(--public-brand-lime)" transform={ phase.startsWith( 'WANING' ) || phase === 'LAST_QUARTER' ? 'translate(24 0) scale(-1 1)' : undefined } /> }<circle cx="12" cy="12" r="10" fill="none" stroke="var(--public-brand-green)" /></svg> }Moon phase</dt><dd>{ phaseLabel }</dd></div>
        </dl>
      </div>
      <style jsx>{`
        .vl-clock-group{box-sizing:border-box;width:100%;max-width:460px;width:min(100%,460px);min-width:0;margin:auto;container-type:inline-size}
        .vl-clock{box-sizing:border-box;width:100%;min-width:0;color:var(--public-heading);font-family:var(--font-sans)}
        .vl-clock-stage{position:relative;min-width:0}
        .vl-clock-arch{display:block;width:100%;height:auto;margin:0;overflow:hidden}
        .vl-clock-solar-fill{fill:var(--public-brand-lime);opacity:.15;transition:fill .2s ease,opacity .2s ease}
        .vl-clock-sun-halo{opacity:.25}
        .is-night .vl-clock-solar-fill{fill:var(--public-brand-green);opacity:.065}
        .is-night .vl-clock-track{stroke-dasharray:none;stroke-opacity:.5;stroke-width:2}
        .vl-clock-readout{box-sizing:border-box;display:grid;justify-items:center;gap:2px;width:51.111111%;max-width:100%;min-width:0;margin:0 auto 10px;text-align:center;overflow-wrap:anywhere}
        .vl-clock-stage.is-embedded .vl-clock-readout{position:absolute;left:50%;top:66.086956%;transform:translate(-50%,-50%);margin:0}
        .vl-clock-readout>*{display:block;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;line-height:1.2}
        .vl-clock-place{font-size:var(--public-supporting-size);font-size:clamp(12px,3.5cqw,var(--public-supporting-size));font-weight:600;color:var(--public-brand-green)}
        .vl-clock-time{font-size:36px;font-size:clamp(24px,12cqw,54px);font-weight:var(--public-section-weight);line-height:var(--public-hero-leading);letter-spacing:var(--public-hero-tracking);font-variant-numeric:tabular-nums;color:var(--public-brand-green)}
        .vl-clock-meridiem{font-size:.31em;letter-spacing:0;white-space:nowrap}.vl-clock-readout>.vl-clock-time{white-space:nowrap;overflow-wrap:normal;word-break:normal}.vl-clock-place,.vl-clock-date,.vl-clock-countdown{overflow-wrap:break-word;word-break:normal}
        .vl-clock-date,.vl-clock-countdown{font-size:var(--public-meta-size);font-size:clamp(12px,3.15cqw,var(--public-meta-size));line-height:1.2}
        .vl-clock-date{font-weight:400;color:var(--public-muted)}
        .vl-clock-countdown{font-weight:600;color:var(--public-brand-green)}
        .vl-clock-events{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:12px;margin:0;padding-inline:7.222222%}
        .vl-clock-events>div{min-width:0;overflow-wrap:anywhere}
        .vl-clock-events>div:last-child{text-align:end}
        .vl-clock-events dt{display:flex;align-items:center;gap:5px;flex-wrap:wrap;color:var(--public-muted);font-size:var(--public-meta-size);line-height:1.4}
        .vl-clock-events>div:last-child dt{justify-content:flex-end}
        .vl-clock-events dd{margin:3px 0 0;color:var(--public-brand-green);font-size:var(--public-data-size);font-size:clamp(14px,4.7cqw,20px);font-weight:600;font-variant-numeric:tabular-nums;white-space:normal;line-height:1.4;overflow-wrap:anywhere}
        .vl-clock-event-icon,.vl-clock-moon{width:18px;height:18px;flex:none;color:var(--public-brand-green)}
        .vl-clock-event-icon{fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
        .vl-clock-extra{border-top:1px solid var(--public-hairline);margin:10px 7.222222% 0;padding:10px 0 0}
        .vl-clock-extra dd{font-size:var(--public-supporting-size);font-size:clamp(14px,4cqw,18px)}
        @supports not (container-type:inline-size){
          .vl-clock-readout{width:100%}
          .vl-clock-events{padding-inline:0}
          .vl-clock-extra{margin-inline:0}
          @media(max-width:252px){
            .vl-clock-events{grid-template-columns:minmax(0,1fr)}
            .vl-clock-events>div:last-child{text-align:start}
            .vl-clock-events>div:last-child dt{justify-content:flex-start}
          }
        }
        @media(prefers-reduced-motion:reduce){.vl-clock-solar-fill{transition:none}}
        @container(max-width:319px){.vl-clock-readout{width:100%}.vl-clock-events{padding-inline:0;gap:8px}.vl-clock-extra{margin-inline:0}}
        @container(max-width:180px){.vl-clock-events{grid-template-columns:minmax(0,1fr)}.vl-clock-events>div:last-child{text-align:start}.vl-clock-events>div:last-child dt{justify-content:flex-start}}
        @media(forced-colors:active){.vl-clock-arch,.vl-clock-moon{forced-color-adjust:none}}
      `}</style>
    </section>
  );
}
