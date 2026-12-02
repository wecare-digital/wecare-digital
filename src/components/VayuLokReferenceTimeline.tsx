import React, { useEffect, useRef, useState } from 'react';
import PublicSearchDropdown from './PublicSearchDropdown';
import VayuLokForecastRail from './VayuLokForecastRail';
import VayuLokTimeSlider from './VayuLokTimeSlider';
import { summarizeTimelineValues } from './VayuLokLive.helpers';

export type ReferenceMetric = { key: string; label: string; unit?: string; searchText?: string };
export type ReferenceDetail = { label: string; value: string };
export type ReferenceCard = { id: number | string; heading: string; value: string; icon?: React.ReactNode; note?: string; progress?: { offset: number; width: number } };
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
  return <div className="nc-v10-control-row">
    <div><span className="nc-v10-field-label">Period</span>{ period }</div>
    <div><span className="nc-v10-field-label">Measurement</span><PublicSearchDropdown label="Measurement" searchPlaceholder="Search measurements" options={ metrics } value={ metricKey || '' } onChange={ onMetricChange } /></div>
  </div>;
}
export function ReferenceDetails( { details }: { details: ReferenceDetail[] } ) {
  return details.length ? <dl className="nc-v10-detail-grid">{ details.map( ( detail, i ) => <div key={ detail.label + ':' + i }><dt>{ detail.label }</dt><dd data-wc-no-translate="true">{ detail.value }</dd></div> ) }</dl> : <p role="status">No readings reported.</p>;
}
export function AirForecastIcon() {
  return <svg className="nc-v10-weather-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h12a3 3 0 1 0-3-3M2 12h18a2 2 0 1 1-2 2M5 16h9a3 3 0 1 1-3 3"/></svg>;
}
export function ReferenceForecast( { period, metrics, metricKey, onMetricChange, cards, index, onSelect, detailTitle, detailSubtitle, details, detailActions, label }: {
  period: React.ReactNode; metrics: ReferenceMetric[]; metricKey?: string; onMetricChange: ( key: string ) => void; cards: ReferenceCard[]; index: number; onSelect: ( i: number ) => void; detailTitle: string; detailSubtitle?: string; details: ReferenceDetail[]; detailActions?: React.ReactNode; label: string;
} ) {
  return <div className="nc-v10-timeline nc-v10-forecast">
    <ReferenceControlRow period={ period } metrics={ metrics } metricKey={ metricKey } onMetricChange={ onMetricChange } />
    { cards.length > 0 ? <>
      <VayuLokForecastRail label={ label } selected={ index }>
        <div className="nc-v10-forecast-cards">{ cards.map( ( card, i ) => <button type="button" key={ card.id } aria-pressed={ i === index } aria-label={ [ card.heading, card.value, card.note ].filter( Boolean ).join( ', ' ) } onClick={ () => onSelect( i ) }>
          <small>{ card.heading }</small>
          { card.icon || <span className="nc-v10-icon-spacer" aria-hidden="true" /> }
          <strong data-wc-no-translate="true">{ card.value }</strong>
          { card.note && <small>{ card.note }</small> }
          { card.progress && <span className="nc-v10-card-progress" aria-hidden="true"><i style={ { marginInlineStart: Math.max( 0, Math.min( 100, card.progress.offset ) ) + '%', width: Math.max( 0, Math.min( 100 - card.progress.offset, card.progress.width ) ) + '%' } } /></span> }
        </button> ) }</div>
      </VayuLokForecastRail>
      <div className="nc-v10-forecast-detail">
        <div className="nc-v10-detail-heading"><h3>{ detailTitle }</h3>{ detailActions }</div>
        { detailSubtitle && <p className="nc-v10-support">{ detailSubtitle }</p> }
        <ReferenceDetails details={ details } />
      </div>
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
export function ReferenceHistory( { period, metrics, metricKey, onMetricChange, rows, index, onSelect, formatTime, formatValue, circular = false, amount = false }: {
  period: React.ReactNode; metrics: ReferenceMetric[]; metricKey?: string; onMetricChange: ( key: string ) => void; rows: ReferenceHistoryRow[]; index: number; onSelect: ( index: number ) => void; formatTime: ( t: number ) => string; formatValue: ( n: number | null, withUnit?: boolean ) => string; circular?: boolean; amount?: boolean;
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
        <div className="nc-v10-support">Selected reading</div>
        <strong className="nc-v10-chart-value" data-wc-no-translate="true">{ formatValue( selected.value ) }</strong>
        <p className="nc-v10-support">{ formatTime( selected.time ) }</p>
        <svg ref={ host } className="nc-v10-chart-svg" viewBox={ '0 0 ' + width + ' 224' } role="img" aria-label={ 'Historical measurements. Selected ' + formatTime( selected.time ) + ', ' + formatValue( selected.value ) } onPointerDown={ selectPointer } onPointerMove={ event => { if ( event.buttons & 1 ) selectPointer( event ); } }>
          { [ 0, 1, 2, 3 ].map( i => { const y = series.top + ( series.bottom - series.top ) * i / 3; return <g key={ i }><line x1={ series.l } x2={ series.r } y1={ y } y2={ y } stroke="#dcebbf" /><text x={ series.l - 8 } y={ y + 5 } textAnchor="end" fontSize="13" fill="var(--public-brand-green)">{ formatValue( series.high - ( series.high - series.low ) * i / 3, false ) }</text></g>; } ) }
          { amount ? series.points.map( ( p, i ) => p && <rect key={ i } x={ p.x - Math.min( 5, 100 / rows.length ) } y={ p.y } width={ Math.min( 10, 200 / rows.length ) } height={ Math.max( 0, series.bottom - p.y ) } rx="1" fill={ i === safeIndex ? 'var(--public-brand-green)' : 'var(--public-brand-lime)' } /> ) : <path d={ series.path } fill="none" stroke="var(--public-brand-green)" strokeWidth="2.5" strokeLinejoin="round" /> }
          <line x1={ series.xAt( selected.time ) } x2={ series.xAt( selected.time ) } y1={ series.top } y2={ series.bottom } stroke="var(--public-brand-green)" strokeDasharray="4 4" />
          { series.points[safeIndex] && <circle cx={ series.points[safeIndex]!.x } cy={ series.points[safeIndex]!.y } r="6" fill="var(--public-brand-lime)" stroke="var(--public-brand-green)" strokeWidth="2" /> }
        </svg>
        <div className="nc-v10-chart-times">{ [ 0, Math.floor( ( rows.length - 1 ) / 2 ), rows.length - 1 ].map( ( i, j ) => <span key={ j }>{ formatTime( rows[i].time ) }</span> ) }</div>
        <VayuLokTimeSlider index={ safeIndex } count={ rows.length } onSelect={ onSelect } valueText={ formatTime( selected.time ) + ', ' + formatValue( selected.value ) } />
      </div>
      <dl className="nc-v10-history-stats">
        { circular ? <div><dt>Wind direction</dt><dd>Circular data</dd></div> : <>{ extremes.map( statistic ) }{ amount && summary.total !== null ? <div><dt>Sum of reported amounts</dt><dd>{ formatValue( summary.total ) }</dd></div> : summary.mean !== null && <div><dt>Mean of reported readings</dt><dd>{ formatValue( summary.mean ) }</dd></div> }</> }
        <div><dt>Reported readings</dt><dd>{ series.count } / { rows.length }</dd></div>
      </dl>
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
  `}</style>;
}
