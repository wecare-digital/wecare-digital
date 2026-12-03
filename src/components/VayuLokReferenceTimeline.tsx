import React, { useEffect, useRef, useState } from 'react';
import PublicSearchDropdown from './PublicSearchDropdown';
import VayuLokForecastRail from './VayuLokForecastRail';
import VayuLokTimeSlider from './VayuLokTimeSlider';
import { summarizeTimelineValues } from './VayuLokLive.helpers';

export type ReferenceMetric = { key: string; label: string; unit?: string; searchText?: string };
export type ReferenceDetail = { label: string; value: string };
export type ReferenceCard = { id: number | string; heading: string; date?: string; value: string; icon?: React.ReactNode; note?: string; progress?: { offset: number; width: number } };
type PeriodOption<T extends number | string> = { key: T; label: string };
const finite = ( n: unknown ): n is number => typeof n === 'number' && Number.isFinite( n );

export function ReferencePeriods<T extends number | string>( { options, value, onChange, label = 'Period' }: {
  options: readonly PeriodOption<T>[]; value: T; onChange: ( value: T ) => void; label?: string;
} ) {
  return <div className="nc-v10-segment" role="group" aria-label={ label }>{ options.map( option => <button key={ option.key } type="button" aria-pressed={ option.key === value } onClick={ () => onChange( option.key ) }>{ option.label }</button> ) }</div>;
}

export function ReferenceControlRow( { period, metrics, metricKey, onMetricChange }: {
  period: React.ReactNode; metrics: ReferenceMetric[]; metricKey?: string; onMetricChange: ( key: string ) => void;
} ) {
  const selectedMetric = metrics.find( item => item.key === metricKey ) ?? metrics[0];
  return <div className="nc-v10-control-row">
    <div><span className="nc-v10-field-label">Period</span>{ period }</div>
    <div><span className="nc-v10-field-label">Measurement</span>{ selectedMetric ? <PublicSearchDropdown label="Measurement" searchPlaceholder="Search measurements" options={ metrics } value={ selectedMetric.key } onChange={ onMetricChange } /> : <span className="nc-v13-measure-pending" role="status">No measurements loaded</span> }</div>
  </div>;
}
export function ReferenceDetails( { details }: { details: ReferenceDetail[] } ) {
  return details.length ? <dl className="nc-v10-detail-grid">{ details.map( ( detail, i ) => <div key={ detail.label + ':' + i }><dt>{ detail.label }</dt><dd data-wc-no-translate="true">{ detail.value }</dd></div> ) }</dl> : <p role="status">No readings reported.</p>;
}
export function AirForecastIcon() {
  return <svg className="nc-v10-weather-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h12a3 3 0 1 0-3-3M2 12h17a3 3 0 1 1-3 3M4 16h7a3 3 0 1 1-3 3"/></svg>;
}
/** Outline symbols for recognized provider conditions; preserve the provider icon for other conditions. */
export function WeatherForecastIcon( { condition, isDay, fallback }: { condition?: string; isDay?: boolean; fallback?: React.ReactNode } ) {
  const c = condition?.toLowerCase() || '';
  let glyph: React.ReactNode;
  if ( /thunder|snow|sleet|freez|hail|fog|mist|haze|dust|ice|smoke/.test( c ) ) return <>{ fallback || <span className="nc-v10-icon-spacer" aria-hidden="true" /> }</>;
  if ( /rain|drizzle|shower/.test( c ) ) glyph = <path d="M6 15h12a4 4 0 0 0 0-8A6 6 0 0 0 7 6a4.5 4.5 0 1 0-1 9ZM7 18l-1 3m6-3-1 3m6-3-1 3"/>;
  else if ( /partly|periodic|mostly sunny/.test( c ) && isDay === true ) glyph = <><path d="M6 12a5 5 0 1 1 7-6M7 1v2M1 8h2M2 3l2 2M13 2l-1 2"/><path d="M7 21h12a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 1 0-1 9Z"/></>;
  else if ( /cloud|overcast|partly|periodic|mostly sunny/.test( c ) ) glyph = isDay === false ? <><path d="M18 10A7 7 0 0 1 9 2a7 7 0 0 0-2 9"/><path d="M7 21h12a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 1 0-1 9Z"/></> : <path d="M6 18a4 4 0 0 1-1-7.9A6 6 0 0 1 16.7 9 4.6 4.6 0 1 1 18 18Z"/>;
  else if ( /sunny|clear/.test( c ) && isDay !== undefined ) glyph = isDay ? <><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/></> : <path d="M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5Z"/>;
  else return <>{ fallback || <span className="nc-v10-icon-spacer" aria-hidden="true" /> }</>;
  return <svg className="nc-v10-weather-icon" viewBox="0 0 24 24" aria-hidden="true">{ glyph }</svg>;
}
export function ReferenceForecast( { daily = false, period, metrics, metricKey, onMetricChange, cards, index, onSelect, detailTitle, detailSubtitle, details, detailActions, label }: {
  daily?: boolean; period: React.ReactNode; metrics: ReferenceMetric[]; metricKey?: string; onMetricChange: ( key: string ) => void; cards: ReferenceCard[]; index: number; onSelect: ( i: number ) => void; detailTitle: string; detailSubtitle?: string; details: ReferenceDetail[]; detailActions?: React.ReactNode; label: string;
} ) {
  const chosen = cards[index] ?? cards[0];
  const condition = chosen?.note || metrics.find( metric => metric.key === metricKey )?.label;
  return <div className="nc-v10-timeline nc-v10-forecast" data-forecast-kind={ daily ? 'daily' : 'hourly' }>
    <ReferenceControlRow period={ period } metrics={ metrics } metricKey={ metricKey } onMetricChange={ onMetricChange } />
    { cards.length > 0 ? <>
      <div className="nc-v13-forecast-layout">
        <article className="nc-v13-selected-forecast"><div className="nc-v13-small-heading"><AirForecastIcon />Selected forecast</div><strong data-wc-no-translate="true">{ chosen?.value }</strong><p>{ detailTitle }</p>{ condition && <span className="nc-v13-forecast-category">{ condition }</span> }{ detailActions }</article>
        <div className="nc-v13-forecast-rail-card"><VayuLokForecastRail label={ label } selected={ index }>
        <div className="nc-v10-forecast-cards">{ cards.map( ( card, i ) => <button type="button" key={ card.id } aria-pressed={ i === index } aria-label={ [ card.date, card.heading, card.value, card.note ].filter( Boolean ).join( ', ' ) } onClick={ () => onSelect( i ) }>
          <span className="nc-v13-forecast-date">{ card.date ? <>{ card.date }<span className="nc-v13-forecast-time">{ card.heading }</span></> : card.heading }</span>
          { card.icon || <span className="nc-v10-icon-spacer" aria-hidden="true" /> }
          <strong data-wc-no-translate="true">{ card.value }</strong>
          <small className="nc-v13-forecast-note">{ card.note || '\u00a0' }</small>
          { card.progress ? <span className="nc-v10-card-progress" aria-hidden="true"><i style={ { marginInlineStart: Math.max( 0, Math.min( 100, card.progress.offset ) ) + '%', width: Math.max( 0, Math.min( 100 - card.progress.offset, card.progress.width ) ) + '%' } } /></span> : <span className="nc-v10-card-progress nc-v13-no-progress" aria-hidden="true" /> }
        </button> ) }</div>
      </VayuLokForecastRail></div></div>
      <details className="nc-v13-forecast-more"><summary>Forecast measurements</summary><div className="nc-v10-forecast-detail">
        <div className="nc-v10-detail-heading"><h3>{ detailTitle }</h3></div>
        { detailSubtitle && <p className="nc-v10-support">{ detailSubtitle }</p> }
        <ReferenceDetails details={ details } />
      </div></details>
    </> : <p role="status">Forecast unavailable.</p> }
  </div>;
}

