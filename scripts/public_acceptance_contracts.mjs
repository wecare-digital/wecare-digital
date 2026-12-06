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

// Provider diagnostics contain only allowlisted host labels and error codes.
// Never retain a URL, query string, key, console message, or request payload.
const MAPS_HOSTS = new Set(['maps.googleapis.com','maps.gstatic.com','maps.google.com','khms0.google.com','khms1.google.com','mt0.google.com','mt1.google.com','mt2.google.com','mt3.google.com']);
const MAPS_ERROR_CODES = [
  'RefererNotAllowedMapError','ApiNotActivatedMapError','ApiTargetBlockedMapError',
  'BillingNotEnabledMapError','InvalidKeyMapError','MissingKeyMapError',
  'ExpiredKeyMapError','OverQuotaMapError','ProjectDeniedMapError',
  'REQUEST_DENIED','NotLoadingAPIFromGoogleMapsError','TOSViolationMapError','UnauthorizedURLForClientIdMapError'
];
export function mapProviderHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && MAPS_HOSTS.has(u.hostname) ? u.hostname : null;
  } catch { return null; }
}
export function mapProviderErrorCodes(message) {
  if (typeof message !== 'string') return [];
  return MAPS_ERROR_CODES.filter(code => new RegExp('\\b'+code+'\\b').test(message));
}

// Fixed operation categories only; never return raw paths or queries.
export function climateMapRequestClass(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  if (!mapProviderHost(url)) return null;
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


// The live Maps SDK uses a POST transport for its viewport metadata read.
// This is NOT a general Google, POST, RPC, or same-origin write exemption.
// Bind the single observed operation to the anonymous live climate frame.
export function isClimateViewportRead({liveClimate,url,method,resourceType,frameUrl,bodyBytes}) {
  if (liveClimate !== true || method !== 'POST' || !['xhr','fetch'].includes(resourceType) ||
      !Number.isInteger(bodyBytes) || bodyBytes < 1 || bodyBytes > 128 * 1024) return false;
  try {
    const target = new URL(url), frame = new URL(frameUrl);
    return target.origin === 'https://maps.googleapis.com' && !target.username && !target.password && !target.hash &&
      target.pathname === '/$rpc/google.internal.maps.mapsjs.v1.MapsJsInternalService/GetViewportInfo' &&
      frame.origin === 'https://wecare.digital' && !frame.username && !frame.password &&
      frame.pathname === '/atmos/nano-climate/';
  } catch { return false; }
}
