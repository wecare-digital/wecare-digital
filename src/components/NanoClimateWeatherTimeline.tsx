import React, { useState } from 'react';
import PublicSearchDropdown from './PublicSearchDropdown';
import NanoClimateTimeSlider from './NanoClimateTimeSlider';
import NanoClimateForecastRail from './NanoClimateForecastRail';
import { ReferenceForecast, ReferenceHistory, WeatherForecastIcon } from './NanoClimateReferenceTimeline';
import Image from 'next/image';
import type { WeatherHour } from './NanoClimateLive.types';
import { timelineIndexAtPointer, moonPhaseLabel, summarizeTimelineValues } from './NanoClimateLive.helpers';
import { climateUnit, formatClimateMeasure, weatherForecastHighlights, type ClimateUnits } from './NanoClimatePresentation';

const METRICS = [
  { key: 'temp', label: 'Temperature', unit: '°C' },
  { key: 'feelsLike', label: 'Feels like', unit: '°C' },
  { key: 'dewPoint', label: 'Dew point', unit: '°C' },
  { key: 'heatIndex', label: 'Heat index', unit: '°C' },
  { key: 'wetBulb', label: 'Wet bulb', unit: '°C' },
  { key: 'windChill', label: 'Wind chill', unit: '°C' },
  { key: 'stormProb', label: 'Thunderstorm chance', unit: '%' },
  { key: 'visibilityKm', label: 'Visibility', unit: 'km' },
  { key: 'rainMm', label: 'Precipitation', unit: 'mm', searchText: 'rain rainfall amount' },
  { key: 'rainProb', label: 'Rain chance', unit: '%', searchText: 'precipitation probability' },
  { key: 'uv', label: 'UV index', unit: '' },
  { key: 'humidity', label: 'Humidity', unit: '%' },
  { key: 'pressureHpa', label: 'Pressure', unit: 'hPa' },
  { key: 'windSpeed', label: 'Wind speed', unit: 'km/h' },
  { key: 'windGust', label: 'Wind gust', unit: 'km/h' },
  { key: 'windDeg', label: 'Wind direction', unit: '°' },
  { key: 'snowMm', label: 'Snow amount', unit: 'mm' },
  { key: 'iceThicknessMm', label: 'Ice thickness', unit: 'mm' },
  { key: 'cloudCover', label: 'Cloud cover', unit: '%' },
] as const;
type Metric = typeof METRICS[number]['key'];

function finite( value: unknown ): value is number {
  return typeof value === 'number' && Number.isFinite( value );
}

export function timelineValue( row: WeatherHour, metric: Metric ): number | null {
  const value = row[ metric ];
  if ( !finite( value ) ) return null;
  if ( metric === 'windSpeed' || metric === 'windGust' ) {
    const unit = metric === 'windGust' ? row.windGustUnit ?? row.windUnit : row.windUnit;
    if ( unit === 'mph' ) return value * 1.609344;
    if ( unit === 'm/s' ) return value * 3.6;
    if ( unit && unit !== 'km/h' ) return null;
  }
  return value;
}

// A missing sample breaks the line. Never substitute zero or interpolate a missing hour.
export function weatherTimelineSeries( rows: WeatherHour[], metric: Metric ) {
  const values = rows.map( row => finite( row.time ) ? timelineValue( row, metric ) : null );
  const valid = values.filter( finite );
  const times = rows.map( row => row.time ).filter( finite );
  const start = times.length ? Math.min( ...times ) : 0;
  const end = times.length ? Math.max( ...times ) : start;
  const low = metric === 'rainMm' ? 0 : valid.length ? Math.min( ...valid ) : 0;
  const high = valid.length ? Math.max( ...valid ) : 0;
  const span = high - low;
  let path = '';
  let previousTime: number | null = null;
  const points = rows.map( ( row, i ) => {
    const value = values[ i ];
    if ( !finite( value ) || !finite( row.time ) ) {
      previousTime = null;
      return null;
    }
    const x = end === start ? 174 : 42 + ( row.time - start ) / ( end - start ) * 264;
    const y = span === 0 ? ( metric === 'rainMm' ? 100 : 58 ) : 100 - ( value - low ) / span * 84;
    const connected = previousTime !== null && row.time > previousTime && row.time - previousTime <= 90 * 60 * 1000;
    path += ( connected ? ' L ' : ' M ' ) + x.toFixed( 2 ) + ' ' + y.toFixed( 2 );
    previousTime = row.time;
    return { x, y, value };
  } );
  return { points, path: path.trim(), low, high, hasValues: valid.length > 0 };
}

