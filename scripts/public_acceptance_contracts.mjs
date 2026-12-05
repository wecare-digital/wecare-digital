// Pure read-only acceptance fixtures and exact redirect contracts.
export function legacyRecoveryMatches(url, origin) {
  const u = new URL(url);
  return u.origin === origin.origin && u.pathname.replace(/\/+$/, '') === '/checkout' &&
    u.search === '?active=1' && !u.hash;
}

// Only the browser test intercepts these responses. Never forward a POST to a
// provider or expose these synthetic readings as production data.
export function climateReadingFixture(payload, now = Date.now()) {
  if (!payload || !Number.isFinite(payload.latitude) || !Number.isFinite(payload.longitude)) return null;
  const stamp = t => new Date(t).toISOString();
  const indices = [
    ...(payload.regionCode === 'IN' ? [{code:'ind_cpcb',displayName:'India AQI',aqi:321,category:'Very poor',dominantPollutant:'pm25'}] : []),
    {code:'uaqi',displayName:'Universal AQI',aqi:24,category:'Low air quality',dominantPollutant:'pm25'},
  ];
  const air = {dateTime:stamp(now-3600000),regionCode:payload.regionCode,indexes:indices,pollutants:[{code:'pm25',displayName:'PM2.5',concentration:{value:120,units:'MICROGRAMS_PER_CUBIC_METER'}}]};
  const weather = {currentTime:stamp(now-3600000),temperature:{degrees:23},relativeHumidity:60,feelsLikeTemperature:{degrees:24},weatherCondition:{description:{text:'Test conditions'}},currentConditionsHistory:{minTemperature:{degrees:18},maxTemperature:{degrees:28}},wind:{speed:{value:9,unit:'KILOMETERS_PER_HOUR'},direction:{degrees:90}}};
  switch(payload.operation) {
    case 'air_current': return air;
    case 'weather_current': return weather;
    case 'air_forecast': return {hourlyForecasts:Array.from({length:24},(_,i)=>({...air,dateTime:stamp(now+(i+1)*3600000)}))};
    case 'weather_hourly': return {forecastHours:Array.from({length:24},(_,i)=>({...weather,temperature:{degrees:23+i/10},interval:{startTime:stamp(now+(i+1)*3600000)}}))};
    default: return null;
  }
}
