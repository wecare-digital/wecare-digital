import React, { useState } from 'react';
import PublicSearchDropdown from './PublicSearchDropdown';
import NanoClimateTimeSlider from './NanoClimateTimeSlider';
import NanoClimateForecastRail from './NanoClimateForecastRail';
import { ReferenceForecast, ReferenceHistory, AirForecastIcon } from './NanoClimateReferenceTimeline';
import type { AirPoint } from './NanoClimateLive.types';
import { formatPollutantValue, aqiCategory, POLLUTANT_LABELS, timelineIndexAtPointer, summarizeTimelineValues } from './NanoClimateLive.helpers';
import { airForecastHighlights } from './NanoClimatePresentation';

type Metric = { key: string; label: string; unit: string; code?: string; searchText?: string };
export function airChartMetrics( rows: AirPoint[] ): Metric[] {
  const codes = new Set( rows.map( row => row.indexCode ) );
  const primary = codes.size === 1 ? rows[ 0 ]?.indexCode : undefined;
  const metrics: Metric[] = [ { key: 'aqi', label: primary === 'ind_cpcb' ? 'India AQI' : primary === 'uaqi' ? 'Universal AQI' : 'Reported AQI', unit: 'AQI', searchText: 'Air quality index' } ];
  if ( primary !== 'uaqi' && rows.some( row => Number.isFinite( row.universalAqi ) || row.indexCode === 'uaqi' ) ) {
    metrics.push( { key: 'universal-aqi', label: 'Universal AQI', unit: 'AQI', searchText: 'UAQI' } );
  }
  const localCodes = new Set( rows.filter( row => row.indexCode && row.indexCode !== 'uaqi' ).map( row => row.indexCode ) );
  if ( !primary && localCodes.size === 1 ) {
    metrics.push( { key: 'local-aqi', label: localCodes.has( 'ind_cpcb' ) ? 'India AQI' : 'Local AQI', unit: 'AQI' } );
  }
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
  const localCodes = new Set( rows.filter( row => row.indexCode && row.indexCode !== 'uaqi' ).map( row => row.indexCode ) );
  const commonScale = metric.key === 'local-aqi' ? localCodes.size === 1 : metric.key !== 'aqi' || Boolean( rows[ 0 ]?.indexCode && rows.every( row => row.indexCode === rows[ 0 ].indexCode ) );
  const values = rows.map( row => {
    const v = metric.key === 'aqi' ? row.aqi : metric.key === 'universal-aqi' ? row.universalAqi ?? ( row.indexCode === 'uaqi' ? row.aqi : undefined ) : metric.key === 'local-aqi' ? ( row.indexCode && row.indexCode !== 'uaqi' ? row.localAqi ?? row.aqi : undefined ) : row.pollutants?.find( p => p.code === metric.code && p.unit === metric.unit )?.value;
    return commonScale && typeof v === 'number' && Number.isFinite( v ) && Number.isFinite( row.time ) ? v : null;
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
/** Shade only connected, observed line segments, never across missing hours. */
export function airHistoryAreaPath( path: string ): string {
  return ( path.match( /M [^M]+/g ) || [] ).map( segment => {
    const coordinates = segment.match( /-?\d+(?:\.\d+)?/g ) || [];
    if ( coordinates.length < 4 ) return '';
    return segment.trim() + ' L ' + coordinates[ coordinates.length - 2 ] + ' 100 L ' + coordinates[ 0 ] + ' 100 Z';
  } ).filter( Boolean ).join( ' ' );
}
export default function NanoClimateAirTimeline( { rows, now = null, preferredIndex, selectedIndex, onSelect, formatTime, history = false, forecastStrip = false, formatHour, formatDay, formatDisplayTime, formatAxisTime, formatZone, metricKey, onMetricChange, periodControl }: {
  rows: AirPoint[]; now?: number | null; preferredIndex?: string; selectedIndex: number | null; onSelect: ( index: number ) => void; formatTime: ( timestamp: number ) => string; history?: boolean; forecastStrip?: boolean; formatHour?: ( timestamp: number ) => string; formatDay?: ( timestamp: number ) => string; formatDisplayTime?: ( timestamp: number ) => string; formatAxisTime?: ( timestamp: number ) => string; formatZone?: ( timestamp: number ) => string; metricKey?: string; onMetricChange?: ( key: string ) => void; periodControl?: React.ReactNode;
} ) {
  const [ chosen, setChosen ] = useState( 'aqi' );
  const metrics = airChartMetrics( rows );
  const metric = metrics.find( item => item.key === ( metricKey ?? chosen ) ) || metrics[ 0 ];
  const index = Math.max( 0, Math.min( rows.length - 1, selectedIndex ?? ( history ? rows.length - 1 : 0 ) ) );
  const row = rows[ index ], series = airChartSeries( rows, metric ), value = series.values[ index ], selected = series.points[ index ];
  const label = ( number: number ) => formatPollutantValue( number ) + ' ' + metric.unit;
  const summary = summarizeTimelineValues( series.values );
  const indiaScale = series.commonScale && metric.label === 'India AQI';
  const universalScale = series.commonScale && metric.label === 'Universal AQI';
  const outlookIndex = universalScale ? 'uaqi' : indiaScale ? 'ind_cpcb' : preferredIndex;
  const outlook = !history && now !== null && outlookIndex ? airForecastHighlights( rows, outlookIndex, now ) : null;
  // Only the known CPCB index uses CPCB bands; never infer bands for a foreign index.
  const bands = indiaScale && series.high > series.low
    ? [ [0, 50, '#3da35a'], [50, 100, '#95b64a'], [100, 200, '#e1b749'], [200, 300, '#bd8439'], [300, 400, '#9849e8'], [400, 500, '#374151'] ].flatMap( ( [ lower, upper, color ] ) => {
        const lo = Math.max( series.low, Number( lower ) ), hi = Math.min( series.high, Number( upper ) );
        if ( hi <= lo ) return [];
        const y = 100 - ( hi - series.low ) * 84 / ( series.high - series.low );
        return [ { y, height: ( hi - lo ) * 84 / ( series.high - series.low ), color: String( color ) } ];
      } ) : [];
  const changeLabel = summary.change === null ? '' : ( summary.change > 0 ? '+' : '' ) + label( summary.change );
  const direction = summary.change === null || summary.change === 0 || !( indiaScale || universalScale ) ? '' : ( ( indiaScale ? summary.change < 0 : summary.change > 0 ) ? ' · Better index' : ' · Worse index' );
  const displayTime = formatDisplayTime || formatTime;
  const axisTime = formatAxisTime || displayTime;
  if ( !row ) return null;
  if ( periodControl !== undefined ) {
    const formatValue = ( value: number | null, withUnit = true ) => value === null ? '—' : formatPollutantValue( value, Boolean( metric.code ) ) + ( withUnit && metric.unit ? ' ' + metric.unit : '' );
    const options = metrics.map( item => ( { ...item, unit: item.unit === 'AQI' ? '' : item.unit } ) );
    const change = onMetricChange ?? setChosen;
    if ( history ) return <ReferenceHistory period={ periodControl } metrics={ options } metricKey={ metric.key } onMetricChange={ change } rows={ rows.map( ( point, i ) => ( { time: point.time, value: series.values[i] } ) ) } index={ index } onSelect={ onSelect } formatTime={ displayTime } formatValue={ formatValue } />;
    const maximum = indiaScale ? 500 : universalScale ? 100 : null;
    const cards = rows.map( ( point, i ) => ( {
      id: point.time, date: formatDay?.( point.time ), heading: formatHour?.( point.time ) || formatTime( point.time ),
      value: formatValue( series.values[i] ), icon: <AirForecastIcon />,
      note: series.values[i] !== null && indiaScale ? aqiCategory( series.values[i] as number ).word : series.values[i] !== null && metric.unit === 'AQI' && metric.key === 'aqi' ? point.word : series.values[i] !== null && universalScale && point.indexCode === 'uaqi' ? point.word : undefined,
      progress: maximum !== null && series.values[i] !== null ? { offset: 0, width: ( series.values[i] as number ) / maximum * 100 } : undefined
    } ) );
    const details = metrics.flatMap( item => {
      const v = airChartSeries( rows, item ).values[index];
      return v === null ? [] : [ { label: item.label, value: formatPollutantValue( v, Boolean( item.code ) ) + ( item.unit ? ' ' + item.unit : '' ) } ];
    } );
    return <ReferenceForecast period={ periodControl } metrics={ options } metricKey={ metric.key } onMetricChange={ change } cards={ cards } index={ index } onSelect={ onSelect } detailTitle={ formatTime( row.time ) } details={ details } label="Hourly air forecast" />;
  }
  const chooseChartTime = ( event: React.PointerEvent<SVGSVGElement> ) => {
    const next = timelineIndexAtPointer( rows, event.currentTarget, event.clientX, event.clientY );
    if ( next !== null && next !== index ) onSelect( next );
  };
  return (
    <div className={ history ? 'vl-air-timeline is-history' : 'vl-air-timeline' }>
      { outlook && <details className="vl-air-outlook">
        <summary>Air quality outlook</summary>
        <p>{ outlook.index === 'uaqi' ? 'Universal AQI · Higher is better' : 'India AQI · Lower is better' } · { outlook.count } reported future hours</p>
        { outlook.best.value === outlook.worst.value ? <p>All reported future readings have the same index: <strong>{ formatPollutantValue( outlook.best.value ) }</strong>.</p> :
          <div className="vl-air-outlook-pair">
            <button type="button" onClick={ () => onSelect( outlook.best.index ) }><span>Relatively better hour</span><strong>{ formatPollutantValue( outlook.best.value ) } AQI</strong><small>{ formatTime( outlook.best.time ) }</small></button>
            <button type="button" onClick={ () => onSelect( outlook.worst.index ) }><span>Relatively worse hour</span><strong>{ formatPollutantValue( outlook.worst.value ) } AQI</strong><small>{ formatTime( outlook.worst.time ) }</small></button>
          </div> }
        <p>Relative forecast conditions, not a safe-outdoor-activity recommendation. Follow the reported health guidance and official warnings.</p>
      </details> }
      { forecastStrip && !history && <NanoClimateForecastRail label="Hourly air forecast" selected={ index }>
        <div className="vl-air-hour-strip">
          { rows.map( ( hour, hourIndex ) => {
            const hourValue = series.values[ hourIndex ];
            const time = formatTime( hour.time );
            return <button type="button" key={ hour.time + ':' + hourIndex } aria-pressed={ index === hourIndex } aria-label={ time + ', ' + metric.label + ', ' + ( hourValue === null ? 'Not reported' : label( hourValue ) ) } title={ time } onClick={ () => onSelect( hourIndex ) }>
              { formatDay && <span className="vl-hour-date">{ hourIndex === 0 || formatDay( hour.time ) !== formatDay( rows[ hourIndex - 1 ].time ) ? formatDay( hour.time ) : '\u00a0' }</span> }
              <span>{ formatHour ? formatHour( hour.time ) : time }</span>
              <svg className="vl-air-forecast-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h12a3 3 0 1 0-3-3M2 12h18a2 2 0 1 1-2 2M5 16h9a3 3 0 1 1-3 3" /></svg>
              <strong data-wc-no-translate="true">{ hourValue === null ? '—' : formatPollutantValue( hourValue ) }</strong>
              <small>{ metric.unit }</small>
            </button>;
          } ) }
        </div>
      </NanoClimateForecastRail> }
      <div className="vl-timeline-metric-label"><span className="vl-air-chart-label">Metric</span>{ formatZone && <small>{ formatZone( row.time ) }</small> }</div>
      <PublicSearchDropdown label="Air quality or pollutant" searchPlaceholder="Search AQI or pollutants" options={ metrics.map( item => ( { ...item, unit: item.unit === 'AQI' ? '' : item.unit } ) ) } value={ metric.key } onChange={ onMetricChange ?? setChosen } />
      { ( indiaScale || universalScale ) && <p className="vl-air-scale-note">{ indiaScale ? 'India AQI · Lower is better' : 'Universal AQI · Higher is better' }</p> }
      <div className="vl-air-selection" aria-live="polite"><strong data-wc-no-translate="true">{ value === null ? <span aria-label="Not reported">—</span> : label( value ) }</strong><span>Selected · { displayTime( row.time ) }{ metric.key === 'aqi' && value !== null ? ' · ' + row.word : '' }</span></div>
      { series.commonScale && series.count > 0 ? (
        <>
          <div className="vl-air-analysis-layout">
            <div className="vl-air-analysis-plot">
          <svg className="vl-air-chart" viewBox="0 0 320 116" width="100%" aria-hidden="true" focusable="false" onPointerDown={ chooseChartTime } onPointerMove={ event => { if ( event.buttons & 1 ) chooseChartTime( event ); } }>
            { bands.map( band => <rect key={ band.color } x="42" y={ band.y } width="264" height={ band.height } fill={ band.color } opacity=".12" /> ) }
            { [ 16, 58, 100 ].map( ( y, i ) => <g key={ y }><line x1="42" x2="306" y1={ y } y2={ y } stroke="currentColor" opacity=".12" strokeDasharray="3 4" /><text x="38" y={ y + 3 } textAnchor="end" fontSize="9" fill="var(--muted)">{ formatPollutantValue( series.high - ( series.high - series.low ) * i / 2 ) }</text></g> ) }
            { selected && <rect x={ selected.x - 4 } y="7" width="8" height="103" rx="3" fill="var(--lime)" opacity=".65" /> }
            { bands.length === 0 && <path d={ airHistoryAreaPath( series.path ) } fill="var(--public-brand-green)" opacity=".08" /> }
            <path d={ series.path } fill="none" stroke="var(--green)" strokeWidth="2" strokeLinejoin="round" />
            { series.points.map( ( point, i ) => point && ( rows.length <= 24 || index === i ) && <circle key={ i } cx={ point.x } cy={ point.y } r={ index === i ? 4.5 : 1.5 } fill={ index === i ? 'var(--lime)' : '#fff' } stroke="var(--green)" strokeWidth="1"><title>{ formatTime( rows[i].time ) } · { label( point.value ) }</title></circle> ) }
          </svg>
          <div className="vl-air-chart-scale"><span>{ axisTime( rows[ 0 ].time ) }</span><span>{ axisTime( rows[ rows.length - 1 ].time ) }</span></div>
            </div>
            <div className="vl-air-analysis-stats">
          <div className="vl-air-chart-scale vl-air-extrema"><span>Lowest <strong>{ label( series.low ) }</strong><small>{ displayTime( rows[ series.values.indexOf( series.low ) ].time ) }</small></span><span>Highest <strong>{ label( series.high ) }</strong><small>{ displayTime( rows[ series.values.indexOf( series.high ) ].time ) }</small></span></div>
          <div className="vl-air-period-summary">
            <span>Reported readings <strong>{ summary.count } / { rows.length }</strong></span>
            { history && summary.mean !== null && <span>Mean of reported readings <strong>{ label( summary.mean ) }</strong></span> }
            { history && summary.change !== null && <span>First-to-last change <strong>{ changeLabel }{ direction }</strong></span> }
          </div>
            </div>
          </div>
        </>
      ) : <p role="status">Chart unavailable</p> }
      { ( history || !forecastStrip ) && <div className="vl-air-scrubber"><NanoClimateTimeSlider index={ index } count={ rows.length } onSelect={ onSelect } valueText={ formatTime( row.time ) + ( value === null ? ', not reported' : ', ' + label( value ) ) } /></div> }
      <details className="vl-air-reading"><summary>More readings</summary><dl className="vl-air-details">
        { Number.isFinite( row.aqi ) && metric.key !== 'aqi' && <div><dt>AQI</dt><dd>{ formatPollutantValue( row.aqi ) }</dd></div> }
        { row.indexCode && <div><dt>Index</dt><dd>{ row.indexCode === 'ind_cpcb' ? 'India AQI' : row.indexCode === 'uaqi' ? 'Universal AQI' : 'Local AQI' }</dd></div> }
        { row.dominant && <div><dt>Dominant pollutant</dt><dd>{ POLLUTANT_LABELS[ row.dominant ] || row.dominant }</dd></div> }
        { row.localAqi != null && row.indexCode !== 'uaqi' && metric.key !== 'local-aqi' && <div><dt>Local AQI</dt><dd>{ row.localAqi }</dd></div> }
        { row.universalAqi != null && row.indexCode !== 'uaqi' && metric.key !== 'universal-aqi' && <div><dt>Universal AQI</dt><dd>{ row.universalAqi }</dd></div> }
        { row.pollutants?.filter( p => metric.key !== p.code + ':' + p.unit ).map( p => <div key={ p.code + ':' + p.unit }><dt>{ p.label || POLLUTANT_LABELS[ p.code ] || p.code }</dt><dd data-wc-no-translate="true">{ formatPollutantValue( p.value ) } { p.unit }</dd></div> ) }
      </dl></details>
      <style jsx>{`
        .vl-air-timeline{display:grid;gap:12px;min-width:0;margin-top:16px}
        .vl-air-hour-strip{display:flex;width:max-content;max-width:none;gap:8px;align-items:stretch}
        .vl-air-hour-strip button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:88px;flex:0 0 88px;min-height:90px;padding:8px 4px;border:0;border-radius:0;background:var(--public-bg);color:var(--public-brand-green);scroll-snap-align:start;overflow-wrap:anywhere;text-align:center}
        .vl-air-hour-strip button>span,.vl-air-hour-strip button>small{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-muted)}
        .vl-air-hour-strip button>strong{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);font-variant-numeric:tabular-nums}
        .vl-air-hour-strip button[aria-pressed=true]{box-shadow:inset 0 -3px 0 var(--public-brand-lime)}
        .vl-air-hour-strip button:hover{background:var(--public-hover-surface)}
        .vl-air-hour-strip button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px}
        @media(forced-colors:active){.vl-air-hour-strip button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px}}
        .vl-air-measurement,.vl-air-chart-scale,.vl-air-scrubber>span{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .vl-air-measurement{font-size:var(--public-supporting-size);border-bottom:1px solid var(--hair)}
        .vl-air-measurement select{max-width:100%;min-height:var(--tap-min);font:inherit;color:var(--green);background:#fff;border:0}
        .vl-air-selection{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;color:var(--muted);font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        .vl-air-selection strong{color:var(--green);font-size:var(--vl-metric-size,var(--public-section-size));font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);font-variant-numeric:tabular-nums}
        .vl-air-chart-scale,.vl-air-scrubber{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--muted);overflow-wrap:anywhere}
        .vl-air-scrubber{display:grid;gap:0;min-width:0}
        .vl-air-timeline summary{cursor:pointer;font-size:var(--public-supporting-size);color:var(--green);min-height:44px;padding:10px 0;display:flex;justify-content:space-between;align-items:center;list-style:none}.vl-air-timeline summary::-webkit-details-marker{display:none}.vl-air-timeline details[open] summary :global(.public-lime-arrow svg){transform:rotate(180deg)}
        .vl-air-details{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px}
        .vl-air-details div{border-top:1px solid var(--hair);padding:8px 0;overflow-wrap:anywhere}
        .vl-air-details dt{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--muted)}.vl-air-details dd{margin:3px 0 0;font-size:var(--public-data-size);font-weight:600;color:var(--green)}
        @media(max-width:279px){.vl-air-details{grid-template-columns:1fr}}

        .vl-air-chart-scale>span{min-width:0}.vl-air-chart-scale>span small{display:block;margin-top:3px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        .vl-air-chart-label{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--muted)}
        .vl-air-chart{cursor:crosshair;touch-action:pan-y pinch-zoom}
        .vl-air-reading h4{margin:0 0 12px;color:var(--green);font-size:var(--vl-card-heading-size,var(--public-card-size));font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-air-details{gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))}
        .vl-air-details div{border:0;border-radius:8px;padding:10px;min-width:0}
        .vl-air-details .is-selected{background:var(--public-hover-surface)}
        .vl-air-details dd{font-size:var(--public-data-size);color:var(--green)}
        @media(max-width:480px){.vl-air-details{grid-template-columns:repeat(2,minmax(0,1fr))}.vl-air-details div{padding:8px 6px}}
        @media(max-width:279px){.vl-air-details{grid-template-columns:minmax(0,1fr)}}
        .vl-air-details{grid-template-columns:repeat(auto-fit,minmax(min(100%,116px),1fr))}
        .vl-air-selection>*,.vl-air-chart-scale>span,.vl-air-reading h4,.vl-air-details dt,.vl-air-details dd{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;word-break:normal}
        .vl-air-selection strong{font-size:var(--public-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-air-details dd{font-size:var(--public-data-size);line-height:1.4;letter-spacing:0}
        .vl-air-details dt{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));line-height:1.4}
        .vl-air-extrema strong{font-weight:inherit}
        .vl-air-timeline.is-history{gap:16px;background:var(--public-bg)}
        .vl-air-timeline.is-history .vl-air-selection{flex-direction:column;align-items:flex-start;gap:6px}
        .vl-air-timeline.is-history .vl-air-selection>strong{font-size:var(--public-hero-size);font-weight:var(--public-hero-weight);line-height:var(--public-hero-leading);letter-spacing:var(--public-hero-tracking)}
        .vl-air-timeline.is-history .vl-air-chart{color:var(--public-brand-green);display:block;min-width:0}
        .vl-air-timeline.is-history .vl-air-extrema{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px;order:1;border-top:1px solid var(--public-hairline);padding-top:16px}
        .vl-air-timeline.is-history .vl-air-extrema strong{display:block;margin:4px 0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-air-timeline.is-history .vl-air-scrubber{order:2}
        .vl-air-timeline.is-history .vl-air-reading{order:3}
        .vl-air-timeline.is-history .vl-air-reading h4{color:var(--public-heading);text-wrap:balance}
        .vl-air-timeline.is-history .vl-air-details div{border:0;border-radius:0;padding:8px 0}
        .vl-air-timeline.is-history .vl-air-details dd{font-weight:var(--public-card-weight);color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-air-timeline.is-history .vl-air-details .is-selected{background:transparent;box-shadow:inset 0 -2px 0 var(--public-brand-lime)}
        @media(max-width:767px){.vl-air-timeline.is-history .vl-air-selection>strong{font-size:var(--public-mobile-hero-size)}.vl-air-timeline.is-history .vl-air-extrema strong{font-size:var(--public-mobile-card-size)}}
        @media(max-width:279px){.vl-air-timeline.is-history .vl-air-extrema{grid-template-columns:1fr}}



        .vl-timeline-metric-label{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;color:var(--public-muted);font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        .vl-timeline-metric-label small{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));overflow-wrap:anywhere}
        .vl-hour-date{min-height:1.3em;font-weight:600}
        .vl-air-timeline{gap:8px;margin-top:8px}.vl-air-hour-strip button{width:72px;flex-basis:72px;min-height:72px;padding:6px 3px;gap:4px}.vl-air-hour-strip button>strong{font-size:var(--vl-forecast-value,18px)}.vl-air-selection strong,.vl-air-timeline.is-history .vl-air-selection strong{font-size:var(--vl-reading-value,22px);letter-spacing:-.02em}.vl-air-reading,.vl-air-timeline.is-history .vl-air-reading{padding:8px 0 0;margin:0;border:0;border-top:1px solid var(--public-hairline);background:transparent;border-radius:0}.vl-air-reading>summary{min-height:44px;display:list-item;padding:12px 0;color:var(--public-brand-green);font-size:var(--public-supporting-size);font-weight:600;cursor:pointer}.vl-air-details{margin:6px 0 0}
        .vl-air-scale-note{margin:0;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-body)}
        .vl-air-period-summary{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-body);min-width:0;overflow-wrap:anywhere}
        .vl-air-period-summary strong{color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-air-timeline.is-history .vl-air-period-summary{order:1}
        .vl-air-outlook{border-block:1px solid var(--public-hairline);padding:4px 0;min-width:0;color:var(--public-body)}.vl-air-outlook summary{font-weight:600}.vl-air-outlook summary:focus-visible,.vl-air-outlook button:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}.vl-air-outlook p{margin:4px 0;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));line-height:1.5;color:var(--public-body)}.vl-air-outlook-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px}.vl-air-outlook button{display:grid;gap:4px;min-width:0;min-height:44px;padding:8px;text-align:start;border:1px solid var(--public-hairline);border-radius:6px;background:var(--public-bg);color:var(--public-heading);font:inherit;cursor:pointer;overflow-wrap:anywhere}.vl-air-outlook button span,.vl-air-outlook button small{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-body)}.vl-air-outlook button strong{font-size:var(--public-data-size);font-variant-numeric:tabular-nums}.vl-air-outlook button:hover{background:var(--public-hover-surface)}
        /* Keep the analytical series and actual extrema/coverage together, rather
           than scaling a chart to the entire desktop viewport. */
        .vl-air-analysis-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}
        .vl-air-analysis-plot,.vl-air-analysis-stats{min-width:0;display:grid;gap:8px;align-content:start}
        .vl-air-analysis-plot .vl-air-chart{display:block;max-width:100%;height:auto}
        .vl-air-analysis-stats .vl-air-extrema{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;border:0;margin:0;padding:0}
        .vl-air-analysis-stats .vl-air-extrema strong{display:block;font-size:var(--public-card-size);line-height:var(--public-card-leading);color:var(--public-brand-green);margin:4px 0;font-weight:var(--public-card-weight)}
        .vl-air-analysis-stats .vl-air-period-summary{display:grid;gap:8px;padding:12px 0 0;border-top:1px solid var(--public-hairline)}
        @media(min-width:1101px){.vl-air-analysis-layout{grid-template-columns:minmax(0,1.85fr) minmax(0,1fr);align-items:center;gap:24px}.vl-air-analysis-stats{border-inline-start:1px solid var(--public-hairline);padding-inline-start:24px}}
        @media(max-width:340px){.vl-air-analysis-stats .vl-air-extrema{grid-template-columns:minmax(0,1fr)}}

      .vl-air-forecast-icon{width:22px;height:22px;flex:none;fill:none;stroke:var(--public-brand-green);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
      `}</style>
    </div>
  );
}
