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

/** Generated missing paths are test probes, not a production retired-URL registry.
 * Optional historical paths must be explicitly supplied, canonical local public paths.
 */
export function missingPublicPaths(origin, nonce, supplied = []) {
  if (!/^[a-z0-9-]{1,64}$/.test(nonce)) throw new Error('Invalid missing-route probe nonce');
  const key = '/qa-missing-' + nonce;
  for (const path of supplied) {
    if (!/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/$/.test(path) ||
        /^\/(?:api|auth|get|r|mcp|checkout|vault|orders|workspace)(?:\/|$)/.test(path) ||
        new URL(path, origin).origin !== origin.origin) {
      throw new Error('Supply only canonical, same-origin historical public paths');
    }
  }
  return [...new Set([
    key + '/', key + '/nested/', key + '/?utm_source=qa',
    key + '/?utm_source=qa#section', '/shop' + key + '/', '/workspace' + key + '/',
    '/atmos' + key + '/', '/atmos' + key + '/nested/', ...supplied
  ])];
}
export function homeHandoffMatches(url, origin) {
  return new URL(url).href === new URL('/', origin).href;
}

/** Classify what is actually visible, including the pre-lifecycle deployed base.
 * A constructed/opaque canvas alone is never proof that tiles are ready.
 * A terminal fallback requires the honest message and appropriate retry action.
 */
export function classifyClimateMapObservation({phase,canvasVisible,toolbarVisible,fallbackText,retryVisible}) {
  if (toolbarVisible && canvasVisible && !fallbackText && (!phase || phase === 'ready')) return 'ready';
  if (!toolbarVisible && !canvasVisible && fallbackText === 'Could not load map.' && retryVisible && (!phase || phase === 'failed')) return 'failed';
  if (!toolbarVisible && !canvasVisible && fallbackText === 'Map unavailable.' && !retryVisible && (!phase || phase === 'unavailable')) return 'unavailable';
  return 'pending';
}

/** Classify provider requests for diagnostic counts without recording URL
 * queries, payloads, headers, credentials or unrestricted path text.
 * This is evidence only; it never grants network permission. */
export function climateMapRequestClass(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (!['maps.googleapis.com','maps.gstatic.com','maps.google.com','mt0.google.com','mt1.google.com','mt2.google.com','mt3.google.com'].includes(url.hostname)) return null;
  const p = url.pathname;
  if (p === '/maps/api/js') return 'maps-bootstrap';
  if (p.startsWith('/maps-api-v3/')) return 'maps-library';
  if (p === '/maps/api/mapsjs/gen_204' || p === '/maps/gen_204') return 'maps-telemetry';
  if (p.startsWith('/$rpc/')) {
    const operation = p.split('/').at(-1);
    if (['GetMap','GetViewportInfo','GetMetadata','GetMapTiles','GetFeature','GetTile','GetTileMetadata','GetMapFeature','GetMapFeatures'].includes(operation)) return 'maps-rpc-' + operation;
    return 'maps-rpc-other';
  }
  if (p.startsWith('/maps/vt') || p === '/vt' || p.startsWith('/maps/tiles')) return 'maps-tiles';
  return 'maps-other';
}

export function climateMapErrorCode(message) {
  const codes = ['InvalidKeyMapError','MissingKeyMapError','RefererNotAllowedMapError','BillingNotEnabledMapError','ApiNotActivatedMapError','ApiTargetBlockedMapError','OverQuotaMapError','ExpiredKeyMapError','ProjectDeniedMapError','UnauthorizedURLForClientIdMapError','NotLoadingAPIFromGoogleMapsError'];
  return codes.find(code => String(message).includes(code)) || null;
}
