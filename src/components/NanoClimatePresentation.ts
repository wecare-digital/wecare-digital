import type { AirPoint, AirState, WeatherHour, WeatherState } from './NanoClimateLive.types';
import { apiTimestamp } from './NanoClimateLive.helpers';

export type ClimateUnits = 'metric' | 'imperial';
export const CLIMATE_UNITS_KEY = 'nano_climate_units_v1';
export const finiteClimate = ( value: unknown ): value is number => typeof value === 'number' && Number.isFinite( value );

export function climateMeasure( value: number, unit: string, units: ClimateUnits, difference = false ) {
  if ( units === 'imperial' ) {
    switch ( unit ) {
      case '°C': return { value: value * 9 / 5 + ( difference ? 0 : 32 ), unit: '°F' };
      case 'km/h': return { value: value / 1.609344, unit: 'mph' };
      case 'm/s': return { value: value * 3600 / 1609.344, unit: 'mph' };
      case 'km': return { value: value / 1.609344, unit: 'mi' };
      case 'mm': return { value: value / 25.4, unit: 'in' };
      case 'hPa': return { value: value / 33.8638866667, unit: 'inHg' };
    }
  } else {
    if ( unit === 'mph' ) return { value: value * 1.609344, unit: 'km/h' };
    if ( unit === 'm/s' ) return { value: value * 3.6, unit: 'km/h' };
  }
  return { value, unit };
}
export function climateNumber( value: number, unit: string ) {
  // Preserve small, nonzero precipitation amounts when converted to inches.
  const magnitude = Math.abs( value );
  if ( ( unit === 'in' || unit === 'mm' ) && magnitude > 0 && magnitude < 0.000001 ) return value.toExponential( 1 );
  const digits = ( unit === 'in' || unit === 'mm' ) && magnitude > 0 ? Math.min( 6, Math.max( 2, Math.ceil( -Math.log10( magnitude ) ) + 1 ) ) : 2;
  return new Intl.NumberFormat( 'en-IN', { maximumFractionDigits: digits } ).format( value );
}
/** Presentation helpers: no values for missing or invalid observations. */
export function humidityPercent( value: unknown ): number | null {
  return finiteClimate( value ) && value >= 0 && value <= 100 ? value : null;
}
export function windCompass( value: unknown ): number | null {
  return finiteClimate( value ) && value >= 0 && value <= 360 ? value % 360 : null;
}
/** WHO UV index display bands, with an open-ended 11+ category. */
export function uvIndicator( value: unknown ) {
  if ( !finiteClimate( value ) || value < 0 ) return null;
  const index = Math.round( value );
  const band = index < 3 ? 0 : index < 6 ? 1 : index < 8 ? 2 : index < 11 ? 3 : 4;
  return { band, label: [ 'Low', 'Moderate', 'High', 'Very high', 'Extreme' ][ band ], position: ( band + .5 ) * 20 };
}

export function climateUnit( unit: string, units: ClimateUnits ) {
  return climateMeasure( 0, unit, units ).unit;
}
export function formatClimateMeasure( value: number | undefined, unit: string, units: ClimateUnits, difference = false, withUnit = true ): string {
  if ( !finiteClimate( value ) ) return '—';
  const result = climateMeasure( value, unit, units, difference );
  return climateNumber( result.value, result.unit ) + ( withUnit && result.unit ? ( result.unit.startsWith( '°' ) || result.unit === '%' ? '' : ' ' ) + result.unit : '' );
}

/**
 * Documented reading palettes, not map-tile palettes. Keep the source index
 * internal to the current panel; the displayed endpoints identify its scale.
 * https://developers.google.com/maps/documentation/air-quality/laqis
 */
export function currentAirDial( index: string | undefined, value: number ) {
  const scale = index === 'ind_cpcb' ? {
    maximum: 500, direction: 'Lower is better',
    stops: [ 0, 50.5, 100.5, 200.5, 300.5, 400.5, 500 ],
    colors: [ '#00B050', '#92D050', '#FFFF00', '#FF6500', '#FF0000', '#C00000' ],
  } : index === 'uaqi' ? {
    maximum: 100, direction: 'Higher is better',
    stops: [ 0, .5, 19.5, 39.5, 59.5, 79.5, 100 ],
    colors: [ '#800000', '#FF0000', '#FF8C00', '#FFFF00', '#84CF33', '#009E3A' ],
  } : null;
  if ( !scale || !finiteClimate( value ) || value < 0 || value > scale.maximum ) return null;
  const point = ( fraction: number ) => {
    const angle = Math.PI * ( 1 - fraction );
    return { x: 160 + 136 * Math.cos( angle ), y: 158 - 136 * Math.sin( angle ) };
  };
  const segments = scale.colors.map( ( color, i ) => {
    const from = point( scale.stops[i] / scale.maximum );
    const to = point( scale.stops[i + 1] / scale.maximum );
    return { color, path: 'M' + from.x + ' ' + from.y + ' A136 136 0 0 1 ' + to.x + ' ' + to.y };
  } );
  return { maximum: scale.maximum, direction: scale.direction, segments, marker: point( value / scale.maximum ) };
}

