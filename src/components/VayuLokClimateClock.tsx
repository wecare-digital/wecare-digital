import React from 'react';
import type { ClimateClockSnapshot } from './VayuLokLive.types';
import { formatLocationClock, formatLocationDate, moonPhaseLabel } from './VayuLokLive.helpers';
import VayuLokAttribution from './VayuLokAttribution';

export function daylightPosition( now: number, sunrise?: string, sunset?: string ) {
  const start = sunrise ? Date.parse( sunrise ) : NaN;
  const end = sunset ? Date.parse( sunset ) : NaN;
  if ( !Number.isFinite( start ) || !Number.isFinite( end ) || end <= start || end - start > 86400000 ) return null;
  const minutes = Math.round( ( end - start ) / 60000 );
  const daytime = now >= start && now <= end;
  const phase = Math.min( 1, Math.max( 0, ( now - start ) / ( end - start ) ) );
  return { start, end, minutes, daytime, x: 150 - 118 * Math.cos( Math.PI * phase ), y: 138 - 106 * Math.sin( Math.PI * phase ) };
}

/** The selected place's returned daily forecast supplies the sun events; no extra API call. */
export default function VayuLokClimateClock( { data }: { data: ClimateClockSnapshot | null } ) {
  const now = data?.now;
  const zone = data?.timeZoneId;
  const ready = now != null && Number.isFinite( now ) && Boolean( zone );
  const daylight = ready ? daylightPosition( now as number, data?.sunrise, data?.sunset ) : null;
  const local = ready ? formatLocationClock( now as number, zone as string ) : '';
  const format = ( time: number ) => formatLocationClock( time, zone as string );
  const date = ready ? formatLocationDate( now as number, zone as string ) : '';
  const dateText = ready ? date + ( data?.zoneLabel ? ' · ' + data.zoneLabel : '' ) : 'Local time unavailable';
  const nextRise = data?.nextSunrise ? Date.parse( data.nextSunrise ) : NaN;
  const nextEvent = daylight && now != null ? ( now < daylight.start ? daylight.start : daylight.daytime ? daylight.end : nextRise ) : NaN;
  const remaining = now != null && Number.isFinite( nextEvent ) && nextEvent >= now ? Math.ceil( ( nextEvent - now ) / 60000 ) : null;
  const countdown = remaining == null ? ( daylight ? ( daylight.daytime ? 'Daylight' : 'Nighttime' ) : '—' ) : Math.floor( remaining / 60 ) + 'h ' + remaining % 60 + 'm until ' + ( daylight?.daytime ? 'sunset' : 'sunrise' );
  return (
    <section className="vl-clock-group" aria-label="Climate Clock">
      <div className="vl-clock">
        { data?.placeName && <div className="vl-clock-head"><strong>{ data.placeName }</strong></div> }
        <svg viewBox="0 0 300 172" width="100%" aria-hidden="true" focusable="false">
          <path d="M32 138 A118 106 0 0 1 268 138Z" fill="var(--public-brand-lime)" opacity=".20" />
          <path d="M32 138 A118 106 0 0 1 268 138" stroke="var(--public-brand-green)" strokeOpacity=".4" fill="none" strokeDasharray="3 4" />
          <path d="M32 138H268" stroke="var(--public-brand-green)" strokeOpacity=".35" />
          <circle cx="32" cy="138" r="3" fill="var(--public-brand-green)" /><circle cx="268" cy="138" r="3" fill="var(--public-brand-green)" />
          { daylight?.daytime && <g transform={ 'translate(' + daylight.x + ' ' + daylight.y + ')' }>
            <circle r="12" fill="var(--public-brand-lime)" stroke="var(--public-brand-green)" />
            <path d="M0 -17V-21M0 17V21M-17 0H-21M17 0H21M-12 -12L-15 -15M12 12L15 15M-12 12L-15 15M12 -12L15 -15" stroke="var(--public-brand-green)" strokeLinecap="round" fill="none" />
          </g> }
          { daylight && !daylight.daytime && <g transform="translate(150 30)"><circle r="12" fill="var(--public-brand-green)" /><circle cx="6" cy="-5" r="11" fill="var(--public-bg)" /></g> }
          <text x="150" y="85" textAnchor="middle" className="vl-clock-time" fill="var(--public-brand-green)">{ local || '—' }</text>
          <text x="150" y="103" textAnchor="middle" className="vl-clock-date" fill="var(--public-muted)" textLength={ dateText.length > 35 ? 250 : undefined } lengthAdjust="spacingAndGlyphs">{ dateText }</text>
          <text x="150" y="122" textAnchor="middle" className="vl-clock-countdown" fill="var(--public-brand-green)">{ countdown }</text>
        </svg>
        <dl className="vl-clock-events"><div><dt>Sunrise</dt><dd>{ daylight ? format( daylight.start ) : '—' }</dd></div><div><dt>Sunset</dt><dd>{ daylight ? format( daylight.end ) : '—' }</dd></div></dl>
        <dl className="vl-clock-events vl-clock-extra"><div><dt>Daylight</dt><dd>{ daylight ? Math.floor( daylight.minutes / 60 ) + 'h ' + daylight.minutes % 60 + 'm' : '—' }</dd></div><div><dt>Moon phase</dt><dd>{ moonPhaseLabel( data?.moonPhase ) || '—' }</dd></div></dl>
        <span className="vl-clock-sr">{ local ? 'Local time ' + local + ' ' + date + ' ' + ( data?.zoneLabel || '' ) : 'Local time unavailable' }. { countdown }. { daylight ? Math.floor( daylight.minutes / 60 ) + ' hours ' + daylight.minutes % 60 + ' minutes of daylight.' : 'Daylight unavailable.' }</span>
      </div>
      { ( daylight || data?.moonPhase ) && <VayuLokAttribution type="weather" regionCode={ data?.regionCode } /> }
      <style jsx>{`
        .vl-clock-group{box-sizing:border-box;width:min(100%,440px);min-width:0;margin:auto}
        .vl-clock{box-sizing:border-box;width:100%;padding:var(--public-card-padding);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:var(--public-bg);color:var(--public-heading);font-family:var(--font-sans)}
        .vl-clock-head{min-width:0}
        .vl-clock-head strong{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);overflow-wrap:anywhere}
        .vl-clock-events dt{color:var(--public-muted);font-size:var(--public-meta-size);line-height:1.4}
        .vl-clock svg{display:block;width:100%;max-width:360px;height:auto;margin:12px auto 4px}
        .vl-clock-time{font-family:var(--font-sans);font-size:var(--public-section-size);font-weight:var(--public-section-weight);letter-spacing:var(--public-section-tracking);font-variant-numeric:tabular-nums}
        .vl-clock-date{font-size:var(--public-meta-size);font-weight:400}
        .vl-clock-countdown{font-size:var(--public-meta-size);font-weight:600}
        @media(max-width:767px){.vl-clock{padding:var(--public-card-padding-mobile)}.vl-clock-head strong{font-size:var(--public-mobile-card-size)}.vl-clock-time{font-size:var(--public-mobile-section-size)}}
        .vl-clock-events{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0}
        .vl-clock-events div:last-child{text-align:end}
        .vl-clock-events dd{margin:2px 0 0;color:var(--public-brand-green);font-size:var(--public-data-size);font-weight:600;font-variant-numeric:tabular-nums}
        .vl-clock-extra{border-top:1px solid var(--public-hairline);margin-top:12px;padding-top:12px}
        .vl-clock-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
        @media(max-width:350px){.vl-clock{padding:var(--public-card-padding-reflow)}.vl-clock-events{gap:8px}}
        .vl-clock,.vl-clock-head>*,.vl-clock-events>div{min-width:0;max-width:100%;overflow-wrap:anywhere}
        .vl-clock-events dd{white-space:normal;line-height:1.4;overflow-wrap:anywhere}

      `}</style>
    </section>
  );
}
