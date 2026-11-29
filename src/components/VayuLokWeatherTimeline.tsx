import React, { useState } from 'react';
import Image from 'next/image';
import type { WeatherHour } from './VayuLokLive.types';

const METRICS = [
  { key: 'temp', label: 'Temperature', unit: '°C' },
  { key: 'rainMm', label: 'Precipitation', unit: 'mm' },
  { key: 'rainProb', label: 'Rain chance', unit: '%' },
  { key: 'uv', label: 'UV index', unit: '' },
  { key: 'humidity', label: 'Humidity', unit: '%' },
  { key: 'pressureHpa', label: 'Pressure', unit: 'hPa' },
  { key: 'windSpeed', label: 'Wind', unit: 'km/h' },
  { key: 'cloudCover', label: 'Cloud cover', unit: '%' },
] as const;
type Metric = typeof METRICS[number]['key'];

function finite( value: unknown ): value is number {
  return typeof value === 'number' && Number.isFinite( value );
}

export function timelineValue( row: WeatherHour, metric: Metric ): number | null {
  const value = row[ metric ];
  if ( !finite( value ) ) return null;
  if ( metric === 'windSpeed' ) {
    if ( row.windUnit === 'mph' ) return value * 1.609344;
    if ( row.windUnit === 'm/s' ) return value * 3.6;
    if ( row.windUnit && row.windUnit !== 'km/h' ) return null;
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
  const low = valid.length ? Math.min( ...valid ) : 0;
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
    const x = end === start ? 160 : 14 + ( row.time - start ) / ( end - start ) * 292;
    const y = span === 0 ? 58 : 100 - ( value - low ) / span * 84;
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

function numberLabel( value: number, unit: string ) {
  return new Intl.NumberFormat( 'en-IN', { maximumFractionDigits: 2 } ).format( value ) + ( unit ? ' ' + unit : '' );
}

interface Props {
  rows: WeatherHour[];
  selectedIndex: number | null;
  onSelect: ( index: number ) => void;
  formatTime: ( timestamp: number ) => string;
  history?: boolean;
}

/** Presentation only: selecting a metric, an hour, or a chart point never fetches data. */
export default function VayuLokWeatherTimeline( { rows, selectedIndex, onSelect, formatTime, history = false }: Props ) {
  const [ chosenMetric, setChosenMetric ] = useState<Metric>( 'temp' );
  const index = selectedTimelineIndex( rows.length, selectedIndex, history );
  const available = METRICS.filter( metric => rows.some( row => timelineValue( row, metric.key ) !== null ) );
  const metric = available.find( item => item.key === chosenMetric ) || available[ 0 ];
  const series = metric ? weatherTimelineSeries( rows, metric.key ) : null;
  const row = index === null ? undefined : rows[ index ];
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
    add( 'Relative humidity', row.humidity, '%' );
    add( 'UV index', row.uv, '' );
    add( 'Air pressure', row.pressureHpa, 'hPa' );
    add( 'Precipitation', row.rainMm, 'mm' );
    add( 'Rain chance', row.rainProb, '%' );
    add( 'Wind', timelineValue( row, 'windSpeed' ), 'km/h' );
    add( 'Gust', row.windGust, row.windUnit || 'km/h' );
    add( 'Dew point', row.dewPoint, '°C' );
    add( 'Wet bulb', row.wetBulb, '°C' );
    add( 'Storm chance', row.stormProb, '%' );
    add( 'Ice thickness', row.iceThicknessMm, 'mm' );
    if ( row.windDir ) details.push( { label: 'Wind direction', value: row.windDir + ( finite( row.windDeg ) ? ' · ' + row.windDeg + '°' : '' ) } );
    if ( row.precipitationType ) details.push( { label: 'Precipitation type', value: row.precipitationType.replace( /_/g, ' ' ) } );
  }
  if ( !row || index === null ) return <p className="vl-timeline-empty" role="status">Hourly readings are not available yet.</p>;
  return (
    <div className="vl-timeline">
      <div className="vl-timeline-hours" role="group" aria-label={ history ? 'Select a historical hour' : 'Select a forecast hour' }>
        { rows.map( ( hour, i ) => (
          <button type="button" key={ hour.time + ':' + i } className={ index === i ? 'is-active' : '' } aria-pressed={ index === i } onClick={ () => onSelect( i ) }>
            <span data-wc-no-translate="true">{ formatTime( hour.time ) }</span>
            { hour.icon && <Image src={ hour.icon + '.svg' } alt="" width={ 30 } height={ 30 } unoptimized loading="lazy" aria-hidden="true" /> }
            { finite( hour.temp ) && <strong data-wc-no-translate="true">{ hour.temp }°C</strong> }
            { hour.condition && <small>{ hour.condition }</small> }
            { finite( hour.windSpeed ) && <small data-wc-no-translate="true">{ numberLabel( hour.windSpeed, hour.windUnit || 'km/h' ) }{ hour.windDir ? ' ' + hour.windDir : '' }</small> }
          </button>
        ) ) }
      </div>
      { metric && series && (
        <>
          <div className="vl-timeline-metrics" role="group" aria-label="Chart measurement">
            { available.map( item => <button key={ item.key } type="button" aria-pressed={ item.key === metric.key } className={ item.key === metric.key ? 'is-active' : '' } onClick={ () => setChosenMetric( item.key ) }>{ item.label }</button> ) }
          </div>
          <div className="vl-timeline-chart">
            <div className="vl-timeline-chart-title"><strong>{ metric.label }</strong><span data-wc-no-translate="true">{ selected ? numberLabel( selected.value, metric.unit ) : 'Not reported' }</span></div>
            <svg viewBox="0 0 320 116" width="100%" aria-hidden="true" focusable="false">
              { [ 16, 58, 100 ].map( y => <line key={ y } x1="14" x2="306" y1={ y } y2={ y } stroke="currentColor" opacity=".12" strokeDasharray="3 4" /> ) }
              { selected && <rect x={ selected.x - 5 } y="7" width="10" height="103" rx="4" fill="var(--lime)" opacity=".5" /> }
              <path d={ series.path } fill="none" stroke="var(--green)" strokeWidth="2" strokeLinejoin="round" />
              { series.points.map( ( point, i ) => point && <circle key={ i } cx={ point.x } cy={ point.y } r={ index === i ? 4.5 : 2 } fill={ index === i ? 'var(--green)' : 'var(--lime)' } stroke="var(--green)" strokeWidth="1" /> ) }
            </svg>
            <div className="vl-timeline-chart-scale" data-wc-no-translate="true"><span>{ numberLabel( series.low, metric.unit ) } min</span><span>{ numberLabel( series.high, metric.unit ) } max</span></div>
          </div>
        </>
      ) }
      <label className="vl-timeline-scrubber">
        <span>Inspect hour <strong data-wc-no-translate="true">{ index + 1 } / { rows.length }</strong></span>
        <input type="range" min="0" max={ rows.length - 1 } step="1" value={ index } disabled={ rows.length < 2 } onChange={ event => onSelect( Number( event.currentTarget.value ) ) } aria-valuetext={ formatTime( row.time ) } />
      </label>
      <div className="vl-timeline-selected" aria-live="polite">
        <strong data-wc-no-translate="true">{ formatTime( row.time ) }</strong>
        { row.condition && <span>{ row.condition }</span> }
      </div>
      { details.length ? <ul className="vl-timeline-detail">{ details.map( item => <li key={ item.label }><span>{ item.label }</span><strong data-wc-no-translate="true">{ item.value }</strong></li> ) }</ul> : <p role="status">No additional readings for this hour.</p> }
      <style jsx>{`
        .vl-timeline{min-width:0;display:grid;gap:12px;margin-top:12px}
        .vl-timeline-hours{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:thin;min-width:0;padding-bottom:8px}
        .vl-timeline-hours button{flex:0 0 104px;min-height:var(--tap-min);display:flex;flex-direction:column;align-items:center;gap:5px;scroll-snap-align:start;border:1px solid var(--hair);border-radius:var(--panel-r);padding:10px 6px;background:#fff;color:var(--heading);text-align:center}
        .vl-timeline-hours button span,.vl-timeline-hours button small{font-size:var(--vl-meta-size);overflow-wrap:anywhere;color:var(--muted)}
        .vl-timeline-hours :global(img){width:30px;height:30px;object-fit:contain}
        .vl-timeline-hours button strong{font-size:var(--vl-data-size)}
        .vl-timeline-hours button.is-active,.vl-timeline-metrics button.is-active{background:#fff;border-color:var(--green);box-shadow:inset 0 -3px 0 var(--lime);color:var(--green)}
        .vl-timeline-metrics{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
        .vl-timeline-metrics button{min-width:var(--tap-min);min-height:var(--tap-min);max-width:100%;border:1px solid var(--hair);border-radius:var(--pill-r);background:#fff;color:var(--green);padding:6px 10px;font-size:var(--vl-meta-size);font-weight:700;overflow-wrap:anywhere}
        .vl-timeline-chart{border:1px solid var(--hair);border-radius:var(--panel-r);padding:12px;min-width:0;color:var(--green)}
        .vl-timeline-chart-title,.vl-timeline-chart-scale,.vl-timeline-scrubber>span{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px;align-items:baseline}
        .vl-timeline-chart-title,.vl-timeline-chart-scale,.vl-timeline-scrubber,.vl-timeline-selected{font-size:var(--vl-meta-size);overflow-wrap:anywhere}
        .vl-timeline-chart-scale{color:var(--muted)}
        .vl-timeline-scrubber{display:grid;gap:4px;min-width:0}
        .vl-timeline-scrubber input{width:100%;min-width:0;min-height:var(--tap-min);accent-color:var(--green)}
        .vl-timeline-selected{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:baseline}
        .vl-timeline-detail{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;list-style:none;padding:0;margin:0}
        .vl-timeline-detail li{display:flex;min-width:0;flex-direction:column;gap:6px;border:1px solid var(--hair);border-radius:var(--panel-r);padding:12px;background:#fff;overflow-wrap:anywhere}
        .vl-timeline-detail li span{color:var(--muted);font-size:var(--vl-meta-size)}
        .vl-timeline-detail li strong{font-size:var(--vl-data-size);color:var(--heading);font-variant-numeric:tabular-nums}
        .vl-timeline button:focus-visible,.vl-timeline input:focus-visible{outline:3px solid var(--green);outline-offset:2px}
        @media(max-width:360px){.vl-timeline-detail{grid-template-columns:minmax(0,1fr)}.vl-timeline-chart{padding:6px}.vl-timeline-hours button{flex-basis:96px}}
      `}</style>
    </div>
  );
}
