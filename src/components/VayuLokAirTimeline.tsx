import React, { useState } from 'react';
import PublicSearchDropdown, { PublicLimeArrow } from './PublicSearchDropdown';
import type { AirPoint } from './VayuLokLive.types';
import { formatPollutantValue, POLLUTANT_LABELS } from './VayuLokLive.helpers';

type Metric = { key: string; label: string; unit: string; code?: string; searchText?: string };
export function airChartMetrics( rows: AirPoint[] ): Metric[] {
  const metrics: Metric[] = [ { key: 'aqi', label: 'AQI', unit: 'AQI', searchText: 'Air quality index' } ];
  const seen = new Set<string>();
  rows.forEach( row => row.pollutants?.forEach( p => {
    if ( !Number.isFinite( p.value ) || !p.unit ) return;
    const key = p.code + ':' + p.unit;
    if ( seen.has( key ) ) return;
    seen.add( key );
    metrics.push( { key, label: p.label || POLLUTANT_LABELS[ p.code ] || p.code, unit: p.unit, code: p.code, searchText: p.fullName } );
  } ) );
  return metrics;
}
export function airChartSeries( rows: AirPoint[], metric: Metric ) {
  const commonScale = metric.key !== 'aqi' || Boolean( rows[ 0 ]?.indexCode && rows.every( row => row.indexCode === rows[ 0 ].indexCode ) );
  const values = rows.map( row => {
    const v = metric.key === 'aqi' ? row.aqi : row.pollutants?.find( p => p.code === metric.code && p.unit === metric.unit )?.value;
    return typeof v === 'number' && Number.isFinite( v ) && Number.isFinite( row.time ) ? v : null;
  } );
  const valid = values.filter( ( v ): v is number => v !== null );
  const low = valid.length ? Math.min( ...valid ) : 0, high = valid.length ? Math.max( ...valid ) : 0;
  const start = rows[ 0 ]?.time || 0, end = rows[ rows.length - 1 ]?.time || start;
  let previous: number | null = null, path = '';
  const points = rows.map( ( row, i ) => {
    const value = values[ i ];
    if ( !commonScale || value === null ) { previous = null; return null; }
    const x = end === start ? 174 : 42 + ( row.time - start ) / ( end - start ) * 264;
    const y = high === low ? 58 : 100 - ( value - low ) / ( high - low ) * 84;
    const connected = previous !== null && row.time > previous && row.time - previous <= 90 * 60 * 1000;
    path += ( connected ? ' L ' : ' M ' ) + x.toFixed( 2 ) + ' ' + y.toFixed( 2 );
    previous = row.time;
    return { x, y, value };
  } );
  return { values, points, path: path.trim(), low, high, commonScale, count: valid.length };
}
export default function VayuLokAirTimeline( { rows, selectedIndex, onSelect, formatTime, history = false }: {
  rows: AirPoint[]; selectedIndex: number | null; onSelect: ( index: number ) => void; formatTime: ( timestamp: number ) => string; history?: boolean;
} ) {
  const [ chosen, setChosen ] = useState( 'aqi' );
  const metrics = airChartMetrics( rows );
  const metric = metrics.find( item => item.key === chosen ) || metrics[ 0 ];
  const index = Math.max( 0, Math.min( rows.length - 1, selectedIndex ?? ( history ? rows.length - 1 : 0 ) ) );
  const row = rows[ index ], series = airChartSeries( rows, metric ), value = series.values[ index ], selected = series.points[ index ];
  const label = ( number: number ) => formatPollutantValue( number ) + ' ' + metric.unit;
  if ( !row ) return null;
  return (
    <div className="vl-air-timeline">
      <PublicSearchDropdown label="Metrics" options={ metrics } value={ metric.key } onChange={ setChosen } />
      <div className="vl-air-selection" aria-live="polite"><strong data-wc-no-translate="true">{ value === null ? <span aria-label="Not reported">—</span> : label( value ) }</strong><span>{ formatTime( row.time ) }{ metric.key === 'aqi' ? ' · ' + row.word : '' }</span></div>
      { series.commonScale && series.count > 0 ? (
        <>
          <div className="vl-air-chart-scale"><span>Min { label( series.low ) }</span><span>Max { label( series.high ) }</span></div>
          <svg viewBox="0 0 320 116" width="100%" aria-hidden="true" focusable="false">
            { [ 16, 58, 100 ].map( ( y, i ) => <g key={ y }><line x1="42" x2="306" y1={ y } y2={ y } stroke="currentColor" opacity=".12" strokeDasharray="3 4" /><text x="0" y={ y + 3 } fontSize="9" fill="var(--muted)">{ formatPollutantValue( series.high - ( series.high - series.low ) * i / 2 ) }</text></g> ) }
            { selected && <rect x={ selected.x - 4 } y="7" width="8" height="103" rx="3" fill="var(--lime)" opacity=".65" /> }
            <path d={ series.path } fill="none" stroke="var(--green)" strokeWidth="2" strokeLinejoin="round" />
            { series.points.map( ( point, i ) => point && <circle key={ i } cx={ point.x } cy={ point.y } r={ index === i ? 4.5 : 1.5 } fill={ index === i ? 'var(--green)' : '#fff' } stroke="var(--green)" strokeWidth="1" /> ) }
          </svg>
          <div className="vl-air-chart-scale"><span>{ formatTime( rows[ 0 ].time ) }</span><span>{ formatTime( rows[ rows.length - 1 ].time ) }</span></div>
        </>
      ) : <p role="status">Chart unavailable</p> }
      <div className="vl-air-scrubber"><span>Select time <strong>{ index + 1 } / { rows.length }</strong></span><div className="vl-air-nav"><button type="button" aria-label="Previous reading" disabled={ index === 0 } onClick={ () => onSelect( index - 1 ) }><PublicLimeArrow direction="left" /></button><input aria-label="Select time" type="range" min="0" max={ rows.length - 1 } step="1" value={ index } disabled={ rows.length < 2 } onChange={ e => onSelect( Number( e.currentTarget.value ) ) } aria-valuetext={ formatTime( row.time ) + ( value === null ? ', not reported' : ', ' + label( value ) ) } /><button type="button" aria-label="Next reading" disabled={ index === rows.length - 1 } onClick={ () => onSelect( index + 1 ) }><PublicLimeArrow direction="right" /></button></div></div>
      <details><summary>Reading details <PublicLimeArrow /></summary><dl className="vl-air-details">
        { row.indexCode && <div><dt>Index</dt><dd>{ row.indexCode === 'ind_cpcb' ? 'India AQI' : row.indexCode === 'uaqi' ? 'Universal AQI' : 'Local AQI' }</dd></div> }
        { row.dominant && <div><dt>Dominant pollutant</dt><dd>{ POLLUTANT_LABELS[ row.dominant ] || row.dominant }</dd></div> }
        { row.localAqi != null && row.universalAqi != null && <div><dt>Local / Universal AQI</dt><dd>{ row.localAqi } / { row.universalAqi }</dd></div> }
        { row.pollutants?.map( p => <div key={ p.code + ':' + p.unit }><dt>{ p.label || POLLUTANT_LABELS[ p.code ] || p.code }</dt><dd data-wc-no-translate="true">{ formatPollutantValue( p.value ) } { p.unit }</dd></div> ) }
      </dl></details>
      <style jsx>{`
        .vl-air-timeline{display:grid;gap:12px;min-width:0;margin-top:16px}
        .vl-air-measurement,.vl-air-chart-scale,.vl-air-scrubber>span{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .vl-air-measurement{font-size:var(--public-supporting-size);border-bottom:1px solid var(--hair)}
        .vl-air-measurement select{max-width:100%;min-height:var(--tap-min);font:inherit;color:var(--green);background:#fff;border:0}
        .vl-air-selection{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;color:var(--muted);font-size:var(--public-meta-size)}
        .vl-air-selection strong{color:var(--green);font-size:var(--vl-metric-size,var(--public-section-size));font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);font-variant-numeric:tabular-nums}
        .vl-air-chart-scale,.vl-air-scrubber{font-size:var(--public-meta-size);color:var(--muted);overflow-wrap:anywhere}
        .vl-air-scrubber{display:grid;gap:4px}.vl-air-scrubber input{width:100%;min-width:0;min-height:var(--tap-min);accent-color:var(--green)}
        .vl-air-timeline summary{cursor:pointer;font-size:var(--public-supporting-size);color:var(--green);min-height:44px;padding:10px 0;display:flex;justify-content:space-between;align-items:center;list-style:none}.vl-air-timeline summary::-webkit-details-marker{display:none}.vl-air-timeline details[open] summary :global(.public-lime-arrow svg){transform:rotate(180deg)}
        .vl-air-nav{display:flex;align-items:center;gap:8px}.vl-air-nav button{display:grid;place-items:center;width:44px;height:44px;flex:0 0 44px;padding:0;border:0;border-radius:50%;background:var(--lime)}.vl-air-nav button:disabled{opacity:.4;cursor:default}.vl-air-nav input{flex:1;min-width:0}
        .vl-air-details{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px}
        .vl-air-details div{border-top:1px solid var(--hair);padding:8px 0;overflow-wrap:anywhere}
        .vl-air-details dt{font-size:var(--public-meta-size);color:var(--muted)}.vl-air-details dd{margin:3px 0 0;font-size:var(--public-data-size);font-weight:600;color:var(--green)}
        @media(max-width:279px){.vl-air-details{grid-template-columns:1fr}}
      `}</style>
    </div>
  );
}