export function selectedTimelineIndex( count: number, requested: number | null, history: boolean ): number | null {
  if ( count <= 0 ) return null;
  if ( requested === null || !Number.isInteger( requested ) ) return history ? count - 1 : 0;
  return Math.min( count - 1, Math.max( 0, requested ) );
}

interface Props {
  rows: WeatherHour[];
  units?: ClimateUnits;
  now?: number | null;
  selectedIndex: number | null;
  onSelect: ( index: number ) => void;
  formatTime: ( timestamp: number ) => string;
  history?: boolean;
  forecastStrip?: boolean;
  formatHour?: ( timestamp: number ) => string;
  formatDay?: ( timestamp: number ) => string;
  formatDisplayTime?: ( timestamp: number ) => string;
  formatAxisTime?: ( timestamp: number ) => string;
  formatZone?: ( timestamp: number ) => string;
  metricKey?: string;
  onMetricChange?: ( key: string ) => void;
  periodControl?: React.ReactNode;
}

/** Presentation only: selecting a metric, an hour, or a chart point never fetches data. */
export default function NanoClimateWeatherTimeline( { rows, units = 'metric', now = null, selectedIndex, onSelect, formatTime, history = false, forecastStrip = false, formatHour, formatDay, formatDisplayTime, formatAxisTime, formatZone, metricKey, onMetricChange, periodControl }: Props ) {
  const [ chosenMetric, setChosenMetric ] = useState<Metric>( 'temp' );
  const numberLabel = ( value: number, unit: string, difference = false, withUnit = true ) => formatClimateMeasure( value, unit, units, difference, withUnit );
  const outlook = !history && now !== null ? weatherForecastHighlights( rows, now ) : null;
  const displayTime = formatDisplayTime || formatTime;
  const axisTime = formatAxisTime || displayTime;
  const index = selectedTimelineIndex( rows.length, selectedIndex, history );
  const available = METRICS.filter( metric => rows.some( row => timelineValue( row, metric.key ) !== null ) );
  const metric = available.find( item => item.key === ( metricKey ?? chosenMetric ) ) || available[ 0 ];
  const series = metric ? weatherTimelineSeries( rows, metric.key ) : null;
  const row = index === null ? undefined : rows[ index ];
  const numericValues = series?.points.flatMap( point => point ? [ point.value ] : [] ) || [];
  const summary = summarizeTimelineValues( series?.points.map( point => point?.value ?? null ) || [] );
  const lowest = numericValues.length ? Math.min( ...numericValues ) : null;
  const highest = numericValues.length ? Math.max( ...numericValues ) : null;
  // Close each connected line segment separately; no invented readings across gaps.
  const area = ( series?.path.match( /M [^M]+/g ) || [] ).map( segment => {
    const coordinates = segment.match( /-?\d+(?:\.\d+)?/g ) || [];
    if ( coordinates.length < 4 ) return '';
    return segment.trim() + ' L ' + coordinates[ coordinates.length - 2 ] + ' 100 L ' + coordinates[ 0 ] + ' 100 Z';
  } ).join( ' ' );
  const selected = index === null ? null : series?.points[ index ];
  const details: { label: string; value: string }[] = [];
  if ( row ) {
    const add = ( label: string, value: unknown, unit: string ) => {
      if ( finite( value ) ) details.push( { label, value: numberLabel( value, unit ) } );
    };
    add( 'Temperature', row.temp, '°C' );
    add( 'Feels like', row.feelsLike, '°C' );
    add( 'Wind chill', row.windChill, '°C' );
    add( 'Heat index', row.heatIndex, '°C' );
    add( 'Visibility', row.visibilityKm, 'km' );
    add( 'Cloud cover', row.cloudCover, '%' );
    add( 'Humidity', row.humidity, '%' );
    add( 'UV index', row.uv, '' );
    add( 'Air pressure', row.pressureHpa, 'hPa' );
    add( 'Precipitation', row.rainMm, 'mm' );
    add( 'Snow amount', row.snowMm, 'mm' );
    add( 'Rain chance', row.rainProb, '%' );
    add( 'Wind', timelineValue( row, 'windSpeed' ), 'km/h' );
    add( 'Gust', timelineValue( row, 'windGust' ), 'km/h' );
    add( 'Dew point', row.dewPoint, '°C' );
    add( 'Wet bulb', row.wetBulb, '°C' );
    add( 'Storm chance', row.stormProb, '%' );
    add( 'Ice thickness', row.iceThicknessMm, 'mm' );
    if ( row.windDir ) details.push( { label: 'Wind direction', value: row.windDir + ( finite( row.windDeg ) ? ' · ' + row.windDeg + '°' : '' ) } );
    if ( typeof row.isDaytime === 'boolean' ) details.push( { label: 'Daypart', value: row.isDaytime ? 'Daytime' : 'Nighttime' } );
    if ( row.precipitationType ) details.push( { label: 'Precipitation type', value: moonPhaseLabel( row.precipitationType ) } );
  }
  if ( !row || index === null ) return <p className="vl-timeline-empty" role="status">Hourly data unavailable</p>;
  if ( periodControl !== undefined ) {
    const formatValue = ( value: number | null, withUnit = true ) => value === null || !metric ? '—' : numberLabel( value, metric.unit, false, withUnit );
    const options = available.map( item => ( { ...item, unit: climateUnit( item.unit, units ) } ) );
    const change = ( key: string ) => onMetricChange ? onMetricChange( key ) : setChosenMetric( key as Metric );
    if ( history ) return <ReferenceHistory period={ periodControl } metrics={ options } metricKey={ metric?.key } onMetricChange={ change } rows={ rows.map( point => ( { time: point.time, value: metric ? timelineValue( point, metric.key ) : null } ) ) } index={ index } onSelect={ onSelect } formatTime={ displayTime } formatValue={ formatValue } formatDelta={ value => metric ? numberLabel( value, metric.unit, true ) : '—' } circular={ metric?.key === 'windDeg' } amount={ metric?.key === 'rainMm' || metric?.key === 'snowMm' } />;
    const cards = rows.map( point => {
      const v = metric ? timelineValue( point, metric.key ) : null;
      return { id: point.time, date: formatDay?.( point.time ), heading: formatHour?.( point.time ) || formatTime( point.time ),
        value: formatValue( v ), note: point.condition,
        icon: <WeatherForecastIcon condition={ point.condition } isDay={ point.isDaytime } fallback={ point.icon ? <Image className="nc-v10-weather-icon" src={ point.icon + '.svg' } alt="" aria-hidden="true" width={ 30 } height={ 30 } unoptimized /> : undefined } />,
        progress: metric?.unit === '%' && v !== null ? { offset: 0, width: v } : undefined };
    } );
    return <ReferenceForecast period={ periodControl } metrics={ options } metricKey={ metric?.key } onMetricChange={ change } cards={ cards } index={ index } onSelect={ onSelect } detailTitle={ formatTime( row.time ) } detailSubtitle={ [ typeof row.isDaytime === 'boolean' ? ( row.isDaytime ? 'Daytime' : 'Nighttime' ) : '', row.condition ].filter( Boolean ).join( ' · ' ) } details={ details.filter( item => item.label !== 'Daypart' ) } label="Hourly weather forecast" />;
  }
  const chooseChartTime = ( event: React.PointerEvent<SVGSVGElement> ) => {
    const next = timelineIndexAtPointer( rows, event.currentTarget, event.clientX, event.clientY );
    if ( next !== null && next !== index ) onSelect( next );
  };
  // Scroll every available hour; the chart and slider share the same selection.
  return (
    <div className="vl-timeline">
      { outlook && outlook.count > 0 && ( outlook.temp || outlook.rain || outlook.wind || outlook.humidity || outlook.rainWindows.length ) && <details className="vl-weather-outlook">
        <summary>Forecast outlook</summary>
        <dl>
          { outlook.temp && <div><dt>Temperature range</dt><dd>{ numberLabel( outlook.temp.low.value, '°C' ) } – { numberLabel( outlook.temp.high.value, '°C' ) }</dd></div> }
          { outlook.temp && outlook.temp.count > 1 && <div><dt>First-to-last forecast change</dt><dd>{ outlook.temp.last.value > outlook.temp.first.value ? '+' : '' }{ numberLabel( outlook.temp.last.value - outlook.temp.first.value, '°C', true ) }</dd></div> }
          { outlook.humidity && <div><dt>Humidity range</dt><dd>{ outlook.humidity.low.value }% – { outlook.humidity.high.value }%</dd></div> }
          { outlook.rain && <div><dt>Peak rain chance</dt><dd>{ outlook.rain.high.value }% · { formatTime( outlook.rain.high.time ) }</dd></div> }
          { outlook.wind && <div><dt>Peak reported wind</dt><dd>{ numberLabel( outlook.wind.high.value, 'km/h' ) } · { formatTime( outlook.wind.high.time ) }</dd></div> }
          { outlook.rainWindows.length > 0 && <div><dt>Forecast precipitation windows</dt><dd>{ outlook.rainWindows.slice( 0, 3 ).map( window => <span key={ window.start }>{ formatTime( window.start ) } – { formatTime( window.end ) }</span> ) }{ outlook.rainWindows.length > 3 && <span>+ { outlook.rainWindows.length - 3 } more</span> }</dd></div> }
        </dl>
        <p>Based only on the reported future hours for this selection; unreported hours are not assumed dry.</p>
      </details> }
      { forecastStrip && !history && (
        <NanoClimateForecastRail label="Hourly weather forecast" selected={ index }><div className="vl-timeline-forecast-strip">
          { rows.map( ( hour, hourIndex ) => {
            const label = formatTime( hour.time );
            const hourValue = metric ? timelineValue( hour, metric.key ) : null;
            return (
              <button type="button" key={ hourIndex } aria-pressed={ index === hourIndex } aria-label={ [ label, hour.condition, metric?.label, hourValue === null || !metric ? 'Not reported' : numberLabel( hourValue, metric.unit ) ].filter( Boolean ).join( ', ' ) } title={ label } onClick={ () => onSelect( hourIndex ) }>
                { formatDay && <span className="vl-hour-date" data-wc-no-translate="true">{ hourIndex === 0 || formatDay( hour.time ) !== formatDay( rows[ hourIndex - 1 ].time ) ? formatDay( hour.time ) : '\u00a0' }</span> }
                <span data-wc-no-translate="true">{ formatHour && finite( hour.time ) ? formatHour( hour.time ) : label }</span>
                { hour.icon ? <Image src={ hour.icon + '.svg' } alt="" width={ 30 } height={ 30 } unoptimized loading="lazy" aria-hidden="true" /> : <span className="vl-timeline-hour-icon-spacer" aria-hidden="true" /> }
                <strong data-wc-no-translate="true">{ hourValue === null ? '—' : numberLabel( hourValue, metric?.unit || '', false, false ) }</strong>
                { metric && <span>{ climateUnit( metric.unit, units ) || metric.label }</span> }
              </button>
            );
          } ) }
        </div></NanoClimateForecastRail>
      ) }
      { metric && series && (
        <>
          <div className="vl-timeline-metric-label"><span className="vl-timeline-chart-label">Metric</span>{ formatZone && <small>{ formatZone( row.time ) }</small> }</div>
          <PublicSearchDropdown label="Weather conditions" searchPlaceholder="Search weather conditions" options={ available.map( item => ( { ...item, unit: climateUnit( item.unit, units ) } ) ) } value={ metric.key } onChange={ key => onMetricChange ? onMetricChange( key ) : setChosenMetric( key as Metric ) } />
          <div className={ history ? 'vl-timeline-chart is-history' : 'vl-timeline-chart' }>
            <div className="vl-timeline-chart-title" aria-live="polite"><strong data-wc-no-translate="true">{ selected ? numberLabel( selected.value, metric.unit ) : '—' }</strong><span>Selected · { displayTime( row.time ) }</span></div>
            <div className="vl-weather-analysis-layout">
              <div className="vl-weather-analysis-plot">
            <svg className="vl-timeline-plot" viewBox="0 0 320 116" width="100%" aria-hidden="true" focusable="false" onPointerDown={ chooseChartTime } onPointerMove={ event => { if ( event.buttons & 1 ) chooseChartTime( event ); } }>
              { [ 16, 58, 100 ].map( ( y, i ) => <g key={ y }><line x1="42" x2="306" y1={ y } y2={ y } stroke="currentColor" opacity=".12" strokeDasharray="3 4" /><text x="38" y={ y + 3 } textAnchor="end" fontSize="9" fill="var(--muted)">{ numberLabel( series.high - ( series.high - series.low ) * i / 2, metric.unit, false, false ) }</text></g> ) }
              { selected && <rect x={ selected.x - 5 } y="7" width="10" height="103" rx="4" fill="var(--lime)" opacity=".5" /> }
              { metric.key === 'rainMm' ? series.points.map( ( point, i ) => point && <rect key={ i } x={ point.x - Math.min( 5, 100 / rows.length ) } y={ point.y } width={ Math.min( 10, 200 / rows.length ) } height={ Math.max( 0, 100 - point.y ) } rx="1" fill={ index === i ? 'var(--green)' : 'var(--lime)' }><title>{ formatTime( rows[i].time ) } · { numberLabel( point.value, metric.unit ) }</title></rect> ) : <>
                <path d={ area } fill="var(--public-brand-green)" opacity=".08" />
                <path d={ series.path } fill="none" stroke="var(--green)" strokeWidth="2" strokeLinejoin="round" />
                { series.points.map( ( point, i ) => point && ( rows.length <= 24 || index === i ) && <circle key={ i } cx={ point.x } cy={ point.y } r={ index === i ? 4.5 : 2 } fill={ index === i ? 'var(--lime)' : '#fff' } stroke="var(--green)" strokeWidth="1"><title>{ formatTime( rows[i].time ) } · { numberLabel( point.value, metric.unit ) }</title></circle> ) }
              </> }
            </svg>
            <div className="vl-timeline-chart-scale" data-wc-no-translate="true"><span>{ axisTime( rows[ 0 ].time ) }</span><span>{ axisTime( rows[ rows.length - 1 ].time ) }</span></div>
              </div>
              <div className="vl-weather-analysis-stats">
            { lowest !== null && highest !== null && <div className="vl-timeline-chart-scale vl-timeline-extrema"><span>Lowest <strong>{ numberLabel( lowest, metric.unit ) }</strong><small>{ displayTime( rows[ series.points.findIndex( point => point?.value === lowest ) ].time ) }</small></span><span>Highest <strong>{ numberLabel( highest, metric.unit ) }</strong><small>{ displayTime( rows[ series.points.findIndex( point => point?.value === highest ) ].time ) }</small></span></div> }
            { summary.count > 0 && <div className="vl-weather-period-summary">
              <span>Reported readings <strong>{ summary.count } / { rows.length }</strong></span>
              { history && metric.key === 'rainMm' && summary.total !== null && <span>Sum of reported hourly amounts <strong>{ numberLabel( summary.total, metric.unit ) }</strong></span> }
              { history && metric.key !== 'rainMm' && summary.mean !== null && <span>Mean of reported readings <strong>{ numberLabel( summary.mean, metric.unit ) }</strong></span> }
              { history && metric.key !== 'rainMm' && summary.change !== null && <span>First-to-last change <strong>{ ( summary.change > 0 ? '+' : '' ) + numberLabel( summary.change, metric.unit === '%' ? 'pp' : metric.unit, true ) }</strong></span> }
            </div> }
              </div>
            </div>
          </div>
        </>
      ) }
      { ( history || !forecastStrip ) && <div className="vl-timeline-scrubber">
        <NanoClimateTimeSlider index={ index } count={ rows.length } onSelect={ onSelect } valueText={ formatTime( row.time ) + ( metric && selected ? ', ' + numberLabel( selected.value, metric.unit ) : '' ) } />
      </div> }
      <details className={ history ? 'vl-timeline-selected is-history' : 'vl-timeline-selected' }>
        <summary>More conditions{ !metric && ' · ' + displayTime( row.time ) }</summary>
        <div className="vl-timeline-condition">
          { row.icon && <Image src={ row.icon + '.svg' } alt="" width={ 30 } height={ 30 } unoptimized loading="lazy" aria-hidden="true" /> }
          { row.condition && <span>{ row.condition }</span> }
        </div>
        { details.some( item => item.label !== metric?.label ) ? <ul className={ history ? 'vl-timeline-detail is-history' : 'vl-timeline-detail' }>{ details.filter( item => item.label !== metric?.label ).map( item => <li key={ item.label }><span>{ item.label }</span><strong data-wc-no-translate="true">{ item.value }</strong></li> ) }</ul> : <p role="status">No additional data</p> }
      </details>
      <style jsx>{`
        .vl-timeline{min-width:0;display:grid;gap:12px;margin-top:12px}
        .vl-timeline-hours{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:thin;min-width:0;padding-bottom:8px}
        .vl-timeline-hours button{flex:0 0 104px;min-height:var(--tap-min);display:flex;flex-direction:column;align-items:center;gap:5px;scroll-snap-align:start;border:1px solid var(--hair);border-radius:var(--panel-r);padding:10px 6px;background:#fff;color:var(--heading);text-align:center}
        .vl-timeline-hours button span,.vl-timeline-hours button small{font-size:var(--vl-meta-size);overflow-wrap:break-word;color:var(--muted)}
        .vl-timeline-hours :global(img){width:30px;height:30px;object-fit:contain}
        .vl-timeline-hours button strong{font-size:var(--vl-data-size)}
        .vl-timeline-hours button.is-active,.vl-timeline-metrics button.is-active{background:#fff;border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime);color:var(--green)}
        .vl-timeline-metrics{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
        .vl-timeline-metrics button{min-width:var(--tap-min);min-height:var(--tap-min);max-width:100%;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;color:var(--green);padding:6px 10px;font-size:var(--vl-meta-size);font-weight:700;overflow-wrap:break-word}
        .vl-timeline-chart{border:1px solid var(--hair);border-radius:var(--panel-r);padding:12px;min-width:0;color:var(--green)}
        .vl-timeline-chart-title,.vl-timeline-chart-scale,.vl-timeline-scrubber>span{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px;align-items:baseline}
        .vl-timeline-chart-title,.vl-timeline-chart-scale,.vl-timeline-scrubber,.vl-timeline-selected{font-size:var(--vl-meta-size);overflow-wrap:break-word}
        .vl-timeline-chart-scale{color:var(--muted)}
        .vl-timeline-scrubber{display:grid;gap:0;min-width:0}
        .vl-timeline-selected{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}
        .vl-timeline-detail{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;list-style:none;padding:0;margin:0}
        .vl-timeline-detail li{display:flex;min-width:0;flex-direction:column;gap:6px;border:1px solid var(--hair);border-radius:var(--panel-r);padding:12px;background:#fff;overflow-wrap:break-word}
        .vl-timeline-detail li span{color:var(--muted);font-size:var(--vl-meta-size)}
        .vl-timeline-detail li strong{font-size:var(--vl-data-size);color:var(--heading);font-variant-numeric:tabular-nums}
        .vl-timeline button:focus-visible,.vl-timeline input:focus-visible{outline:3px solid var(--green);outline-offset:2px}
        @media(max-width:360px){.vl-timeline-detail{grid-template-columns:minmax(0,1fr)}.vl-timeline-chart{padding:6px}.vl-timeline-hours button{flex-basis:96px}}

        .vl-timeline-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
        .vl-timeline-metrics button{min-width:0;border-radius:8px;font-weight:600}
        .vl-timeline-chart{background:#fff;color:var(--green)}
        .vl-timeline-chart-title{flex-direction:column;align-items:flex-start;gap:6px;margin-bottom:12px}
        .vl-timeline-chart-title span{color:var(--muted)}
        .vl-timeline-chart-title strong{font-size:var(--vl-data-size);color:var(--green);font-variant-numeric:tabular-nums}
        .vl-timeline-bars{padding-top:8px;gap:5px}
        .vl-timeline-bars button{flex:0 0 68px;min-width:68px;gap:6px;border:1px solid transparent;border-radius:8px;padding:6px 4px;background:#fff;color:var(--green)}
        .vl-timeline-bars button.is-active{border-color:var(--green);background:#fff;box-shadow:inset 0 -3px 0 var(--lime)}
        .vl-timeline-bars button strong{font-size:var(--vl-meta-size);font-variant-numeric:tabular-nums}
        .vl-timeline-bar-track{position:relative;display:block;width:100%;height:94px;background:#fff}
        .vl-timeline-zero{position:absolute;left:0;right:0;border-top:1px solid var(--hair)}
        .vl-timeline-bar{position:absolute;inset-inline:19%;background:var(--green);border-radius:3px;display:block}
        .vl-timeline-selected{border:1px solid var(--hair);border-radius:8px;padding:10px;align-items:center}
        .vl-timeline-detail{grid-template-columns:repeat(2,minmax(0,1fr))}
        @media(max-width:279px){.vl-timeline-metrics,.vl-timeline-detail{grid-template-columns:1fr}}
        .vl-timeline-bars{scrollbar-color:var(--green) #fff;touch-action:pan-x pan-y pinch-zoom;overscroll-behavior-x:contain}
        .vl-timeline-bars button{flex-basis:56px;min-width:56px}
        .vl-timeline-bar-track{height:112px;background:repeating-linear-gradient(to top,var(--hair) 0 1px,transparent 1px 25%)}
        .vl-timeline-rail-hint{margin:5px 0 0;font-size:var(--vl-meta-size);color:var(--muted);line-height:1.4}
        .vl-timeline-metric-select{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:var(--public-supporting-size);border-bottom:1px solid var(--hair)}
        .vl-timeline-metric-select select{font:inherit;color:var(--green);min-height:var(--tap-min);max-width:100%;border:0;background:#fff}
        .vl-timeline-chart{border:0;padding:0}
        .vl-timeline-chart-title strong{font-size:var(--vl-metric-size,var(--public-section-size));font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking)}
        .vl-timeline-detail li{border:0;border-top:1px solid var(--hair);border-radius:0;padding:9px 0}
        .vl-timeline-selected{border:0;padding:0}

        .vl-timeline-chart-scale>span{min-width:0}.vl-timeline-chart-scale>span small{display:block;margin-top:3px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        .vl-timeline-chart-label{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--muted)}
        .vl-timeline-plot{cursor:crosshair;touch-action:pan-y pinch-zoom}
        .vl-timeline-chart-title{flex-direction:row;align-items:baseline;gap:8px}
        .vl-timeline-selected h4{margin:0;color:var(--green);font-size:var(--vl-card-heading-size,var(--public-card-size));font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);flex-basis:100%}
        .vl-timeline-detail{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
        .vl-timeline-detail li{border:0;border-radius:8px;padding:10px;min-width:0}
        .vl-timeline-detail li.is-selected{background:var(--public-hover-surface)}
        .vl-timeline-detail li strong{color:var(--green)}
        @media(max-width:480px){.vl-timeline-detail{grid-template-columns:repeat(2,minmax(0,1fr))}.vl-timeline-detail li{padding:8px 6px}}
        @media(max-width:279px){.vl-timeline-detail{grid-template-columns:minmax(0,1fr)}}
        /* History-only presentation, leaving the forecast strip and chart intact. */
        .vl-timeline-extrema strong{font-weight:inherit}
        .vl-timeline-chart.is-history{display:grid;gap:16px;background:var(--public-bg);color:var(--public-brand-green)}
        .vl-timeline-chart.is-history .vl-timeline-chart-title{flex-direction:column;align-items:flex-start;gap:6px;margin:0}
        .vl-timeline-chart.is-history .vl-timeline-chart-title>strong{font-size:var(--public-hero-size);font-weight:var(--public-hero-weight);line-height:var(--public-hero-leading);letter-spacing:var(--public-hero-tracking)}
        .vl-timeline-chart.is-history .vl-timeline-plot{display:block;min-width:0}
        .vl-timeline-chart.is-history .vl-timeline-extrema{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px;order:1;border-top:1px solid var(--public-hairline);padding-top:16px}
        .vl-timeline-chart.is-history .vl-timeline-extrema strong{display:block;margin:4px 0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-timeline-selected.is-history h4{color:var(--public-heading);text-wrap:balance}
        .vl-timeline-detail.is-history li{border:0;border-radius:0;padding:8px 0}
        .vl-timeline-detail.is-history li>strong{font-weight:var(--public-card-weight);color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-timeline-detail.is-history li.is-selected{background:transparent;box-shadow:inset 0 -2px 0 var(--public-brand-lime)}
        @media(max-width:767px){.vl-timeline-chart.is-history .vl-timeline-chart-title>strong{font-size:var(--public-mobile-hero-size)}.vl-timeline-chart.is-history .vl-timeline-extrema strong{font-size:var(--public-mobile-card-size)}}
        @media(max-width:279px){.vl-timeline-chart.is-history .vl-timeline-extrema{grid-template-columns:1fr}}
        /* The forecast/history panels may be narrow even on desktop. */
        .vl-timeline-detail{grid-template-columns:repeat(auto-fit,minmax(min(100%,116px),1fr))}
        .vl-timeline-chart-title{flex-wrap:wrap;min-width:0}
        .vl-timeline-chart-title>*,.vl-timeline-chart-scale>span,.vl-timeline-selected h4,.vl-timeline-detail li>span,.vl-timeline-detail li>strong{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;word-break:normal}
        .vl-timeline-chart-title strong{font-size:var(--public-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking)}
        .vl-timeline-detail li>strong{font-size:var(--public-data-size);line-height:1.4;letter-spacing:0}
        .vl-timeline-detail li>span{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));line-height:1.4}
        .vl-timeline-forecast-strip{display:flex;width:max-content;max-width:none;gap:8px;align-items:stretch}
        .vl-timeline-forecast-strip button{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:8px;width:88px;flex:0 0 88px;scroll-snap-align:start;min-width:0;min-height:var(--tap-min);padding:10px 4px;border:0;border-radius:0;background:var(--public-bg);color:var(--public-heading);font-family:inherit;text-align:center;cursor:pointer;overflow-wrap:anywhere}
        .vl-timeline-forecast-strip button>span{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:var(--public-body-weight);line-height:var(--public-body-leading);color:var(--public-muted)}
        .vl-timeline-forecast-strip button>strong{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);font-variant-numeric:tabular-nums}
        .vl-timeline-forecast-strip button[aria-pressed=true]{box-shadow:inset 0 -3px 0 var(--public-brand-lime)}
        .vl-timeline-forecast-strip button:hover{background:var(--public-hover-surface)}
        .vl-timeline-hour-icon-spacer{display:block;width:30px;height:30px}
        @media(forced-colors:active){.vl-timeline-forecast-strip button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-2px}}



        .vl-timeline-metric-label{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;color:var(--public-muted);font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        .vl-timeline-metric-label small{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));overflow-wrap:anywhere}
        .vl-hour-date{min-height:1.3em;font-weight:600}
        .vl-timeline{gap:8px;margin-top:8px}.vl-timeline-forecast-strip button{width:72px;flex-basis:72px;padding:6px 3px;gap:4px}.vl-timeline-forecast-strip button>strong{font-size:var(--vl-forecast-value,18px)}.vl-timeline-chart-title strong,.vl-timeline-chart.is-history .vl-timeline-chart-title>strong{font-size:var(--vl-reading-value,22px);letter-spacing:-.02em}.vl-timeline-selected,.vl-timeline-selected.is-history{display:block;padding:8px 0 0;margin:0;border:0;border-top:1px solid var(--public-hairline);background:transparent;border-radius:0}.vl-timeline-selected>summary{min-height:44px;display:list-item;padding:12px 0;color:var(--public-brand-green);font-size:var(--public-supporting-size);font-weight:600;cursor:pointer}.vl-timeline-condition{display:flex;align-items:center;gap:6px}.vl-timeline-detail{margin-top:6px}
        .vl-weather-period-summary{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-body);min-width:0;overflow-wrap:anywhere}
        .vl-weather-period-summary strong{color:var(--public-heading);font-variant-numeric:tabular-nums}
        .vl-timeline-chart.is-history .vl-weather-period-summary{order:1}
        .vl-weather-outlook{border-block:1px solid var(--public-hairline);padding:4px 0;min-width:0;color:var(--public-body)}.vl-weather-outlook summary{min-height:44px;padding:10px 0;box-sizing:border-box;cursor:pointer;font-size:var(--public-supporting-size);font-weight:600;color:var(--public-brand-green)}.vl-weather-outlook summary:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}.vl-weather-outlook dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:10px;margin:8px 0}.vl-weather-outlook dt,.vl-weather-outlook p{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));line-height:1.5;color:var(--public-body)}.vl-weather-outlook dd{margin:4px 0;font-size:var(--public-supporting-size);font-weight:600;overflow-wrap:anywhere}.vl-weather-outlook dd span{display:block;margin-bottom:4px}
        .vl-weather-analysis-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}
        .vl-weather-analysis-plot,.vl-weather-analysis-stats{display:grid;gap:8px;min-width:0;align-content:start}
        .vl-weather-analysis-plot .vl-timeline-plot{display:block;max-width:100%;height:auto}
        .vl-weather-analysis-stats .vl-timeline-extrema,.vl-timeline-chart.is-history .vl-weather-analysis-stats .vl-timeline-extrema{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;border:0;padding:0;margin:0;order:0}
        .vl-weather-analysis-stats .vl-timeline-extrema strong{display:block;font-size:var(--public-card-size);line-height:var(--public-card-leading);color:var(--public-brand-green);margin:4px 0;font-weight:var(--public-card-weight)}
        .vl-weather-analysis-stats .vl-weather-period-summary{display:grid;gap:8px;padding:12px 0 0;border-top:1px solid var(--public-hairline)}
        @media(min-width:1101px){.vl-weather-analysis-layout{grid-template-columns:minmax(0,1.85fr) minmax(0,1fr);align-items:center;gap:24px}.vl-weather-analysis-stats{border-inline-start:1px solid var(--public-hairline);padding-inline-start:24px}}
        @media(max-width:340px){.vl-weather-analysis-stats .vl-timeline-extrema,.vl-timeline-chart.is-history .vl-weather-analysis-stats .vl-timeline-extrema{grid-template-columns:minmax(0,1fr)}}

      `}</style>
    </div>
  );
}
