import React, { useState } from 'react';
import Image from 'next/image';
import type { WeatherDay, WeatherPeriodDetail } from './NanoClimateLive.types';
import { climateUnit, formatClimateMeasure, type ClimateUnits } from './NanoClimatePresentation';
import { dailyForecastTemperatureRanges, moonPhaseLabel } from './NanoClimateLive.helpers';
import { ReferenceForecast, ReferencePeriods, WeatherForecastIcon, type ReferenceMetric, type ReferenceDetail } from './NanoClimateReferenceTimeline';

type Part = 'day' | 'night';
/** Daily provider displayDate is a civil date encoded at UTC midnight. */
export function forecastCivilDate( time: number, fallback: string ) {
  if ( !Number.isFinite( time ) || !Number.isFinite( new Date( time ).getTime() ) ) return fallback;
  const parts = new Intl.DateTimeFormat( 'en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' } ).formatToParts( new Date( time ) );
  const part = ( type: string ) => parts.find( p => p.type === type )?.value || '';
  return part( 'weekday' ) + ', ' + part( 'day' ) + ' ' + part( 'month' );
}
type NumericField = { key: string; label: string; unit: string; value: ( day: WeatherDay, p: WeatherPeriodDetail | undefined ) => number | undefined };
const finite = ( n: unknown ): n is number => typeof n === 'number' && Number.isFinite( n );
const wind = ( value: number | undefined, unit: string | undefined ) => !finite( value ) ? undefined : unit === 'mph' ? value * 1.609344 : unit === 'm/s' ? value * 3.6 : !unit || unit === 'km/h' ? value : undefined;
const fields: NumericField[] = [
  { key: 'min', label: 'Minimum temperature', unit: '°C', value: d => d.min },
  { key: 'max', label: 'Maximum temperature', unit: '°C', value: d => d.max },
  { key: 'feelsMin', label: 'Minimum feels like', unit: '°C', value: d => d.feelsLikeMin },
  { key: 'feelsMax', label: 'Maximum feels like', unit: '°C', value: d => d.feelsLikeMax },
  { key: 'humidity', label: 'Humidity', unit: '%', value: ( d, p ) => p?.humidity },
  { key: 'uv', label: 'UV index', unit: '', value: ( d, p ) => p?.uv },
  { key: 'rainProb', label: 'Precipitation chance', unit: '%', value: ( d, p ) => p?.rainProb },
  { key: 'rainMm', label: 'Precipitation', unit: 'mm', value: ( d, p ) => p?.rainMm },
  { key: 'storm', label: 'Thunderstorm chance', unit: '%', value: ( d, p ) => p?.stormProb },
  { key: 'wind', label: 'Wind speed', unit: 'km/h', value: ( d, p ) => wind( p?.windSpeed, p?.windUnit ) },
  { key: 'gust', label: 'Wind gust', unit: 'km/h', value: ( d, p ) => wind( p?.windGust, p?.windUnit ) },
  { key: 'pressure', label: 'Sea-level pressure', unit: 'hPa', value: ( d, p ) => p?.pressureHpa },
  { key: 'cloud', label: 'Cloud cover', unit: '%', value: ( d, p ) => p?.cloudCover },
  { key: 'visibility', label: 'Visibility', unit: 'km', value: ( d, p ) => p?.visibilityKm },
  { key: 'heat', label: 'Heat index', unit: '°C', value: ( d, p ) => p?.heatIndex },
  { key: 'chill', label: 'Wind chill', unit: '°C', value: ( d, p ) => p?.windChill },
  { key: 'ice', label: 'Ice thickness', unit: 'mm', value: d => d.iceThicknessMm },
];
export default function NanoClimateReferenceDaily( { days, selectedTime, onSelect, period, units, formatEvent }: {
  days: WeatherDay[]; selectedTime: number | null; onSelect: ( time: number ) => void; period: React.ReactNode; units: ClimateUnits; formatEvent: ( time: number ) => string;
} ) {
  const [ part, setPart ] = useState<Part>( 'day' );
  const [ chosen, setChosen ] = useState( 'range' );
  const periodOf = ( day: WeatherDay ) => part === 'day' ? day.dayDetails : day.nightDetails;
  const options: ReferenceMetric[] = [];
  if ( days.some( d => finite( d.min ) && finite( d.max ) ) ) options.push( { key: 'range', label: 'Temperature range', unit: climateUnit( '°C', units ) } );
  options.push( ...fields.filter( f => days.some( d => finite( f.value( d, periodOf( d ) ) ) ) ).map( f => ( { key: f.key, label: f.label, unit: climateUnit( f.unit, units ) } ) ) );
  const metric = options.find( option => option.key === chosen ) || options[0];
  const field = fields.find( f => f.key === metric?.key );
  const format = ( value: number | undefined, unit: string ) => finite( value ) ? formatClimateMeasure( value, unit, units ) : '—';
  const ranges = dailyForecastTemperatureRanges( days );
  const index = Math.max( 0, days.findIndex( day => day.time === selectedTime ) );
  const selected = days[index];
  const p = selected ? periodOf( selected ) : undefined;
  const details: ReferenceDetail[] = selected ? fields.flatMap( f => {
    const v = f.value( selected, p );
    return finite( v ) ? [ { label: f.label, value: format( v, f.unit ) } ] : [];
  } ) : [];
  if ( selected ) {
    if ( p?.windDir ) details.push( { label: 'Wind direction', value: p.windDir } );
    if ( p?.precipitationType ) details.push( { label: 'Precipitation type', value: moonPhaseLabel( p.precipitationType ) } );
    ( [ [ 'Sunrise', selected.sunrise ], [ 'Sunset', selected.sunset ], [ 'Moonrise', selected.moonrise ], [ 'Moonset', selected.moonset ] ] as const ).forEach( ( [ label, value ] ) => {
      const time = value ? Date.parse( value ) : NaN;
      if ( finite( time ) ) details.push( { label, value: formatEvent( time ) } );
    } );
    if ( selected.moonPhase && !selected.moonPhase.endsWith( 'UNSPECIFIED' ) ) details.push( { label: 'Moon phase', value: moonPhaseLabel( selected.moonPhase ) } );
  }
  const cards = days.map( ( day, i ) => {
    const p = periodOf( day ), value = field?.value( day, p );
    const range = ranges[i];
    return { id: day.time, heading: forecastCivilDate( day.time, day.dateLabel ), value: metric?.key === 'range' ? finite( day.min ) && finite( day.max ) ? format( day.min, '°C' ) + ' – ' + format( day.max, '°C' ) : '—' : field ? format( value, field.unit ) : '—',
      note: p?.condition, icon: <WeatherForecastIcon condition={ p?.condition } isDay={ part === 'day' } fallback={ p?.icon ? <Image className="nc-v10-weather-icon" src={ p.icon + '.svg' } width={ 30 } height={ 30 } alt="" aria-hidden="true" unoptimized /> : undefined } />,
      progress: metric?.key === 'range' && range ? { offset: range.offset, width: range.width } : field?.unit === '%' && finite( value ) ? { offset: 0, width: value } : undefined };
  } );
  return <ReferenceForecast daily period={ period } metrics={ options } metricKey={ metric?.key } onMetricChange={ setChosen } cards={ cards } index={ index } onSelect={ i => { if ( days[i] ) onSelect( days[i].time ); } } detailTitle={ selected ? forecastCivilDate( selected.time, selected.dateLabel ) : '' } detailSubtitle={ selected ? [ part === 'day' ? 'Daytime' : 'Nighttime', p?.condition ].filter( Boolean ).join( ' · ' ) : undefined } details={ details } detailActions={ <ReferencePeriods<Part> options={ [ { key: 'day', label: 'Daytime' }, { key: 'night', label: 'Nighttime' } ] } value={ part } onChange={ setPart } label="Daypart" /> } label="Daily weather forecast" />;
}
