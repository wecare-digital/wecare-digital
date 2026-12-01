import React from 'react';
import type { ClimateClockSnapshot } from './VayuLokLive.types';
import { formatLocationClock, formatLocationDate, moonPhaseLabel, worldDateTimeInput } from './VayuLokLive.helpers';

// A normalized sunrise-to-sunset diagram, not an astronomical elevation chart.
// Text and graphic occupy separate normal-flow rows at every viewport.
export const CLOCK_VIEW = { width: 360, height: 136 } as const;
export const CLOCK_MARKER_RADIUS = 18;

export function daylightPosition( now: number, sunrise?: string, sunset?: string ) {
  const start = sunrise ? Date.parse( sunrise ) : NaN;
  const end = sunset ? Date.parse( sunset ) : NaN;
  if ( !Number.isFinite( now ) || !Number.isFinite( start ) || !Number.isFinite( end ) || end <= start || end - start > 86400000 ) return null;
  const minutes = Math.round( ( end - start ) / 60000 );
  const daytime = now >= start && now <= end;
  const phase = Math.min( 1, Math.max( 0, ( now - start ) / ( end - start ) ) );
  return { start, end, minutes, daytime, phase, x: 180 - 156 * Math.cos( Math.PI * phase ), y: 110 - 85 * Math.sin( Math.PI * phase ) };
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
  const solarState = isDay ? 'Daylight' : isNight ? 'Nighttime' : 'Solar data unavailable';
  const elapsed = daylight ? Math.floor( daylight.phase * 100 ) : null;

  return (
    <section className="vl-clock-group" aria-label="Climate Clock">
      <div className="vl-clock">
        <div className={ 'vl-clock-stage' + ( isNight ? ' is-night' : '' ) }>
          <div className="vl-clock-readout">
            <div className="vl-clock-location-line">
              <strong className="vl-clock-place">{ data?.placeName || 'Local time' }</strong>
              <span className={ 'vl-clock-state' + ( isDay ? ' is-day' : '' ) }>
                { isNight ? <span className="vl-clock-night-symbol" aria-hidden="true" /> : isDay ? <span className="vl-clock-day-symbol" aria-hidden="true" /> : null }
                { solarState }
              </span>
            </div>
            <time className="vl-clock-time" dateTime={ ready && now != null ? new Date( now ).toISOString() : undefined }>{ timeParts ? <>{ timeParts[1] } <span className="vl-clock-meridiem">{ timeParts[2] }</span></> : ( local || '—' ) }</time>
            <span className="vl-clock-date">{ dateText }</span>
          </div>
          <div className="vl-clock-horizon">
            <div className="vl-clock-horizon-heading">
              <span>Sunrise to sunset</span>
              { elapsed !== null && <span className="vl-clock-elapsed">{ elapsed }% elapsed</span> }
            </div>
            <svg className="vl-clock-arch" viewBox="0 0 360 136" width="100%" aria-hidden="true" focusable="false">
              { daylight && <path className="vl-clock-solar-fill" d="M24 110 A156 85 0 0 1 336 110Z" /> }
              <path className="vl-clock-track" d="M24 110 A156 85 0 0 1 336 110" fill="none" stroke="var(--public-brand-green)" strokeWidth="9" strokeLinecap="round" />
              { daylight && daylight.phase > 0 && <path className="vl-clock-progress" d={ 'M24 110 A156 85 0 0 1 ' + daylight.x + ' ' + daylight.y } fill="none" stroke="var(--public-brand-green)" strokeWidth="9" strokeLinecap="round" /> }
              <path className="vl-clock-horizon-line" d="M24 110H336" stroke="var(--public-brand-green)" strokeWidth="1" />
              <circle cx="24" cy="110" r="4" fill="var(--public-brand-green)" />
              <circle cx="336" cy="110" r="4" fill="var(--public-brand-green)" />
              { isDay && daylight && <g className="vl-clock-sun-marker" transform={ 'translate(' + daylight.x + ' ' + daylight.y + ')' }>
                <circle className="vl-clock-sun-halo" r={ CLOCK_MARKER_RADIUS } fill="var(--public-brand-lime)" />
                <circle r="11.5" fill="var(--public-brand-lime)" stroke="var(--public-brand-green)" strokeWidth="1.5" />
                <circle r="3.5" fill="var(--public-brand-green)" />
              </g> }
            </svg>
          </div>
        </div>
        <dl className="vl-clock-events">
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 21h14M7 15a5 5 0 0 1 10 0M12 9V3M9 6l3-3 3 3M3 10l2 2m16-2-2 2"/></svg>Sunrise</dt><dd>{ sunrise !== null ? format( sunrise ) : '—' }</dd></div>
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 21h14M7 15a5 5 0 0 1 10 0M12 3v6M9 6l3 3 3-3M3 10l2 2m16-2-2 2"/></svg>Sunset</dt><dd>{ sunset !== null ? format( sunset ) : '—' }</dd></div>
        </dl>
        <div className="vl-clock-countdown-line">
          <span>Next solar event</span>
          <strong className="vl-clock-countdown">{ remaining !== null ? countdown : ( isDay || isNight ? 'Unavailable' : countdown ) }</strong>
        </div>
        <dl className="vl-clock-events vl-clock-extra">
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></svg>Daylight</dt><dd>{ daylight ? Math.floor( daylight.minutes / 60 ) + 'h ' + daylight.minutes % 60 + 'm' : '—' }</dd></div>
          <div><dt>{ knownMoon && <svg className="vl-clock-moon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="var(--public-brand-green)" />{ MOON_PHASES[phase] && <path d={ MOON_PHASES[phase] } fill="var(--public-brand-lime)" transform={ phase.startsWith( 'WANING' ) || phase === 'LAST_QUARTER' ? 'translate(24 0) scale(-1 1)' : undefined } /> }<circle cx="12" cy="12" r="10" fill="none" stroke="var(--public-brand-green)" /></svg> }Moon phase</dt><dd>{ phaseLabel }</dd></div>
        </dl>
      </div>
      <style jsx>{`
        .vl-clock-group{box-sizing:border-box;width:min(100%,520px);min-width:0;margin:auto;container-type:inline-size}
        .vl-clock{box-sizing:border-box;width:100%;min-width:0;color:var(--public-heading);font-family:var(--font-sans)}
        .vl-clock-stage,.vl-clock-horizon{min-width:0}
        .vl-clock-readout{box-sizing:border-box;display:grid;gap:6px;min-width:0;max-width:100%;overflow-wrap:anywhere}
        .vl-clock-location-line{display:flex;justify-content:space-between;align-items:baseline;gap:8px 16px;flex-wrap:wrap;min-width:0}
        .vl-clock-place{font-size:clamp(14px,4cqw,19px);font-weight:600;color:var(--public-brand-green);max-width:100%;overflow-wrap:anywhere}
        .vl-clock-state{display:inline-flex;align-items:center;gap:6px;font-size:clamp(11px,3cqw,13px);line-height:1.4;color:var(--public-muted);max-width:100%;overflow-wrap:anywhere}
        .vl-clock-state.is-day{color:var(--public-brand-green);font-weight:600}
        .vl-clock-day-symbol{width:10px;height:10px;flex:none;border:1px solid var(--public-brand-green);border-radius:50%;background:var(--public-brand-lime)}
        .vl-clock-night-symbol{width:13px;height:13px;flex:none;border-radius:50%;box-shadow:inset 4px -2px 0 var(--public-brand-green)}
        .vl-clock-time{display:block;min-width:0;max-width:100%;font-size:clamp(32px,15cqw,68px);font-weight:var(--public-section-weight);line-height:1;letter-spacing:-.055em;font-variant-numeric:tabular-nums;color:var(--public-brand-green);overflow-wrap:anywhere}
        .vl-clock-meridiem{font-size:.32em;letter-spacing:0;font-weight:600;white-space:nowrap}
        .vl-clock-date{font-size:clamp(12px,3.2cqw,15px);line-height:1.4;color:var(--public-muted)}
        .vl-clock-horizon{margin-top:clamp(14px,4cqw,22px)}
        .vl-clock-horizon-heading{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;font-size:var(--public-meta-size);line-height:1.4;color:var(--public-muted)}
        .vl-clock-elapsed{font-weight:600;color:var(--public-brand-green);font-variant-numeric:tabular-nums}
        .vl-clock-arch{display:block;width:100%;height:auto;margin:0;overflow:hidden}
        .vl-clock-track{opacity:.14}
        .vl-clock-solar-fill{fill:var(--public-brand-lime);opacity:.18}
        .vl-clock-horizon-line{opacity:.35}
        .vl-clock-sun-halo{opacity:.32}
        .is-night .vl-clock-solar-fill{fill:var(--public-brand-green);opacity:.06}
        .is-night .vl-clock-progress{opacity:.38}
        .vl-clock-events{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0;padding-inline:6.666667%}
        .vl-clock-events>div{min-width:0;overflow-wrap:anywhere}
        .vl-clock-events>div:last-child{text-align:end}
        .vl-clock-events dt{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--public-muted);font-size:var(--public-meta-size);line-height:1.4}
        .vl-clock-events>div:last-child dt{justify-content:flex-end}
        .vl-clock-events dd{margin:3px 0 0;color:var(--public-brand-green);font-size:clamp(15px,4.7cqw,22px);font-weight:600;font-variant-numeric:tabular-nums;line-height:1.4;overflow-wrap:anywhere}
        .vl-clock-event-icon,.vl-clock-moon{width:18px;height:18px;flex:none;color:var(--public-brand-green)}
        .vl-clock-event-icon{fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
        .vl-clock-countdown-line{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;margin-top:16px;padding:12px 0;border-top:1px solid var(--public-hairline);color:var(--public-muted);font-size:var(--public-meta-size);line-height:1.4;overflow-wrap:anywhere}
        .vl-clock-countdown{color:var(--public-brand-green);font-size:clamp(13px,3.8cqw,17px);font-weight:600;max-width:100%;font-variant-numeric:tabular-nums}
        .vl-clock-extra{border-top:1px solid var(--public-hairline);padding:12px 0 0}
        .vl-clock-extra dd{font-size:clamp(13px,3.7cqw,17px)}
        @container(max-width:319px){.vl-clock-events{padding-inline:0;gap:8px}.vl-clock-location-line{gap:4px 8px}.vl-clock-countdown-line{margin-top:12px}}
        @container(max-width:180px){.vl-clock-events{grid-template-columns:minmax(0,1fr)}.vl-clock-events>div:last-child{text-align:start}.vl-clock-events>div:last-child dt{justify-content:flex-start}}
        @media(forced-colors:active){.vl-clock-arch,.vl-clock-moon{forced-color-adjust:none}.vl-clock-night-symbol{border:1px solid CanvasText}}
      `}</style>
    </section>
  );
}
