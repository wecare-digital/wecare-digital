import React, { useEffect, useRef, useState } from 'react';
import { API_BASE } from '../config/constants';
import { NanoClimateCompactPill } from './NanoClimateUiPrimitives';
import { scrollBehavior } from '../lib/motion';
import type {
  AirPoint,
  AirState,
  PlaceState,
  WeatherDay,
  WeatherHour,
  WeatherMinuteSegment,
  WeatherState,
} from './NanoClimateLive.types';

export interface NanoClimateAiChatProps {
  place: PlaceState;
  displayTimeZoneId: string;
  air: AirState | null;
  weather: WeatherState | null;
  weatherMinutes: WeatherMinuteSegment[];
  weatherHourly: WeatherHour[];
  forecastDays: WeatherDay[];
  airForecast: AirPoint[];
  units: 'metric' | 'imperial';
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  source?: 'bedrock' | 'live';
  model?: string;
}

const STARTER_PROMPTS = [
  'Can I exercise outside now?',
  'Will it rain in the next 6h?',
  'PM2.5 vs WHO safe limit',
  'Best outdoor window today',
  'Advice for kids & elderly',
  '10-day forecast summary',
];

function fmtT( c: number | undefined, units: 'metric' | 'imperial' ): string {
  if ( typeof c !== 'number' || !Number.isFinite( c ) ) return '—';
  return units === 'metric' ? `${Math.round( c )}°C` : `${Math.round( ( c * 9 ) / 5 + 32 )}°F`;
}

function fmtSpd( kmh: number | undefined, units: 'metric' | 'imperial' ): string {
  if ( typeof kmh !== 'number' || !Number.isFinite( kmh ) ) return '—';
  return units === 'metric' ? `${Math.round( kmh )} km/h` : `${Math.round( kmh * 0.621371 )} mph`;
}

function buildLiveContext( props: NanoClimateAiChatProps ): string {
  const { place, air, weather, weatherMinutes, forecastDays, airForecast, units } = props;
  const lines: string[] = [ `Location: ${place.name}${place.addr ? ', ' + place.addr : ''}` ];
  if ( weather ) {
    lines.push(
      `Weather: ${fmtT( weather.temp, units )} (feels ${fmtT( weather.feelsLike, units )}), ${weather.condition || 'unknown'}, humidity ${weather.humidity ?? '—'}%, dew point ${fmtT( weather.dewPoint, units )}, wind ${fmtSpd( weather.windSpeed, units )} ${weather.windDir || ''} (gust ${fmtSpd( weather.windGust, units )}), UV ${weather.uv ?? '—'}, visibility ${weather.visibilityKm ?? '—'} km, pressure ${weather.pressureHpa ? Math.round( weather.pressureHpa ) + ' hPa' : '—'}, cloud ${weather.cloudCover ?? '—'}%, rain chance ${weather.rainProb ?? '—'}%, storm chance ${weather.stormProb ?? '—'}%.`,
    );
  }
  if ( weatherMinutes.length > 0 ) {
    const peak = weatherMinutes.reduce( ( m, s ) => Math.max( m, s.probability || 0 ), 0 );
    lines.push( `6h rain nowcast peak probability: ${peak}%.` );
  }
  if ( air ) {
    const poll = air.pollutants.map( p => `${p.label} ${p.value.toFixed( 1 )} ${p.unit}` ).join( ', ' );
    lines.push(
      `Air quality: ${air.indexName || 'AQI'} ${air.aqiDisplay || air.aqi} (${air.word}), primary ${air.dominant || 'unknown'}. Local: ${air.localIndex ? `${air.localIndex.displayName || air.localIndex.code} ${air.localIndex.aqi}` : '—'}. Universal: ${air.universalIndex ? air.universalIndex.aqi : '—'}. Pollutants: ${poll || 'none'}.`,
    );
  }
  if ( forecastDays.length > 0 ) {
    const f = forecastDays.slice( 0, 5 ).map( d => `${d.label}: ${fmtT( d.min, units )}–${fmtT( d.max, units )} (${d.condition || ''}, ${d.dayDetails?.rainProb ?? d.rainProb ?? 0}% rain)` ).join( '; ' );
    lines.push( `Next days: ${f}.` );
  }
  if ( airForecast.length > 0 ) {
    const sample = airForecast.slice( 0, 24 ).map( pt => pt.aqi ).filter( v => Number.isFinite( v ) );
    if ( sample.length ) lines.push( `Next 24h AQI range: ${Math.min( ...sample )}–${Math.max( ...sample )}.` );
  }
  return lines.join( '\n' );
}

