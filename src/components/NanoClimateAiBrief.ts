import type {
  AirPoint,
  AirState,
  WeatherDay,
  WeatherHour,
  WeatherMinuteSegment,
  WeatherState,
} from './NanoClimateLive.types';

export type WeatherAiFocus = 'overview' | 'outdoor' | 'commute' | 'uv';
export type AirAiFocus = 'overview' | 'workout' | 'indoors' | 'sensitive';

export interface ClimateAiBrief {
  headline: string;
  summary: string;
  chips: Array<{ label: string; value: string }>;
}

function fmtT( c: number | undefined, units: 'metric' | 'imperial' ): string {
  if ( typeof c !== 'number' || !Number.isFinite( c ) ) return '—';
  const v = units === 'metric' ? c : ( c * 9 ) / 5 + 32;
  return `${Math.round( v )}°${units === 'metric' ? 'C' : 'F'}`;
}

function fmtSpd( kmh: number | undefined, units: 'metric' | 'imperial' ): string {
  if ( typeof kmh !== 'number' || !Number.isFinite( kmh ) ) return '—';
  return units === 'metric' ? `${Math.round( kmh )} km/h` : `${Math.round( kmh * 0.621371 )} mph`;
}

function isCpcbScale( air: AirState ): boolean {
  return air.indexCode === 'ind_cpcb' || /cpcb|naqi/i.test( air.indexName || '' );
}

function normalizeAirRisk( air: AirState ): 'good' | 'moderate' | 'poor' | 'severe' {
  const v = air.aqi;
  if ( isCpcbScale( air ) ) {
    if ( v <= 50 ) return 'good';
    if ( v <= 150 ) return 'moderate';
    if ( v <= 300 ) return 'poor';
    return 'severe';
  }
  if ( v >= 80 ) return 'good';
  if ( v >= 55 ) return 'moderate';
  if ( v >= 30 ) return 'poor';
  return 'severe';
}