export type ReferenceHistoryRow = { time: number; value: number | null };
/** Real timestamps and reported values only. Do not join across absent hours or a direction wrap. */
export function referenceHistorySeries( rows: ReferenceHistoryRow[], width: number, circular = false, amount = false ) {
  const valid = rows.filter( row => finite( row.time ) && finite( row.value ) );
  const values = valid.map( row => row.value as number );
  const min = values.length ? Math.min( ...values ) : 0, max = values.length ? Math.max( ...values ) : 0;
  const span = Math.max( max - min, 1 );
  const low = circular || amount ? 0 : min >= 0 ? Math.max( 0, min - span * .12 ) : min - span * .12;
  const high = circular ? 360 : Math.max( low + span * .12, max + span * .12 );
  const l = width < 360 ? 52 : 65, r = width - 12, top = 15, bottom = 200;
  const start = rows[0]?.time ?? 0, end = rows[rows.length - 1]?.time ?? start;
  const xAt = ( t: number ) => end === start ? ( l + r ) / 2 : l + ( r - l ) * ( t - start ) / ( end - start );
  const yAt = ( n: number ) => bottom - ( bottom - top ) * ( n - low ) / ( high - low );
  let prev: ReferenceHistoryRow | null = null, path = '';
  const points = rows.map( row => {
    if ( !finite( row.time ) || !finite( row.value ) ) { prev = null; return null; }
    const connect = prev !== null && finite( prev.value ) && row.time > prev.time && row.time - prev.time <= 5400000 && !( circular && Math.abs( row.value - prev.value ) > 180 );
    const p = { x: xAt( row.time ), y: yAt( row.value ), value: row.value };
    path += ( connect ? ' L ' : ' M ' ) + p.x.toFixed( 2 ) + ' ' + p.y.toFixed( 2 );
    prev = row;
    return p;
  } );
  return { points, path: path.trim(), low, high, min, max, l, r, top, bottom, start, end, xAt, yAt, count: values.length };
}
export function ReferenceHistory( { period, metrics, metricKey, onMetricChange, rows, index, onSelect, formatTime, formatValue, formatDelta = formatValue, circular = false, amount = false }: {
  period: React.ReactNode; metrics: ReferenceMetric[]; metricKey?: string; onMetricChange: ( key: string ) => void; rows: ReferenceHistoryRow[]; index: number; onSelect: ( index: number ) => void; formatTime: ( t: number ) => string; formatValue: ( n: number | null, withUnit?: boolean ) => string; formatDelta?: ( n: number ) => string; circular?: boolean; amount?: boolean;
} ) {
  const host = useRef<SVGSVGElement>( null );
  const [ width, setWidth ] = useState( 680 );
  useEffect( () => {
    const node = host.current;
    if ( !node || typeof ResizeObserver === 'undefined' ) return;
    const measure = () => setWidth( Math.max( 220, Math.round( node.getBoundingClientRect().width ) ) );
    measure();
    const observer = new ResizeObserver( measure );
    observer.observe( node );
    return () => observer.disconnect();
  }, [ rows.length ] );
  const series = referenceHistorySeries( rows, width, circular, amount );
  const summary = summarizeTimelineValues( rows.map( row => row.value ) );
  const safeIndex = Math.max( 0, Math.min( rows.length - 1, index ) );
  const selected = rows[safeIndex];
  const previous = rows[safeIndex - 1];
  const delta = !circular && selected && previous && finite( selected.value ) && finite( previous.value ) && selected.time > previous.time && selected.time - previous.time <= 90 * 60 * 1000 ? selected.value - previous.value : null;
  const selectPointer = ( event: React.PointerEvent<SVGSVGElement> ) => {
    if ( !rows.length ) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if ( !rect.width ) return;
    const x = ( event.clientX - rect.left ) / rect.width * width;
    const fraction = Math.max( 0, Math.min( 1, ( x - series.l ) / ( series.r - series.l ) ) );
    const target = series.start + fraction * ( series.end - series.start );
    let best = safeIndex, distance = Infinity;
    rows.forEach( ( row, i ) => { if ( finite( row.time ) && Math.abs( row.time - target ) < distance ) { distance = Math.abs( row.time - target ); best = i; } } );
    onSelect( best );
  };
  const extremes = [ { label: 'Lowest', value: series.min }, { label: 'Highest', value: series.max } ];
  const statistic = ( item: { label: string; value: number } ) => {
    const t = rows.find( row => row.value === item.value && finite( row.time ) )?.time;
    return <div key={ item.label }><dt>{ item.label }</dt><dd>{ formatValue( item.value ) }</dd>{ t !== undefined && <small>{ formatTime( t ) }</small> }</div>;
  };
  return <div className="nc-v10-timeline nc-v10-history">
    <ReferenceControlRow period={ period } metrics={ metrics } metricKey={ metricKey } onMetricChange={ onMetricChange } />
    { selected && series.count > 0 ? <div className="nc-v10-history-layout">
      <div className="nc-v10-history-chart">
        <h3 className="nc-v13-chart-title">{ metrics.find( m => m.key === metricKey )?.label || 'Measurement' } trend</h3>
        <svg ref={ host } className="nc-v10-chart-svg" viewBox={ '0 0 ' + width + ' 224' } role="img" aria-label={ 'Historical measurements. Selected ' + formatTime( selected.time ) + ', ' + formatValue( selected.value ) } onPointerDown={ selectPointer } onPointerMove={ event => { if ( event.buttons & 1 ) selectPointer( event ); } }>
          { [ 0, 1, 2, 3 ].map( i => { const y = series.top + ( series.bottom - series.top ) * i / 3; return <g key={ i }><line x1={ series.l } x2={ series.r } y1={ y } y2={ y } stroke="#dcebbf" /><text x={ series.l - 8 } y={ y + 5 } textAnchor="end" fontSize="13" fill="var(--public-brand-green)">{ formatValue( series.high - ( series.high - series.low ) * i / 3, false ) }</text></g>; } ) }
          { amount ? series.points.map( ( p, i ) => p && <rect key={ i } x={ p.x - Math.min( 5, 100 / rows.length ) } y={ p.y } width={ Math.min( 10, 200 / rows.length ) } height={ Math.max( 0, series.bottom - p.y ) } rx="1" fill={ i === safeIndex ? 'var(--public-brand-green)' : 'var(--public-brand-lime)' } /> ) : <><path d={ series.path } fill="none" stroke="var(--public-brand-green)" strokeWidth="2.5" strokeLinejoin="round" />{ series.points.map( ( p, i ) => p && <circle key={ i } cx={ p.x } cy={ p.y } r={ rows.length > 100 ? 1 : 2.5 } fill="var(--public-brand-green)" /> ) }</> }
          <line x1={ series.xAt( selected.time ) } x2={ series.xAt( selected.time ) } y1={ series.top } y2={ series.bottom } stroke="var(--public-brand-green)" strokeDasharray="4 4" />
          { series.points[safeIndex] && <circle cx={ series.points[safeIndex]!.x } cy={ series.points[safeIndex]!.y } r="6" fill="var(--public-brand-lime)" stroke="var(--public-brand-green)" strokeWidth="2" /> }
        </svg>
        <div className="nc-v10-chart-times">{ [ 0, Math.floor( ( rows.length - 1 ) / 2 ), rows.length - 1 ].map( ( i, j ) => <span key={ j }>{ formatTime( rows[i].time ) }</span> ) }</div>
        <VayuLokTimeSlider index={ safeIndex } count={ rows.length } onSelect={ onSelect } valueText={ formatTime( selected.time ) + ', ' + formatValue( selected.value ) } />
      </div>
      <article className="nc-v13-history-summary"><div className="nc-v13-small-heading">Selected reading</div><strong className="nc-v10-chart-value" data-wc-no-translate="true">{ formatValue( selected.value ) }</strong><p className="nc-v10-support">{ formatTime( selected.time ) }</p>{ delta !== null && <p className="nc-v13-history-delta">Change from previous reading <strong data-wc-no-translate="true">{ delta > 0 ? '+' : '' }{ formatDelta( delta ) }</strong></p> }<dl className="nc-v10-history-stats">
        { circular ? <div><dt>Wind direction</dt><dd>Circular data</dd></div> : <>{ extremes.map( statistic ) }{ amount && summary.total !== null ? <div><dt>Sum of reported amounts</dt><dd>{ formatValue( summary.total ) }</dd></div> : summary.mean !== null && <div><dt>Mean of reported readings</dt><dd>{ formatValue( summary.mean ) }</dd></div> }</> }
        <div><dt>Reported readings</dt><dd>{ series.count } / { rows.length }</dd></div>
      </dl></article>
    </div> : <p role="status">No historical data available for this measurement.</p> }
  </div>;
}