function answerLocally( question: string, props: NanoClimateAiChatProps ): string {
  const q = question.toLowerCase();
  const { place, air, weather, weatherMinutes, weatherHourly, forecastDays, airForecast, units, displayTimeZoneId } = props;
  const pm25 = air?.pollutants.find( p => p.code.toLowerCase() === 'pm25' );
  const pm10 = air?.pollutants.find( p => p.code.toLowerCase() === 'pm10' );
  const isCpcb = air?.indexCode === 'ind_cpcb' || /cpcb|naqi/i.test( air?.indexName || '' );
  const peakRain = weatherMinutes.reduce( ( m, s ) => Math.max( m, s.probability || 0 ), Math.max( 0, weather?.rainProb ?? 0 ) );

  const formatHr = ( ms: number ) => {
    try {
      return new Intl.DateTimeFormat( 'en-IN', { hour: 'numeric', hour12: true, timeZone: displayTimeZoneId } ).format( new Date( ms ) );
    } catch {
      return '';
    }
  };

  if ( /rain|drizzle|umbrella|storm|wet|shower|monsoon/.test( q ) ) {
    if ( !weather && !weatherMinutes.length ) return `Rain data for ${place.name} is still loading.`;
    const nextWet = weatherMinutes.find( s => s.probability >= 20 );
    if ( peakRain >= 50 ) {
      return `Rain is likely in ${place.name} over the next 6 hours (peak ${peakRain}% chance${nextWet ? `, starting around ${nextWet.startTime.slice( 11, 16 )}` : ''}). Carry an umbrella and expect damp roads. Storm chance is ${weather?.stormProb ?? 0}%.`;
    }
    if ( peakRain >= 20 ) {
      return `A passing light shower is possible in ${place.name} (${peakRain}% peak probability, storm ${weather?.stormProb ?? 0}%). Keep light rain cover handy if heading out for long.`;
    }
    return `Dry conditions expected in ${place.name} for the next 6 hours (peak rain chance only ${peakRain}%, humidity ${weather?.humidity ?? '—'}%, cloud cover ${weather?.cloudCover ?? '—'}%).`;
  }

  if ( /run|jog|walk|exercise|workout|gym|cycl|outdoor|sport/.test( q ) ) {
    const rec = air?.healthRecommendations?.athletes;
    const tempPart = weather ? `Temperature is ${fmtT( weather.temp, units )} (feels like ${fmtT( weather.feelsLike, units )}, rain ${peakRain}%).` : '';
    if ( !air ) return `${tempPart || `Still loading live conditions for ${place.name}.`}`;
    const who = pm25 ? ` PM2.5 is ${pm25.value.toFixed( 1 )} µg/m³ (${( pm25.value / 15 ).toFixed( 1 )}× WHO 24h guidance).` : '';
    return `For ${place.name}: ${air.word} air (${air.indexName || 'AQI'} ${air.aqiDisplay || air.aqi}, primary ${air.dominant || 'particulates'}).${who} ${rec || ''} ${tempPart}`.trim();
  }

  if ( /who|pm2\.?5|pm10|pollut|no2|ozone|o3|mask|safe|toxic|smoke/.test( q ) ) {
    if ( !air ) return `Air quality readings for ${place.name} are not loaded yet.`;
    const parts: string[] = [];
    if ( pm25 ) parts.push( `PM2.5: ${pm25.value.toFixed( 1 )} µg/m³ (${( pm25.value / 15 ).toFixed( 1 )}× WHO 24h limit of 15)` );
    if ( pm10 ) parts.push( `PM10: ${pm10.value.toFixed( 1 )} µg/m³ (${( pm10.value / 45 ).toFixed( 1 )}× WHO 24h limit of 45)` );
    const others = air.pollutants.filter( p => !/pm25|pm10/i.test( p.code ) ).slice( 0, 3 ).map( p => `${p.label}: ${p.value.toFixed( 1 )} ${p.unit}` );
    const maskTip = ( pm25 && pm25.value >= 60 ) || ( isCpcb && air.aqi >= 200 )
      ? 'A well-fitted N95/KF94 mask is advisable outdoors, especially in traffic.'
      : 'Masking is generally optional unless you are sensitive to dust or smoke.';
    return `Current ${place.name} pollutants — ${[ ...parts, ...others ].join( ' · ' )}. ${maskTip}`;
  }

  if ( /kid|child|elder|senior|pregnant|asthma|lung|heart|sensitive/.test( q ) ) {
    if ( !air ) return `Health guidance for ${place.name} is still loading.`;
    const hr = air.healthRecommendations;
    const key = /kid|child/.test( q ) ? hr?.children
      : /elder|senior/.test( q ) ? hr?.elderly
        : /pregnant/.test( q ) ? hr?.pregnantWomen
          : /heart/.test( q ) ? hr?.heartDiseasePopulation
            : hr?.lungDiseasePopulation;
    return `${place.name} (${air.word}, AQI ${air.aqiDisplay || air.aqi}): ${key || hr?.generalPopulation || 'Limit prolonged outdoor exposure if you experience throat or airway irritation.'}`;
  }

  if ( /best|window|when|hour|time/.test( q ) ) {
    if ( airForecast.length >= 4 ) {
      const sample = airForecast.slice( 0, 24 );
      const best = sample.reduce( ( acc, pt ) => {
        if ( !acc ) return pt;
        return isCpcb ? ( pt.aqi < acc.aqi ? pt : acc ) : ( pt.aqi > acc.aqi ? pt : acc );
      }, sample[ 0 ] );
      const hr = formatHr( best.time );
      return `Best upcoming air-quality window in ${place.name} over the next 24h is around ${hr || 'midday'} (forecast AQI ~${best.aqi}${typeof best.pm25 === 'number' ? `, PM2.5 ~${Math.round( best.pm25 )} µg/m³` : ''}).`;
    }
    if ( weatherHourly.length >= 4 ) {
      const bestW = weatherHourly.slice( 0, 12 ).reduce( ( acc, h ) => ( ( h.rainProb ?? 0 ) < ( acc.rainProb ?? 0 ) ? h : acc ), weatherHourly[ 0 ] );
      return `Open the 24h or 96h tabs once to load full hourly predictions — right now the driest near-term weather window is around ${formatHr( bestW.time )} (${fmtT( bestW.temp, units )}, ${bestW.rainProb ?? 0}% rain).`;
    }
    return `In ${place.name} right now: ${weather ? fmtT( weather.temp, units ) + ', ' + ( weather.condition || '' ) : ''}${air ? ' · AQI ' + ( air.aqiDisplay || air.aqi ) + ' (' + air.word + ')' : ''}. Open the 24h/96h forecast tabs to compare upcoming hours.`;
  }

  if ( /10|week|day|tomorrow|forecast|outlook/.test( q ) ) {
    if ( !forecastDays.length ) return `The 10-day forecast for ${place.name} is still loading.`;
    const summary = forecastDays.slice( 0, 5 ).map( d => `${d.label}: ${fmtT( d.min, units )}–${fmtT( d.max, units )} (${d.dayDetails?.rainProb ?? d.rainProb ?? 0}% rain)` ).join( ' · ' );
    return `Next 5 days in ${place.name}: ${summary}. Switch to the Weather → 10 days tab for full Day/Night breakdown.`;
  }

  if ( /cpcb|uaqi|scale|index|compare/.test( q ) ) {
    if ( !air ) return `No AQI scale data loaded for ${place.name} yet.`;
    const localStr = air.localIndex ? `${air.localIndex.displayName || 'CPCB/NAQI'}: ${air.localIndex.aqi} (${air.localIndex.category || ''})` : 'not available';
    const uaqiStr = air.universalIndex ? `Universal AQI: ${air.universalIndex.aqi} (${air.universalIndex.category || ''})` : 'not available';
    return `${place.name} index comparison — ${localStr} (lower is better, 0–500 scale) vs. ${uaqiStr} (higher is better, 100–0 scale).`;
  }

  if ( /humid|dew|wet|pressure|wind|uv|cloud|visib/.test( q ) ) {
    if ( !weather ) return `Detailed weather metrics for ${place.name} are still loading.`;
    return `${place.name} right now: Humidity ${weather.humidity ?? '—'}% · Dew point ${fmtT( weather.dewPoint, units )} · Wind ${fmtSpd( weather.windSpeed, units )} ${weather.windDir || ''} (gust ${fmtSpd( weather.windGust, units )}) · Pressure ${weather.pressureHpa ? Math.round( weather.pressureHpa ) + ' hPa' : '—'} · UV ${weather.uv ?? '—'} · Cloud ${weather.cloudCover ?? '—'}% · Visibility ${weather.visibilityKm ?? '—'} km.`;
  }

  const wPart = weather ? `${fmtT( weather.temp, units )} (${weather.condition || 'live'}, feels ${fmtT( weather.feelsLike, units )}, rain ${peakRain}%, wind ${fmtSpd( weather.windSpeed, units )})` : 'weather loading';
  const aPart = air ? `${air.indexName || 'AQI'} ${air.aqiDisplay || air.aqi} (${air.word}${pm25 ? `, PM2.5 ${pm25.value.toFixed( 1 )} µg/m³` : ''})` : 'air quality loading';
  return `${place.name} right now: ${wPart} · ${aPart}. Ask me about rain, workouts, PM2.5 vs WHO, kids/elderly advice, best outdoor window, or the 10-day forecast.`;
}