export function buildWeatherAiBrief(
  weather: WeatherState | null,
  forecastDays: WeatherDay[],
  weatherMinutes: WeatherMinuteSegment[],
  weatherHourly: WeatherHour[],
  units: 'metric' | 'imperial',
  focus: WeatherAiFocus,
): ClimateAiBrief | null {
  if ( !weather ) return null;
  const today = forecastDays[ 0 ];
  const temp = weather.temp;
  const feels = weather.feelsLike ?? temp;
  const hum = weather.humidity;
  const uv = weather.uv;
  const wind = weather.windSpeed;
  const gust = weather.windGust;
  const peakRainMin = weatherMinutes.reduce( ( m, s ) => Math.max( m, s.probability || 0 ), 0 );
  const rainProb = Math.max( weather.rainProb ?? 0, peakRainMin );
  const vis = weather.visibilityKm;
  const nextWarm = weatherHourly.slice( 0, 12 ).reduce<number | undefined>(
    ( m, h ) => ( typeof h.temp === 'number' ? ( m === undefined ? h.temp : Math.max( m, h.temp ) ) : m ),
    undefined,
  );
  const nextCool = weatherHourly.slice( 0, 12 ).reduce<number | undefined>(
    ( m, h ) => ( typeof h.temp === 'number' ? ( m === undefined ? h.temp : Math.min( m, h.temp ) ) : m ),
    undefined,
  );

  const heatNote = typeof feels === 'number' && feels >= 34
    ? 'Hot feel outdoors; keep hydrated and pace midday effort.'
    : typeof feels === 'number' && feels <= 13
      ? 'Chilly air; add a light warm layer outside.'
      : 'Comfortable ambient temperature right now.';

  const rainNote = rainProb >= 50
    ? `Rain likely (${rainProb}% peak chance). Carry rain protection.`
    : rainProb >= 20
      ? `Passing shower possible (${rainProb}% peak chance).`
      : 'Dry skies expected over the next 6 hours.';

  if ( focus === 'outdoor' ) {
    const goodOut = rainProb < 35 && ( typeof feels !== 'number' || ( feels >= 14 && feels <= 32 ) );
    return {
      headline: goodOut ? 'Favourable window for outdoor plans' : 'Plan outdoor time around heat or rain',
      summary: `${heatNote} ${rainNote}`,
      chips: [
        { label: 'Feels', value: fmtT( feels, units ) },
        { label: 'Rain peak', value: `${rainProb}%` },
        { label: 'Humidity', value: typeof hum === 'number' ? `${hum}%` : '—' },
      ],
    };
  }

  if ( focus === 'commute' ) {
    const lowVis = typeof vis === 'number' && vis < 4;
    const breezy = ( typeof gust === 'number' && gust >= 30 ) || ( typeof wind === 'number' && wind >= 25 );
    const headline = lowVis
      ? 'Reduced visibility — allow extra travel time'
      : rainProb >= 40
        ? 'Wet roads possible on your commute'
        : breezy
          ? 'Gusty crosswinds — stay alert on open roads'
          : 'Smooth commute conditions right now';
    const summaryParts = [
      lowVis ? `Visibility is around ${vis?.toFixed( 1 )} km.` : ( typeof vis === 'number' ? `Visibility is clear at ${vis.toFixed( 1 )} km.` : '' ),
      rainProb >= 20 ? `Rain chance peaks near ${rainProb}%.` : 'No near-term rain disruption detected.',
      breezy ? `Winds at ${fmtSpd( wind, units )}${typeof gust === 'number' ? ` (gusts ${fmtSpd( gust, units )})` : ''}.` : '',
    ].filter( Boolean );
    return {
      headline,
      summary: summaryParts.join( ' ' ),
      chips: [
        { label: 'Visibility', value: typeof vis === 'number' ? `${vis.toFixed( 1 )} km` : '—' },
        { label: 'Wind', value: fmtSpd( wind, units ) },
        { label: 'Rain', value: `${rainProb}%` },
      ],
    };
  }

  if ( focus === 'uv' ) {
    const uvVal = uv ?? 0;
    const uvLevel = uvVal >= 8 ? 'Very high UV' : uvVal >= 6 ? 'High UV' : uvVal >= 3 ? 'Moderate UV' : 'Low UV';
    const advice = uvVal >= 6
      ? 'Use broad-spectrum sunscreen, sunglasses, and shade between noon and 3 PM.'
      : uvVal >= 3
        ? 'Light sun protection is advised for prolonged midday exposure.'
        : 'Minimal UV exposure right now.';
    return {
      headline: typeof uv === 'number' ? `${uvLevel} (index ${uv})` : 'UV data currently unavailable',
      summary: `${advice} ${typeof weather.dewPoint === 'number' ? `Dew point sits at ${fmtT( weather.dewPoint, units )}.` : ''}`.trim(),
      chips: [
        { label: 'UV index', value: typeof uv === 'number' ? String( uv ) : '—' },
        { label: 'Cloud', value: typeof weather.cloudCover === 'number' ? `${weather.cloudCover}%` : '—' },
        { label: 'Dew pt', value: fmtT( weather.dewPoint, units ) },
      ],
    };
  }

  // Overview
  const rangeStr = nextWarm !== undefined && nextCool !== undefined
    ? `Next 12h swing: ${fmtT( nextCool, units )} to ${fmtT( nextWarm, units )}.`
    : ( today?.min !== undefined && today?.max !== undefined
      ? `Today ranges from ${fmtT( today.min, units )} to ${fmtT( today.max, units )}.`
      : '' );
  return {
    headline: `${weather.condition || 'Current weather'} at ${fmtT( temp, units )}`,
    summary: [ heatNote, rainNote, rangeStr ].filter( Boolean ).join( ' ' ),
    chips: [
      { label: 'Feels', value: fmtT( feels, units ) },
      { label: 'Wind', value: fmtSpd( wind, units ) },
      { label: 'Rain', value: `${rainProb}%` },
    ],
  };
}