/** Never use a daily response from a different request location. */
export function dailyRowsForLocation<T>( result: { key: string; rows: T[] } | null, key: string ): T[] {
  return result?.key === key ? result.rows : [];
}

/** A forecast range is for the selected location's civil date, not the past
 * 24 hours. Never imply a current reading is in-range when it is not. */
export function currentTemperatureRange( current: number | undefined, low: number | undefined, high: number | undefined ) {
  if ( !finiteClimate( low ) || !finiteClimate( high ) || low > high ) return null;
  const fraction = finiteClimate( current ) && current >= low && current <= high && high > low ? ( current - low ) / ( high - low ) : null;
  return { low, high, fraction };
}

export function airIndexValue( point: AirPoint | AirState, index: string ): number | null {
  let value: number | undefined;
  if ( 'time' in point ) {
    if ( index === 'uaqi' ) value = point.universalAqi ?? ( point.indexCode === index ? point.aqi : undefined );
    else if ( point.indexCode === index ) value = point.aqi;
  } else {
    value = point.indexes?.find( item => item.code === index )?.aqi
      ?? ( index === 'uaqi' ? point.universalIndex?.aqi : undefined )
      ?? ( point.indexCode === index ? point.aqi : undefined );
  }
  if ( !finiteClimate( value ) ) return null;
  if ( index === 'uaqi' && ( value < 0 || value > 100 ) ) return null;
  if ( index === 'ind_cpcb' && ( value < 0 || value > 500 ) ) return null;
  return value;
}

type TimedValue = { time: number; value: number; index: number };
function reported<T extends { time: number }>( rows: readonly T[], valueOf: ( row: T ) => number | null | undefined ): TimedValue[] {
  return rows.flatMap( ( row, index ) => {
    const value = valueOf( row );
    return finiteClimate( row.time ) && finiteClimate( value ) ? [ { time: row.time, value, index } ] : [];
  } ).sort( ( a, b ) => a.time - b.time );
}
function extrema( rows: TimedValue[] ) {
  if ( !rows.length ) return null;
  const low = rows.reduce( ( best, row ) => row.value < best.value ? row : best );
  const high = rows.reduce( ( best, row ) => row.value > best.value ? row : best );
  return { low, high, count: rows.length, first: rows[0], last: rows[rows.length - 1] };
}
export function airForecastHighlights( rows: readonly AirPoint[], index: string, now: number ) {
  if ( !finiteClimate( now ) || ( index !== 'ind_cpcb' && index !== 'uaqi' ) ) return null;
  const summary = extrema( reported( rows, row => row.time >= now ? airIndexValue( row, index ) : null ) );
  if ( !summary || summary.count < 2 ) return null;
  return { best: index === 'uaqi' ? summary.high : summary.low, worst: index === 'uaqi' ? summary.low : summary.high, count: summary.count, index };
}
export function weatherForecastHighlights( rows: readonly WeatherHour[], now: number ) {
  if ( !finiteClimate( now ) ) return null;
  const seen = new Set<number>();
  const future = rows.filter( row => finiteClimate( row.time ) && row.time >= now && !seen.has( row.time ) && Boolean( seen.add( row.time ) ) );
  const temp = extrema( reported( future, row => row.temp ) );
  const humidity = extrema( reported( future, row => row.humidity ) );
  const rain = extrema( reported( future, row => row.rainProb ) );
  const wind = extrema( reported( future, row => {
    if ( !finiteClimate( row.windSpeed ) || ( row.windUnit && ![ 'km/h', 'mph', 'm/s' ].includes( row.windUnit ) ) ) return null;
    return climateMeasure( row.windSpeed, row.windUnit || 'km/h', 'metric' ).value;
  } ) );
  const wet = reported( future, row => row.rainMm ).filter( row => row.value > 0 );
  // Show only contiguous reported wet hours; a missing hour breaks the window.
  const rainWindows: { start: number; end: number; hours: number }[] = [];
  for ( const row of wet ) {
    const last = rainWindows[rainWindows.length - 1];
    if ( last && row.time === last.end ) { last.end = row.time + 3600000; last.hours++; }
    else rainWindows.push( { start: row.time, end: row.time + 3600000, hours: 1 } );
  }
  return { temp, humidity, rain, wind, rainWindows, count: future.length };
}
export function historicalAirChange( current: AirState, history: readonly AirPoint[], index: string ) {
  if ( index !== 'ind_cpcb' && index !== 'uaqi' ) return null;
  const time = apiTimestamp( current.updatedAt );
  const value = airIndexValue( current, index );
  if ( !finiteClimate( time ) || value === null ) return null;
  const previous = reported( history, row => row.time < time ? airIndexValue( row, index ) : null )[0];
  return previous ? { ...previous, current: value, change: value - previous.value, currentTime: time } : null;
}
export function historicalWeatherChange( current: WeatherState, history: readonly WeatherHour[], key: 'temp' | 'humidity' ) {
  const time = apiTimestamp( current.currentTime );
  const value = current[key];
  if ( !finiteClimate( time ) || !finiteClimate( value ) ) return null;
  const previous = reported( history, row => row.time < time ? row[key] : null )[0];
  return previous ? { ...previous, current: value, change: value - previous.value, currentTime: time } : null;
}