export function ReferenceTimelineStyles() {
  return <style jsx global>{`
    .nc-v10-timeline{min-width:0;width:100%;color:var(--public-brand-green)}
    .nc-v10-control-row{display:grid;grid-template-columns:minmax(220px,1fr) minmax(0,1.6fr);gap:18px;align-items:end;margin-bottom:16px}
    .nc-v10-control-row>div{min-width:0}
    .nc-v10-field-label{display:block;font-size:16px;line-height:1.45;font-weight:600;margin-bottom:1px;color:var(--public-brand-green)}
    .nc-v10-segment{display:inline-flex;gap:3px;flex-wrap:wrap;padding:3px;max-width:100%;background:var(--public-lime-tint);border-radius:13px}
    .nc-v10-segment button{min-height:44px;max-width:100%;padding:7px 14px;font:inherit;font-size:17px;font-weight:600;line-height:1.35;border:0;border-radius:10px;color:var(--public-brand-green);background:transparent;cursor:pointer}
    .nc-v10-segment button[aria-pressed=true]{background:var(--public-brand-lime)}
    .nc-v10-segment button:focus-visible,.nc-v10-forecast-cards button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px}
    .nc-v10-forecast-cards{display:flex;gap:9px;width:max-content;max-width:none;align-items:stretch}
    .nc-v10-forecast-cards button{flex:0 0 138px;width:138px;min-width:0;min-height:132px;padding:12px;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:7px;scroll-snap-align:start;border:0;border-radius:10px;background:var(--public-bg);color:var(--public-brand-green);text-align:start;font:inherit;cursor:pointer}
    .nc-v10-forecast-cards button[aria-pressed=true],.nc-v10-forecast-cards button:hover{background:var(--public-lime-tint)}
    .nc-v10-forecast-cards button small{font-size:14px;line-height:1.3;overflow-wrap:break-word;word-break:normal}
    .nc-v10-forecast-cards button strong{font-size:22px;font-weight:650;line-height:1.25;letter-spacing:-.02em;white-space:normal;overflow-wrap:break-word;color:var(--public-heading);font-variant-numeric:tabular-nums}
    .nc-v10-weather-icon,.nc-v10-icon-spacer{width:30px;height:30px;flex:none;object-fit:contain}
    svg.nc-v10-weather-icon{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .nc-v10-card-progress{width:100%;height:5px;border-radius:99px;overflow:hidden;background:var(--public-lime-tint)}
    .nc-v10-forecast-cards button[aria-pressed=true] .nc-v10-card-progress{background:var(--public-bg)}
    .nc-v10-card-progress i{display:block;height:100%;border-radius:99px;background:var(--public-brand-lime)}
    .nc-v10-forecast-detail{margin-top:24px}
    .nc-v10-detail-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
    .nc-v10-detail-heading h3{margin:0;font-size:22px;line-height:1.27;font-weight:700;letter-spacing:-.25px;color:var(--public-heading)}
    .nc-v10-support{font-size:16px;line-height:1.55;color:var(--public-brand-green);margin:0}
    .nc-v10-detail-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 20px;margin:16px 0 0;padding:0}
    .nc-v10-detail-grid>div{min-width:0;padding:9px 0;border-bottom:1px solid #e0edc6}
    .nc-v10-detail-grid dt,.nc-v10-history-stats dt{font-size:16px;line-height:1.45;color:var(--public-brand-green)}
    .nc-v10-detail-grid dd{margin:0;font-size:19px;line-height:1.4;font-weight:650;color:var(--public-heading);overflow-wrap:break-word;font-variant-numeric:tabular-nums}
    .nc-v10-history-layout{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(200px,1fr);gap:32px;align-items:start}
    .nc-v10-history-chart{min-width:0}
    .nc-v10-chart-value{display:block;font-size:36px;line-height:1.15;font-weight:650;letter-spacing:-.035em;color:var(--public-heading);font-variant-numeric:tabular-nums}
    .nc-v10-chart-svg{display:block;width:100%;height:auto;min-height:180px;touch-action:pan-y;color:var(--public-brand-green)}
    .nc-v10-chart-svg text{font-family:var(--font-sans)}
    .nc-v10-chart-times{display:flex;justify-content:space-between;gap:8px;font-size:14px;line-height:1.4;color:var(--public-brand-green)}
    .nc-v10-chart-times span{flex:1;min-width:0}.nc-v10-chart-times span:nth-child(2){text-align:center}.nc-v10-chart-times span:last-child{text-align:end}
    .nc-v10-history-stats{display:grid;gap:12px;margin:0;padding:0;min-width:0}
    .nc-v10-history-stats>div{min-width:0;padding:10px 0;border-bottom:1px solid #e0edc6}
    .nc-v10-history-stats dd{font-size:25px;line-height:1.25;font-weight:650;color:var(--public-heading);margin:0;overflow-wrap:break-word;font-variant-numeric:tabular-nums}
    .nc-v10-history-stats small{font-size:14px;line-height:1.4;color:var(--public-brand-green)}
    @media(max-width:1050px){.nc-v10-detail-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
    @media(max-width:767px){.nc-v10-control-row{grid-template-columns:minmax(0,1fr);gap:14px}.nc-v10-detail-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}.nc-v10-history-layout{grid-template-columns:minmax(0,1fr);gap:18px}.nc-v10-history-stats{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.nc-v10-history-stats dd{font-size:20px}.nc-v10-forecast-cards button{flex-basis:132px;width:132px;min-height:128px}}
    @media(max-width:540px){.nc-v10-history-stats{grid-template-columns:minmax(0,1fr)}.nc-v10-chart-value{font-size:30px}}
    @media(max-width:360px){.nc-v10-detail-grid{grid-template-columns:minmax(0,1fr)}}
  
    /* Locked light V13 composition, scoped to Nano Climate. */
    .vl-page .nc-v10-control-row{grid-template-columns:minmax(0,1fr) minmax(0,.9fr);gap:24px;margin:0 0 13px}
    .vl-page .nc-v10-field-label{font-size:13px;font-weight:550;color:#56635a;margin-bottom:4px}
    .vl-page .nc-v10-segment{padding:0;background:transparent;gap:6px;border:0;display:flex;max-width:100%;flex-wrap:wrap}
    .vl-page .nc-v10-segment button{border:0;border-radius:99px;background:#eef2e1;color:#101d20;font-size:14px;font-weight:600;padding:8px 17px;min-height:44px;white-space:nowrap}
    .vl-page .nc-v10-segment button[aria-pressed=true]{background:#d1f470}
    .nc-v13-forecast-layout{display:grid;grid-template-columns:minmax(0,.82fr) minmax(0,2.55fr);align-items:stretch;gap:12px;min-width:0}
    .nc-v13-selected-forecast{display:flex;flex-direction:column;align-items:flex-start;gap:12px;min-width:0;padding:21px 23px;border-radius:19px;background:linear-gradient(135deg,#f1f6df,#f9f9ed);border:1px solid #e8eed9;justify-content:flex-start;color:#101d20}
    .nc-v13-small-heading{display:flex;align-items:center;gap:9px;font-size:17px;font-weight:650;line-height:1.4;color:#101d20}
    .nc-v13-small-heading .nc-v10-weather-icon{width:24px;height:24px}
    .nc-v13-selected-forecast>strong{font-size:clamp(29px,3.4vw,46px);line-height:1.12;font-weight:720;letter-spacing:-.04em;overflow-wrap:break-word;max-width:100%;font-variant-numeric:tabular-nums}
    .nc-v13-selected-forecast p{font-size:14px;line-height:1.4;margin:0;color:#25302d}
    .nc-v13-selected-forecast .nc-v10-segment button{padding:6px 10px;font-size:13px}
    .nc-v13-forecast-rail-card{min-width:0;position:relative;padding:16px 18px 10px;border:1px solid #e5e8dd;border-radius:19px;box-shadow:0 2px 3px #18261505;background:#fff;display:flex;flex-direction:column;justify-content:flex-start}
    .nc-v13-forecast-rail-card .vl-forecast-rail{margin:0;position:static}



    .nc-v13-forecast-rail-card .vl-forecast-viewport{padding:1px 1px 6px;scroll-snap-type:none}
    .vl-page .nc-v10-forecast-cards{gap:9px;align-items:stretch}
    .vl-page .nc-v10-forecast-cards button{display:grid;grid-template-rows:minmax(31px,auto) 24px minmax(42px,auto) minmax(32px,auto) 6px;align-items:start;justify-content:stretch;align-content:start;flex:0 0 128px;width:128px;min-height:179px;scroll-snap-align:none;box-sizing:border-box;padding:12px;gap:8px;background:#f6f8ee;border:1px solid #e7ebda;border-radius:12px;color:#101d20;box-shadow:0 2px 2px #18261506}
    .vl-page .nc-v10-forecast-cards button[aria-pressed=true]{background:#f2f9dd;border:1px solid #a6d72e;box-shadow:none}
    .vl-page .nc-v10-forecast-cards button strong{font-size:17px;font-weight:700;line-height:1.3;color:#101d20}
    .vl-page .nc-v10-forecast-cards button small{font-size:12px;color:#4c5a51}
    .vl-page .nc-v10-forecast-cards .nc-v10-weather-icon,.vl-page .nc-v10-icon-spacer{width:23px;height:23px}
    .vl-page .nc-v10-card-progress{height:6px;margin-top:4px;background:#dfe5d3;flex:none}
    .vl-page .nc-v10-card-progress i{background:#b7d94d}
    .nc-v13-forecast-more{margin-top:8px;color:#25302d}
    .nc-v13-forecast-more summary{cursor:pointer;font-size:15px;padding:12px 0;min-height:44px;font-weight:600;color:#101d20}
    .nc-v13-forecast-more .nc-v10-forecast-detail{margin:0;padding:18px 20px;border:1px solid #e5e8dd;border-radius:19px;background:#fff}
    .vl-page .nc-v10-history-layout{grid-template-columns:minmax(0,1.58fr) minmax(0,1fr);gap:14px;align-items:stretch}
    .vl-page .nc-v10-history-chart,.nc-v13-history-summary{padding:19px 22px;border:1px solid #e5e8dd;border-radius:19px;background:linear-gradient(145deg,#fff,#fdfdf9);box-shadow:0 2px 3px #18261505;min-width:0}
    .nc-v13-chart-title{font-size:17px;font-weight:700;color:#101d20;margin:0 0 4px;line-height:1.4}
    .vl-page .nc-v10-chart-svg{margin-top:12px;min-height:0}
    .vl-page .nc-v10-chart-times{font-size:12px;color:#536259}
    .nc-v13-history-summary{display:flex;flex-direction:column;gap:12px}
    .nc-v13-history-summary>.nc-v10-chart-value{font-size:clamp(32px,3vw,42px);font-weight:730;color:#101d20;letter-spacing:-.04em}
    .nc-v13-history-summary>.nc-v10-support{font-size:12px;color:#536259;margin-top:-7px}
    .vl-page .nc-v10-history-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;border-top:1px solid #e5e8dd;padding-top:13px}
    .vl-page .nc-v10-history-stats>div{padding:0 8px 0 0;border:0;border-inline-end:1px solid #e6e9dd}
    .vl-page .nc-v10-history-stats>div:last-child{grid-column:1/-1;border:0;border-top:1px solid #e6e9dd;padding-top:8px;display:flex;justify-content:space-between;gap:8px}
    .vl-page .nc-v10-history-stats dt,.vl-page .nc-v10-history-stats small{font-size:12px;color:#536259}
    .vl-page .nc-v10-history-stats dd{font-size:18px;font-weight:650;line-height:1.35;color:#101d20;overflow-wrap:break-word}
    @media(max-width:1120px){.nc-v13-selected-forecast{padding:16px}.nc-v13-forecast-rail-card{padding-inline:16px}.nc-v13-selected-forecast>strong{font-size:31px}.vl-page .nc-v10-history-stats dd{font-size:16px}}
    @media(max-width:900px){.vl-page .nc-v10-history-layout{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr)}.vl-page .nc-v10-history-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:640px){.vl-page .nc-v10-control-row,.nc-v13-forecast-layout,.vl-page .nc-v10-history-layout{grid-template-columns:minmax(0,1fr);gap:12px}.nc-v13-selected-forecast{padding:18px;gap:7px}.nc-v13-selected-forecast>strong{font-size:36px}.nc-v13-forecast-rail-card{padding:12px 13px}.vl-page .nc-v10-forecast-cards button{flex-basis:125px;width:125px;min-height:130px}.vl-page .nc-v10-history-chart,.nc-v13-history-summary{padding:16px}.vl-page .nc-v10-history-stats{grid-template-columns:repeat(3,minmax(0,1fr))}}
    @media(max-width:340px){.vl-page .nc-v10-history-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.vl-page .nc-v10-segment button{padding-inline:11px}}
  
    .vl-page .nc-v13-selected-forecast,.vl-page .nc-v13-forecast-rail-card,.vl-page .nc-v10-history-chart,.vl-page .nc-v13-history-summary,.vl-page .nc-v13-forecast-more .nc-v10-forecast-detail{border-radius:var(--nc-card-radius,19px)}
    .vl-page [data-v13-mode=weather] .nc-v13-selected-forecast,.vl-page [data-v13-mode=weather] .nc-v10-forecast-cards button{background:var(--nc-weather-soft,#f4f8ff);border-color:var(--nc-weather-line,#d6e3f5)}
    .vl-page [data-v13-mode=weather] .nc-v10-forecast-cards button[aria-pressed=true]{background:var(--nc-weather-surface,#eff6ff);border:1px solid #a6d72e;box-shadow:inset 0 0 0 1px var(--public-brand-lime)}
    .nc-v13-history-delta{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;background:var(--public-hover-surface);border-radius:8px;padding:10px;font-size:14px;color:var(--public-brand-green);margin:0}.nc-v13-history-delta strong{font-variant-numeric:tabular-nums}.vl-page [data-v13-mode=weather] .nc-v13-history-delta{background:#e6f0fd}.nc-v13-forecast-date{font-weight:600}
    .vl-page .nc-v13-measure-pending{display:flex;align-items:center;min-height:44px;font-size:var(--public-supporting-size);color:var(--public-body)}
    .vl-page .nc-v10-history-stats dt,.vl-page .nc-v10-history-stats small{font-size:var(--public-meta-size)}
    .vl-page .nc-v13-chart-title,.vl-page .nc-v13-small-heading{font-size:var(--public-card-size);font-weight:var(--public-card-weight);color:var(--public-heading)}
    /* V13.4 reference colors and density, independent of the shared history heading. */
    .vl-page .nc-v13-selected-forecast .nc-v13-small-heading{font-size:17px;font-weight:650;line-height:1.4;color:#101d20}
    .vl-page .nc-v13-forecast-category{font-size:14px;line-height:1.4;font-weight:600;background:#f8e7b8;padding:5px 11px;border-radius:99px;color:#3a331e;max-width:100%;overflow-wrap:break-word;box-sizing:border-box}
    .vl-page [data-v13-mode=weather] .nc-v13-forecast-category{background:#dceaff;color:#183754}
    .vl-page .nc-v13-selected-forecast p{font-size:14px;line-height:1.5}
    .vl-page .nc-v13-forecast-date{font-size:12px;line-height:1.25;font-weight:400;color:#4c5a51;max-width:100%}
    .vl-page .nc-v13-forecast-time{display:block;margin-top:3px;font-size:14px;font-weight:650;line-height:1.2;color:#101d20}
    .vl-page .nc-v10-forecast-cards button .nc-v13-forecast-note{font-size:12px;line-height:1.3;font-weight:400;color:#101d20}
    .vl-page .nc-v10-forecast-cards svg.nc-v10-weather-icon,.vl-page .nc-v13-selected-forecast svg.nc-v10-weather-icon{stroke:#40584a;stroke-width:1.8;fill:none;stroke-linecap:round;stroke-linejoin:round}
    .vl-page .nc-v10-forecast-cards button[aria-pressed=true] .nc-v10-card-progress{background:#ffffffb0}
    .vl-page [data-forecast-kind=daily] .nc-v10-forecast-cards button{grid-template-rows:minmax(20px,auto) 24px minmax(45px,auto) minmax(32px,auto) 6px;flex-basis:116px;width:116px;min-height:184px;gap:10px}
    @media(min-width:641px) and (max-width:1120px){.vl-page .nc-v13-selected-forecast .nc-v13-small-heading{font-size:15px}}
    @media(min-width:641px) and (max-width:900px){.vl-page .nc-v13-forecast-layout{grid-template-columns:minmax(0,.85fr) minmax(0,1.9fr)}.vl-page .nc-v13-selected-forecast{padding:17px}.vl-page .nc-v13-selected-forecast>strong{font-size:33px}.vl-page .nc-v13-selected-forecast .nc-v13-small-heading{font-size:17px}.vl-page .nc-v13-forecast-rail-card{padding:16px 18px 10px}.vl-page .nc-v10-forecast-cards button{flex-basis:110px;width:110px}}
    @media(max-width:640px){.vl-page .nc-v13-forecast-layout{gap:10px}.vl-page .nc-v13-forecast-rail-card{padding:12px 13px 8px}.vl-page .nc-v10-forecast-cards button{min-height:146px}.vl-page [data-forecast-kind=daily] .nc-v10-forecast-cards button{min-height:146px}.vl-page .nc-v10-forecast-cards button strong{font-size:18px}}

    .vl-page .nc-v10-forecast-cards button{box-shadow:none}
    .vl-page .nc-v10-forecast-cards button .nc-v13-forecast-date{grid-row:1;line-height:1.3;width:100%}
    .vl-page .nc-v10-forecast-cards button .nc-v10-weather-icon,.vl-page .nc-v10-forecast-cards button .nc-v10-icon-spacer{grid-row:2;width:24px;height:24px}
    .vl-page .nc-v10-forecast-cards button strong{grid-row:3;align-self:center;line-height:1.28;letter-spacing:-.25px;font-size:17px}
    .vl-page .nc-v10-forecast-cards button .nc-v13-forecast-note{grid-row:4;align-self:center;line-height:1.35}
    .vl-page .nc-v10-forecast-cards button .nc-v10-card-progress{grid-row:5;margin:0;align-self:end;width:100%;height:6px}
    .vl-page .nc-v10-forecast-cards button .nc-v13-no-progress{visibility:hidden}
    .vl-page [data-forecast-kind=daily] .nc-v13-forecast-date{overflow-wrap:anywhere}
    .vl-page .nc-v13-forecast-rail-card .vl-forecast-rail{flex:1}
    .vl-page .nc-v13-forecast-rail-card .vl-forecast-viewport{padding:1px 1px 5px}
    .vl-page .nc-v13-forecast-rail-card .vl-forecast-progress:disabled{visibility:hidden}
    .vl-page .nc-v13-history-summary .nc-v10-history-stats dd{font-variant-numeric:tabular-nums}
    .vl-page .nc-v13-history-summary .nc-v13-history-delta{padding:8px 11px;border-radius:20px;font-variant-numeric:tabular-nums}
    @media(min-width:641px){.vl-page .nc-v13-forecast-rail-card .vl-forecast-viewport{flex:1;display:flex;align-items:stretch}.vl-page .nc-v10-forecast-cards button{align-content:space-between}}
    @media(min-width:641px) and (max-width:1100px){.vl-page .nc-v13-selected-forecast>strong{font-size:clamp(27px,3.4vw,38px)}}
    @media(min-width:641px) and (max-width:900px){.vl-page .nc-v10-forecast-cards button{flex-basis:128px;width:128px}.vl-page [data-forecast-kind=daily] .nc-v10-forecast-cards button{flex-basis:116px;width:116px}.vl-page .nc-v13-selected-forecast{padding:17px}.vl-page .nc-v13-history-summary,.vl-page .nc-v10-history-chart{padding:17px}.vl-page .nc-v13-history-summary .nc-v10-history-stats{gap:10px}}
    @media(max-width:640px){.vl-page .nc-v13-forecast-layout{gap:12px}.vl-page .nc-v13-selected-forecast{padding:18px;gap:8px}.vl-page .nc-v13-selected-forecast>strong{font-size:36px}.vl-page .nc-v10-forecast-cards button,.vl-page [data-forecast-kind=daily] .nc-v10-forecast-cards button{flex-basis:125px;width:125px;min-height:172px}.vl-page .nc-v10-forecast-cards button strong{font-size:17px}}
    @media(max-width:360px){.vl-page .nc-v13-selected-forecast>strong{font-size:32px}.vl-page .nc-v13-history-summary .nc-v10-history-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
`}</style>;
}