export default function NanoClimateAiChat( props: NanoClimateAiChatProps ) {
  const { place } = props;
  const [ input, setInput ] = useState( '' );
  const [ sending, setSending ] = useState( false );
  const [ messages, setMessages ] = useState<ChatMsg[]>( () => [
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi! Ask me anything about ${place.name}'s live weather, air quality, rain timing, PM2.5 safety, or outdoor plans.`,
      source: 'live',
    },
  ] );
  const [ commuteTarget, setCommuteTarget ] = useState( '' );
  const [ commuteInfo, setCommuteInfo ] = useState<string>( '' );
  const [ commuteBusy, setCommuteBusy ] = useState( false );
  const endRef = useRef<HTMLDivElement | null>( null );
  const msgSeqRef = useRef( 0 );

  const COMMUTE_DESTS: Array<{ name: string; lat: number; lng: number }> = [
    { name: 'Delhi', lat: 28.6139, lng: 77.209 },
    { name: 'Mumbai', lat: 19.076, lng: 72.8777 },
    { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
    { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
    { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
    { name: 'Hyderabad', lat: 17.385, lng: 78.4867 },
  ];

  const runCommuteCheck = async ( dest: { name: string; lat: number; lng: number } ) => {
    setCommuteTarget( dest.name );
    setCommuteBusy( true );
    setCommuteInfo( '' );
    try {
      const res = await fetch( API_BASE + '/vayulok/environment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( {
          operation: 'route_drive',
          originLatitude: place.lat,
          originLongitude: place.lng,
          destinationLatitude: dest.lat,
          destinationLongitude: dest.lng,
        } ),
      } );
      if ( res.ok ) {
        const data = ( await res.json() ) as { routes?: Array<{ duration?: string; distanceMeters?: number }> };
        const rt = data?.routes?.[ 0 ];
        if ( rt ) {
          const secs = Number( String( rt.duration || '0s' ).replace( 's', '' ) ) || 0;
          const hrs = Math.floor( secs / 3600 );
          const mins = Math.round( ( secs % 3600 ) / 60 );
          const km = typeof rt.distanceMeters === 'number' ? ( rt.distanceMeters / 1000 ).toFixed( 0 ) : '—';
          const durText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
          const expNote = props.air ? ` · Origin AQI ${props.air.aqiDisplay || props.air.aqi} (${props.air.word})` : '';
          setCommuteInfo( `${place.name} → ${dest.name}: ${km} km · ~${durText} drive${expNote}` );
          setCommuteBusy( false );
          return;
        }
      }
      setCommuteInfo( `Drive estimate to ${dest.name} unavailable right now.` );
    } catch {
      setCommuteInfo( `Drive estimate to ${dest.name} unavailable right now.` );
    }
    setCommuteBusy( false );
  };

  useEffect( () => {
    endRef.current?.scrollIntoView( { behavior: scrollBehavior(), block: 'end' } );
  }, [ messages, sending ] );

  const nextId = ( prefix: string ) => {
    msgSeqRef.current += 1;
    return `${prefix}-${msgSeqRef.current}`;
  };

  const sendQuestion = async ( raw: string ) => {
    const q = raw.trim();
    if ( !q || sending ) return;
    setInput( '' );
    const userMsg: ChatMsg = { id: nextId( 'u' ), role: 'user', text: q };
    setMessages( prev => [ ...prev, userMsg ] );
    setSending( true );

    try {
      const res = await fetch( API_BASE + '/vayulok/environment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( {
          operation: 'climate_chat',
          latitude: place.lat,
          longitude: place.lng,
          question: q.slice( 0, 500 ),
          context: buildLiveContext( props ).slice( 0, 2400 ),
        } ),
      } );
      if ( res.ok ) {
        const data = ( await res.json() ) as { reply?: string; source?: string; model?: string };
        if ( data?.reply && typeof data.reply === 'string' ) {
          setMessages( prev => [
            ...prev,
            {
              id: nextId( 'a' ),
              role: 'assistant',
              text: data.reply!.trim(),
              source: data.source === 'bedrock' ? 'bedrock' : 'live',
              model: data.model,
            },
          ] );
          setSending( false );
          return;
        }
      }
    } catch {
      /* graceful live-data grounded fallback below */
    }

    const fallback = answerLocally( q, props );
    setMessages( prev => [
      ...prev,
      { id: nextId( 'a' ), role: 'assistant', text: fallback, source: 'live' },
    ] );
    setSending( false );
  };

  return (
    <div className="nco-chat" aria-label="Nano Climate AI Assistant">
      <div className="nco-chat-chips" role="group" aria-label="Quick climate questions">
        { STARTER_PROMPTS.map( prompt => (
          <NanoClimateCompactPill
            key={ prompt }
            className="nco-chat-chip"
            onClick={ () => { void sendQuestion( prompt ); } }
          >
            { prompt }
          </NanoClimateCompactPill>
        ) ) }
      </div>

      <div className="nco-chat-log" role="log" aria-live="polite">
        { messages.map( m => (
          <div key={ m.id } className={ `nco-chat-msg is-${m.role}` }>
            <p>{ m.text }</p>
            { m.role === 'assistant' && m.source && (
              <span className="nco-chat-src">{ m.source === 'bedrock' ? ( m.model?.includes( 'lite' ) ? 'Amazon Nova Lite · Live readings' : 'Amazon Nova Micro · Live readings' ) : 'Live data assistant' }</span>
            ) }
          </div>
        ) ) }
        { sending && (
          <div className="nco-chat-msg is-assistant is-thinking"><p>Checking live readings…</p></div>
        ) }
        <div ref={ endRef } />
      </div>

      <div className="nco-commute-box" aria-label="Travel and commute air exposure">
        <div className="nco-commute-head">
          <span>Travel / commute check</span>
          <small>On-demand route</small>
        </div>
        <div className="nco-commute-pills">
          { COMMUTE_DESTS.filter( d => d.name.toLowerCase() !== place.name.toLowerCase() ).slice( 0, 4 ).map( d => (
            <NanoClimateCompactPill
              key={ d.name }
              className={ commuteTarget === d.name ? 'is-dark-active' : '' }
              onClick={ () => { void runCommuteCheck( d ); } }
            >
              → { d.name }
            </NanoClimateCompactPill>
          ) ) }
        </div>
        { commuteBusy && <p className="nco-commute-note" role="status">Checking route…</p> }
        { !commuteBusy && commuteInfo && <p className="nco-commute-note tnum" role="status">{ commuteInfo }</p> }
      </div>

      <form
        className="nco-chat-form"
        onSubmit={ e => {
          e.preventDefault();
          void sendQuestion( input );
        } }
      >
        <input
          type="text"
          value={ input }
          onChange={ e => setInput( e.target.value ) }
          placeholder={ `Ask about ${place.name}…` }
          aria-label="Ask AI climate question"
          maxLength={ 500 }
        />
        <NanoClimateCompactPill
          className="is-dark-active nco-chat-send"
          aria-label="Send question"
          onClick={ () => { void sendQuestion( input ); } }
        >
          Send
        </NanoClimateCompactPill>
      </form>
    </div>
  );
}
