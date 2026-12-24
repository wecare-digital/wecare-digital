import React from 'react';
import { PublicProgressIndicator } from './PublicProgress';
import type { ClimateClockSnapshot } from './NanoClimateLive.types';
import { formatLocationClock, formatLocationDate, moonPhaseLabel, locationDateTimeInput } from './NanoClimateLive.helpers';

// The diagram represents elapsed daylight, not astronomical solar elevation.
// The protected text rectangle is separated from the entire marker trajectory.
export const CLOCK_VIEW = { width: 400, height: 200 } as const;
// Include the visible halo in the full protected marker radius.
export const CLOCK_SAFE = { x: 100, y: 84, width: 200, height: 94 } as const;
export const CLOCK_MARKER_RADIUS = 12;

export function daylightPosition( now: number, sunrise?: string, sunset?: string ) {
  const start = sunrise ? Date.parse( sunrise ) : NaN;
  const end = sunset ? Date.parse( sunset ) : NaN;
  if ( !Number.isFinite( now ) || !Number.isFinite( start ) || !Number.isFinite( end ) || end <= start || end - start > 86400000 ) return null;
  const minutes = Math.round( ( end - start ) / 60000 );
  const daytime = now >= start && now <= end;
  const phase = Math.min( 1, Math.max( 0, ( now - start ) / ( end - start ) ) );
  return { start, end, minutes, daytime, phase, x: 200 - 180 * Math.cos( Math.PI * phase ), y: 180 - 165 * Math.sin( Math.PI * phase ) };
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
export default function NanoClimateClimateClock( { data }: { data: ClimateClockSnapshot | null } ) {
  const now = data?.now;
  const zone = data?.timeZoneId;
  // An invalid timezone must not silently present UTC as the selected local time.
  const ready = now != null && Number.isFinite( now ) && Boolean( zone && locationDateTimeInput( now, zone ) );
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
  // Only show reported lunar events for the selected local civil date.
  const lunarEvents = ready ? [
    { label: 'Moonrise', time: data?.moonrise ? Date.parse( data.moonrise ) : NaN },
    { label: 'Moonset', time: data?.moonset ? Date.parse( data.moonset ) : NaN },
  ].filter( event => Number.isFinite( event.time ) && locationDateTimeInput( event.time, zone as string ).slice( 0, 10 ) === locationDateTimeInput( now as number, zone as string ).slice( 0, 10 ) ) : [];
  return (
    <section className="vl-clock-group" aria-label="Climate Clock">
      <div className={ "vl-clock" + ( isNight ? " is-night" : "" ) }>
        <div className="vl-clock-top"><div className="vl-clock-city">{ data?.placeName || 'Selected location' }{ data?.zoneLabel && <span>{ data.zoneLabel }</span> }</div><span className="vl-clock-state">{ ready && <i aria-hidden="true" /> }Local time</span></div>
        <div className="vl-clock-readout">
            <time className="vl-clock-time" dateTime={ ready && now != null ? new Date( now ).toISOString() : undefined }>{ timeParts ? <>{ timeParts[1] } <span className="vl-clock-meridiem">{ timeParts[2] }</span></> : ( local || '—' ) }</time>
            <span className="vl-clock-date">{ dateText }</span>
            <span className="vl-clock-countdown">{ countdown }</span>
          </div>
        <div className="vl-clock-stage">
          <div className="nc-v13-solar-graphic"><svg className="vl-clock-arch" viewBox="0 0 400 200" width="100%" aria-hidden="true" focusable="false">
            <path className="vl-clock-track" d="M20 180 A180 165 0 0 1 380 180" fill="none" stroke="#b1b9a8" strokeWidth="3" strokeDasharray="2 6" strokeLinecap="round" />
            { isDay && daylight && daylight.phase > 0 && <path className="vl-clock-progress" d={ 'M20 180 A180 165 0 0 1 ' + daylight.x + ' ' + daylight.y } fill="none" stroke="#b6dc49" strokeWidth="6" strokeLinecap="round" /> }
            <path d="M20 180H380" stroke="#c7d0b6" strokeWidth="2" />
            <g fill="none" stroke="#aec79b" strokeWidth="1.3" opacity=".72"><path d="M13 180Q12 162 3 151M13 180Q24 161 22 149M3 151Q15 150 12 162Q2 164 3 151ZM22 149Q13 155 17 168Q25 160 22 149ZM387 180Q388 162 397 151M387 180Q376 161 378 149M397 151Q385 150 388 162Q398 164 397 151ZM378 149Q387 155 383 168Q375 160 378 149Z"/></g>
            <circle cx="20" cy="180" r="5" fill="#8eb544" /><circle cx="380" cy="180" r="5" fill="#27352c" />
            <rect className="vl-clock-safe-zone" x={ CLOCK_SAFE.x } y={ CLOCK_SAFE.y } width={ CLOCK_SAFE.width } height={ CLOCK_SAFE.height } fill="none" stroke="none" />
            { isDay && daylight && <g className="vl-clock-sun-marker" transform={ 'translate(' + daylight.x + ' ' + daylight.y + ')' }>
              <circle className="vl-clock-sun-halo" r={ CLOCK_MARKER_RADIUS } fill="var(--public-brand-lime)" />
              <circle r="11" fill="#fff" stroke="#33423b" strokeWidth="2" />
              <circle r="7" fill="#d1f470" />
            </g> }
            { isNight && <g className="vl-clock-night-symbol" transform="translate(200 15)">
              {/* Fixed night symbol, never a lunar position. */}
              <path d="M5 -11A12 12 0 1 0 11 7A10 10 0 0 1 5 -11Z" fill="var(--public-brand-green)" />
            </g> }
          </svg></div>
                  <dl className="vl-clock-events nc-v13-solar-events">
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 21h14M7 15a5 5 0 0 1 10 0M12 9V3M9 6l3-3 3 3M3 10l2 2m16-2-2 2"/></svg>Sunrise</dt><dd>{ sunrise !== null ? format( sunrise ) : '—' }</dd></div>
          <div><dt><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18M5 21h14M7 15a5 5 0 0 1 10 0M12 3v6M9 6l3 3 3-3M3 10l2 2m16-2-2 2"/></svg>Sunset</dt><dd>{ sunset !== null ? format( sunset ) : '—' }</dd></div>
        </dl>

          <div className="nc-v13-solar-duration"><svg className="vl-clock-event-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></svg><span>Daylight</span><b>{ daylight ? Math.floor( daylight.minutes / 60 ) + 'h ' + daylight.minutes % 60 + 'm' : '—' }</b></div>
        </div>
        <dl className="vl-clock-events vl-clock-extra"><div><dt>{ knownMoon && <svg className="vl-clock-moon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="var(--public-brand-green)" />{ MOON_PHASES[phase] && <path d={ MOON_PHASES[phase] } fill="var(--public-brand-lime)" transform={ phase.startsWith( 'WANING' ) || phase === 'LAST_QUARTER' ? 'translate(24 0) scale(-1 1)' : undefined } /> }<circle cx="12" cy="12" r="10" fill="none" stroke="var(--public-brand-green)" /></svg> }Moon phase</dt><dd>{ phaseLabel }</dd></div>
          <div className="nc-v13-day-progress"><dt>Daylight progress</dt><dd><span className="nc-v13-day-progress-track"><PublicProgressIndicator value={ daylight ? daylight.phase * 100 : null } /></span><b>{ daylight ? Math.round( daylight.phase * 100 ) + '%' : '—' }</b></dd></div>
        </dl>
        { lunarEvents.length > 0 && <dl className="vl-clock-events nc-v14-lunar-events">{ lunarEvents.map( event => <div key={ event.label }><dt>{ event.label }</dt><dd><time dateTime={ new Date( event.time ).toISOString() }>{ format( event.time ) }</time></dd></div> ) }</dl> }
      </div>
      <style jsx>{`
        .vl-clock-group{width:100%;min-width:0;display:flex;justify-content:center;align-items:stretch;color:#25302d;font-family:var(--font-sans)}
        .vl-clock{position:relative;isolation:isolate;overflow:hidden;width:100%;min-width:0;box-sizing:border-box;padding:24px 30px 25px;background:linear-gradient(125deg,#f1f5e0,#f9f9ed 65%,#f2f6de);border:1px solid #edf0df;border-radius:var(--public-feature-radius);container-type:inline-size;text-align:start}
        .vl-clock:after{content:"";position:absolute;inset-inline-end:-20px;top:-15px;width:145px;height:133px;z-index:-1;opacity:.55;transform:rotate(-18deg);pointer-events:none;background:no-repeat center/contain url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 140 140'%3E%3Cpath d='M130 0Q70 53 40 140M104 30L53 15M82 55L131 64M61 88L20 60' stroke='%2399b76b' stroke-width='2' fill='none'/%3E%3Cg fill='%23a8bf77'%3E%3Cpath d='M104 30Q79 1 53 15Q77 35 104 30Z'/%3E%3Cpath d='M130 4Q106 0 103 28Q125 22 130 4Z'/%3E%3Cpath d='M82 55Q110 35 131 64Q105 76 82 55Z'/%3E%3Cpath d='M61 88Q26 91 20 60Q49 57 61 88Z'/%3E%3Cpath d='M48 118Q76 83 91 105Q84 127 48 118Z'/%3E%3C/g%3E%3C/svg%3E")}
        .vl-clock-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;color:#101d20}
        .vl-clock-city{font-size:17px;font-weight:650;line-height:1.35;min-width:0;overflow-wrap:break-word}
        .vl-clock-city span{font-size:max(14px,var(--public-phone-text-floor));font-weight:400;white-space:nowrap;margin-inline-start:6px}
        .vl-clock-state{font-size:max(13px,var(--public-phone-text-floor));font-weight:500;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
        .vl-clock-state i{width:8px;height:8px;border-radius:50%;background:#9ec32f;flex:none}
        .vl-clock-readout{display:flex;flex-direction:column;align-items:flex-start;gap:3px;margin-top:6px;min-width:0;color:#25302d}
        .vl-clock-time{font-size:clamp(44px,5vw,62px);line-height:1.06;letter-spacing:-.055em;font-weight:700;color:#101d20;white-space:nowrap;font-variant-numeric:tabular-nums}
        .vl-clock-meridiem{font-size:19px;font-weight:600;letter-spacing:0;white-space:nowrap}
        .vl-clock-date{font-size:16px;line-height:1.4;overflow-wrap:break-word}
        .vl-clock-countdown{font-size:max(13px,var(--public-phone-text-floor));line-height:1.4;color:#536259}
        .vl-clock-stage{position:relative;min-width:0;margin-top:0}
        .nc-v13-solar-graphic{padding:0 13%;min-width:0}
        .vl-clock-arch{display:block;width:100%;height:auto;max-height:205px;overflow:visible}
        .vl-clock-events{margin:0;display:flex;justify-content:space-between;gap:8px;min-width:0}
        .nc-v13-solar-events{position:absolute;bottom:8%;left:0;right:0;pointer-events:none}
        .vl-clock-events>div{min-width:0;display:flex;flex-direction:column;gap:2px}
        .vl-clock-events dt{display:flex;align-items:center;gap:5px;font-size:max(13px,var(--public-phone-text-floor));line-height:1.3;font-weight:400;color:#25302d}
        .vl-clock-events dd{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.3;color:#101d20;margin:0;overflow-wrap:break-word}
        .nc-v13-solar-events>div{align-items:center;text-align:center}.nc-v13-solar-events dt{flex-direction:column}.nc-v13-solar-events dd{white-space:nowrap}
        .vl-clock-event-icon,.vl-clock-moon{width:25px;height:25px;flex:none;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
        .nc-v13-solar-duration{position:absolute;left:50%;bottom:9%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;font-size:max(14px,var(--public-phone-text-floor));white-space:nowrap;gap:1px}
        .nc-v13-solar-duration .vl-clock-event-icon{width:36px;height:36px;color:#40584a;margin-bottom:5px;stroke-width:1.4}
        .nc-v13-solar-duration b{font-size:23px;font-weight:700;color:#101d20}
        .vl-clock-extra{display:grid;grid-template-columns:1fr 1.18fr;gap:15px;border-top:1px solid #dce5cb;margin:9px 0 0;padding:17px 0 0;align-items:center}
        .vl-clock-extra dd{font-size:16px;font-weight:600}
        .nc-v13-day-progress{border-inline-start:1px solid #d3dfba;padding-inline-start:17px}
        .nc-v13-day-progress dt{justify-content:flex-end}
        .nc-v13-day-progress dd{display:flex;align-items:center;gap:13px;white-space:nowrap}
        .nc-v13-day-progress-track{display:block;flex:1;min-width:24px}
        .nc-v14-lunar-events{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr));gap:10px 16px;border-top:1px solid #dce5cb;margin-top:12px;padding-top:12px}.nc-v14-lunar-events dd{font-size:16px;font-variant-numeric:tabular-nums}.nc-v14-lunar-events dt{font-size:max(13px,var(--public-phone-text-floor))}
        .vl-clock-sun-halo{opacity:.35}
        @media(max-width:1120px){.vl-clock{padding:19px 21px}.vl-clock-time{font-size:47px}.nc-v13-solar-duration b{font-size:19px}.nc-v13-solar-duration .vl-clock-event-icon{width:27px;height:27px}.nc-v13-solar-events dd{font-size:max(14px,var(--public-phone-text-floor))}.vl-clock-extra dd{font-size:max(13px,var(--public-phone-text-floor))}}
        @media(max-width:900px){.vl-clock{padding:18px}.vl-clock-time{font-size:42px}.vl-clock-city{font-size:max(15px,var(--public-phone-text-floor))}.vl-clock-state{font-size:max(12px,var(--public-phone-text-floor))}.vl-clock-extra{gap:8px}.nc-v13-day-progress{padding-inline-start:10px}}
        @media(max-width:640px){.vl-clock{padding:19px}.vl-clock-time{font-size:48px}.vl-clock-date{font-size:max(14px,var(--public-phone-text-floor))}.vl-clock-countdown{font-size:max(12px,var(--public-phone-text-floor))}.vl-clock-arch{max-height:175px}.vl-clock-extra{margin-top:10px;padding-top:12px}.nc-v13-day-progress dd{gap:8px}}
        @container(max-width:280px){.nc-v13-solar-events{position:static;margin-top:3px}.nc-v13-solar-duration{bottom:35%;font-size:max(12px,var(--public-phone-text-floor))}.nc-v13-solar-duration b{font-size:16px}.nc-v13-solar-duration .vl-clock-event-icon{width:23px;height:23px;margin:0}.vl-clock-extra{grid-template-columns:1fr;gap:10px}.nc-v13-day-progress{border-inline-start:0;border-top:1px solid #dce5cb;padding:10px 0 0}.vl-clock-time{font-size:42px}}
        @media(forced-colors:active){.vl-clock-arch{forced-color-adjust:none}}
      `}</style>
    </section>
  );
}
