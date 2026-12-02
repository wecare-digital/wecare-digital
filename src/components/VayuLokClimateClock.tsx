import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClimateClockSnapshot } from './VayuLokLive.types';
import { formatLocationClock, formatLocationDate, moonPhaseLabel, worldDateTimeInput } from './VayuLokLive.helpers';

// The diagram represents elapsed daylight, not astronomical solar elevation.
// The protected text rectangle is separated from the entire marker trajectory.
export const CLOCK_VIEW = { width: 460, height: 230 } as const;
// Include the visible halo in the full protected marker radius.
export const CLOCK_SAFE = { x: 122, y: 96, width: 216, height: 106 } as const;
export const CLOCK_MARKER_RADIUS = 16;
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function daylightPosition( now: number, sunrise?: string, sunset?: string ) {
  const start = sunrise ? Date.parse( sunrise ) : NaN;
  const end = sunset ? Date.parse( sunset ) : NaN;
  if ( !Number.isFinite( now ) || !Number.isFinite( start ) || !Number.isFinite( end ) || end <= start || end - start > 86400000 ) return null;
  const minutes = Math.round( ( end - start ) / 60000 );
  const daytime = now >= start && now <= end;
  const phase = Math.min( 1, Math.max( 0, ( now - start ) / ( end - start ) ) );
  return { start, end, minutes, daytime, phase, x: 230 - 184 * Math.cos( Math.PI * phase ), y: 204 - 178 * Math.sin( Math.PI * phase ) };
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
  const dateText = ready ? date : 'Local time unavailable';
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
      setEmbedded( width >= 340 && bounds.height <= CLOCK_SAFE.height * scale - 2 && bounds.width <= CLOCK_SAFE.width * scale + .5 && readout.scrollWidth <= readout.clientWidth + 1 );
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
        <div className="vl-clock-top"><div className="vl-clock-city">{ data?.placeName || 'Selected location' }{ data?.zoneLabel && <span>{ data.zoneLabel }</span> }</div><span className="vl-clock-state">{ ready && <i aria-hidden="true" /> }Local time</span></div>
        <div className={ 'vl-clock-stage' + ( embedded ? ' is-embedded' : '' ) + ( isNight ? ' is-night' : '' ) }>
          <svg ref={ archRef } className="vl-clock-arch" viewBox="0 0 460 230" width="100%" aria-hidden="true" focusable="false">
            <path className="vl-clock-track" d="M46 204 A184 178 0 0 1 414 204" fill="none" stroke="#e5f0c8" strokeWidth="5" strokeLinecap="round" />
            { isDay && daylight && daylight.phase > 0 && <path className="vl-clock-progress" d={ 'M46 204 A184 178 0 0 1 ' + daylight.x + ' ' + daylight.y } fill="none" stroke="var(--public-brand-lime)" strokeWidth="6" strokeLinecap="round" /> }
            <path d="M46 204H414" stroke="#d9edb4" strokeWidth="1.4" />
            <circle cx="46" cy="204" r="4" fill="var(--public-brand-green)" /><circle cx="414" cy="204" r="4" fill="var(--public-brand-green)" />
            <rect className="vl-clock-safe-zone" x={ CLOCK_SAFE.x } y={ CLOCK_SAFE.y } width={ CLOCK_SAFE.width } height={ CLOCK_SAFE.height } fill="none" stroke="none" />
            { isDay && daylight && <g className="vl-clock-sun-marker" transform={ 'translate(' + daylight.x + ' ' + daylight.y + ')' }>
              <circle className="vl-clock-sun-halo" r={ CLOCK_MARKER_RADIUS } fill="var(--public-brand-lime)" />
              <circle r="15" fill="var(--public-brand-lime)" stroke="var(--public-brand-green)" strokeWidth="1.5" />
              <circle r="5" fill="var(--public-brand-green)" />
              <path d="M0 -10v2 M0 8v2 M-10 0h2 M8 0h2 M-7 -7l1.5 1.5 M5.5 5.5L7 7 M-7 7l1.5 -1.5 M5.5 -5.5L7 -7" stroke="var(--public-brand-green)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
            </g> }
            { isNight && <g className="vl-clock-night-symbol" transform="translate(230 26)">
              {/* Fixed night symbol, never a lunar position. */}
              <path d="M5 -11A12 12 0 1 0 11 7A10 10 0 0 1 5 -11Z" fill="var(--public-brand-green)" />
            </g> }
          </svg>
          <div ref={ readoutRef } className="vl-clock-readout">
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
        .vl-clock-group{width:100%;min-width:0;display:flex;justify-content:center;align-items:center;color:var(--public-brand-green);font-family:var(--font-sans)}
        .vl-clock{width:min(100%,460px);min-width:0;container-type:inline-size;text-align:center}
        .vl-clock-top{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 7%;min-width:0}
        .vl-clock-city{font-size:18px;font-weight:650;line-height:1.35;text-align:start;min-width:0;overflow-wrap:break-word}
        .vl-clock-city span{font-size:14px;font-weight:400;white-space:nowrap;margin-inline-start:5px}
        .vl-clock-state{font-size:14px;font-weight:500;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
        .vl-clock-state i{width:8px;height:8px;border-radius:50%;background:#72a83d;flex:none}
        .vl-clock-stage{position:relative;min-width:0;margin-top:6px}
        .vl-clock-arch{display:block;width:100%;height:auto;overflow:visible}
        .vl-clock-readout{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;margin:0 auto 14px;width:46.956522%;min-width:0;max-width:100%;overflow-wrap:break-word}
        .vl-clock-stage.is-embedded .vl-clock-readout{position:absolute;top:41.73913%;left:26.521739%;right:26.521739%;margin:0 auto}
        .vl-clock-time{font-size:36px;font-size:clamp(24px,11.74cqw,54px);font-weight:650;line-height:1.04;letter-spacing:-.05em;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--public-brand-green)}
        .vl-clock-meridiem{font-size:16px;font-weight:600;letter-spacing:0;white-space:nowrap}
        .vl-clock-date{font-size:16px;line-height:1.35;max-width:100%;overflow-wrap:break-word}
        .vl-clock-countdown{font-size:14px;line-height:1.3;max-width:100%;overflow-wrap:break-word}
        .vl-clock-events{width:80%;margin:0 auto;display:flex;justify-content:space-between;gap:14px;text-align:start;min-width:0}
        .vl-clock-events>div{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
        .vl-clock-events>div:last-child{text-align:end}
        .vl-clock-events dt{display:flex;align-items:center;gap:7px;font-size:14px;line-height:1.4;font-weight:400}
        .vl-clock-events>div:last-child dt{justify-content:flex-end}
        .vl-clock-events dd{font-size:18px;font-weight:650;line-height:1.3;margin:0;white-space:normal;overflow-wrap:break-word}
        .vl-clock-event-icon,.vl-clock-moon{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
        .vl-clock-moon{stroke-width:0}
        .vl-clock-extra{border-top:1px solid var(--public-brand-lime);padding-top:12px;margin:14px auto 0}
        .vl-clock-extra dd{font-size:17px;font-weight:600}
        .vl-clock-sun-halo{opacity:.35}
        @media(max-width:767px){.vl-clock{width:min(100%,380px)}.vl-clock-top{padding:0 5%}.vl-clock-events{width:87%}.vl-clock-city{font-size:17px}.vl-clock-time{font-size:clamp(32px,10cqw,48px)}.vl-clock-meridiem{font-size:14px}.vl-clock-date{font-size:15px}}
        @media(max-width:340px){.vl-clock-top{flex-wrap:wrap;justify-content:space-between;gap:4px}.vl-clock-city{font-size:16px}.vl-clock-state{font-size:12px}.vl-clock-time{font-size:32px}.vl-clock-readout{width:100%}.vl-clock-date{font-size:13px}.vl-clock-countdown{font-size:12px}.vl-clock-events{width:100%;gap:8px}.vl-clock-events dd{font-size:15px}.vl-clock-event-icon,.vl-clock-moon{width:16px;height:16px}}
        @supports not (container-type:inline-size){.vl-clock-readout{position:static;width:100%}}
        @media(forced-colors:active){.vl-clock-arch{forced-color-adjust:none}}
      `}</style>
    </section>
  );
}