export function buildAirAiBrief(
  air: AirState | null,
  airForecast: AirPoint[],
  focus: AirAiFocus,
): ClimateAiBrief | null {
  if ( !air ) return null;
  const risk = normalizeAirRisk( air );
  const dom = air.dominant ? air.dominant.toUpperCase().replace( 'PM25', 'PM2.5' ) : 'Particulates';
  const pm25 = air.pollutants.find( p => p.code.toLowerCase() === 'pm25' );
  const pm10 = air.pollutants.find( p => p.code.toLowerCase() === 'pm10' );
  const rec = air.healthRecommendations;
  const cpcb = isCpcbScale( air );

  let trendNote = '';
  if ( airForecast.length >= 6 ) {
    const sample = airForecast.slice( 0, 24 );
    const vals = sample.map( pt => ( cpcb ? ( pt.localAqi ?? pt.aqi ) : ( pt.universalAqi ?? pt.aqi ) ) ).filter( ( v ): v is number => typeof v === 'number' && Number.isFinite( v ) );
    if ( vals.length >= 4 ) {
      const endAvg = vals.slice( -3 ).reduce( ( s, v ) => s + v, 0 ) / 3;
      const diff = endAvg - air.aqi;
      if ( cpcb ) {
        trendNote = diff <= -15 ? 'Air is forecast to ease slightly over the next 24h.' : diff >= 15 ? 'Conditions may worsen over the next 24h.' : 'Air quality looks fairly steady over the next 24h.';
      } else {
        trendNote = diff >= 8 ? 'Air is forecast to improve over the next 24h.' : diff <= -8 ? 'Air may dip slightly over the next 24h.' : 'Air quality looks fairly steady over the next 24h.';
      }
    }
  }

  const baseChips = [
    { label: 'AQI', value: air.aqiDisplay || String( air.aqi ) },
    { label: 'Primary', value: dom },
    { label: 'PM2.5', value: pm25 ? `${pm25.value.toFixed( 0 )} ${pm25.unit}` : '—' },
  ];

  if ( focus === 'workout' ) {
    const headline = risk === 'good'
      ? 'Great air for outdoor workouts'
      : risk === 'moderate'
        ? 'Okay for light to moderate exercise'
        : 'Move intense workouts indoors today';
    const summary = rec?.athletes || ( risk === 'good'
      ? 'Full-intensity running or cycling looks comfortable.'
      : risk === 'moderate'
        ? `Keep high-intensity intervals away from busy roads (${dom} is dominant).`
        : `Elevated ${dom} increases respiratory strain during heavy breathing.` );
    return { headline, summary, chips: baseChips };
  }

  if ( focus === 'indoors' ) {
    const headline = risk === 'good'
      ? 'Safe to open windows for fresh air'
      : risk === 'moderate'
        ? 'Ventilate briefly away from rush hour'
        : 'Keep windows closed and filter indoor air';
    const summary = risk === 'good'
      ? 'Cross-ventilation will refresh indoor air without raising dust.'
      : risk === 'moderate'
        ? 'Prefer late-morning ventilation when mixing improves and avoid peak traffic smoke.'
        : `Run indoor filtration if available to reduce ${dom} buildup. ${trendNote}`.trim();
    return {
      headline,
      summary,
      chips: [
        { label: 'PM2.5', value: pm25 ? `${pm25.value.toFixed( 0 )} ${pm25.unit}` : '—' },
        { label: 'PM10', value: pm10 ? `${pm10.value.toFixed( 0 )} ${pm10.unit}` : '—' },
        { label: 'Status', value: air.word },
      ],
    };
  }

  if ( focus === 'sensitive' ) {
    const headline = risk === 'good'
      ? 'Low risk for sensitive groups'
      : risk === 'moderate'
        ? 'Take modest precautions if sensitive'
        : 'Limit outdoor exposure for sensitive groups';
    const summary = rec?.lungDiseasePopulation || rec?.elderly || rec?.children
      || ( risk === 'good' ? 'Comfortable conditions for children, seniors, and sensitive lungs.' : `Watch for irritation from ${dom} during prolonged outdoor exposure.` );
    return { headline, summary, chips: baseChips };
  }

  // Overview
  const headline = `${air.word} air · ${dom} led`;
  const summary = [
    rec?.generalPopulation || ( risk === 'good' ? 'Clean air for normal outdoor plans.' : risk === 'moderate' ? 'Acceptable for most people; sensitive groups should pace outdoor time.' : 'Reduce prolonged outdoor exertion until levels ease.' ),
    trendNote,
  ].filter( Boolean ).join( ' ' );
  return { headline, summary, chips: baseChips };
}
