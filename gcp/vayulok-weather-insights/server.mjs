import http from 'node:http';
import { URL } from 'node:url';
import { cleanSummary, decodeRows, parseNumber, historyWindow, weatherSql } from './weather-data.mjs';

const PORT = Number(process.env.PORT || 8080);
const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || process.env.BQ_PROJECT || 'wecaredigitalbw';
const DATASET = process.env.WEATHER_INSIGHTS_DATASET || 'weather_insights';
const LOCATION = process.env.BQ_LOCATION || 'US';
const TABLE_OVERRIDE = process.env.WEATHER_INSIGHTS_TABLE || 'wecaredigitalbw.weather_insights.weather_history_in';
// Safety first: no Nano Climate request may scan more than 1 GiB. Higher environment
// values cannot silently bypass this absolute ceiling. Both supported ranges use bounded UTC partitions.
const HARD_MAX_BYTES_PER_QUERY = 1073741824n;
const GLOBAL_MAX_BYTES_BILLED = String(process.env.BQ_MAX_BYTES_BILLED || '');
function boundedQueryBytes(value, ceiling = HARD_MAX_BYTES_PER_QUERY) {
  try {
    const requested = BigInt(String(value || '0'));
    return String(requested > 0n && requested < ceiling ? requested : ceiling);
  } catch {
    return String(ceiling);
  }
}
const RANGE_MAX_BYTES_BILLED = {
  '7d': boundedQueryBytes(process.env.BQ_MAX_BYTES_BILLED_7D || GLOBAL_MAX_BYTES_BILLED),
  '30d': boundedQueryBytes(process.env.BQ_MAX_BYTES_BILLED_30D || GLOBAL_MAX_BYTES_BILLED),
};
// Defence in depth: at most eight query attempts per UTC day per process by
// default (never more than twelve). This is NOT a project-global quota:
// Cloud Run replicas/restarts can each have fresh counters. An actual Google
// Cloud project-level BigQuery query-usage quota is still mandatory.
const INSTANCE_MAX_DAILY_QUERY_ATTEMPTS = Math.max(0, Math.min(12,
  Number.isFinite(Number(process.env.INSIGHTS_INSTANCE_MAX_DAILY_QUERIES))
    ? Math.trunc(Number(process.env.INSIGHTS_INSTANCE_MAX_DAILY_QUERIES)) : 8
));
const CACHE_TTL_MS = Number(process.env.INSIGHTS_CACHE_TTL_MS || 24 * 60 * 60 * 1000);
const RATE_LIMIT_PER_MINUTE = Number(process.env.INSIGHTS_RATE_LIMIT_PER_MINUTE || 30);
const PROJECT_QUOTA_VERIFIED = process.env.INSIGHTS_PROJECT_QUOTA_VERIFIED === 'true';
const ALLOW_ORIGINLESS = process.env.ALLOW_ORIGINLESS === '1';
const DEBUG_SCHEMA = process.env.DEBUG_SCHEMA === '1';
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || 'https://wecare.digital')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
);

const cache = new Map();
const inFlight = new Map();
const rate = new Map();
let queryDay = '';
let queryAttemptsToday = 0;
function reserveQueryBudget() {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== queryDay) { queryDay = day; queryAttemptsToday = 0; }
  if (queryAttemptsToday >= INSTANCE_MAX_DAILY_QUERY_ATTEMPTS) return false;
  queryAttemptsToday += 1;
  return true;
}
let tokenCache = { token: '', expiresAt: 0 };

const COLUMN_CANDIDATES = {
  time: ['forecast_time', 'observed_at', 'observation_time', 'timestamp', 'valid_time', 'date_time', 'datetime'],
  geography: ['geography'],
  geographyPolygon: ['geography_polygon'],
  lat: ['latitude', 'lat', 'grid_latitude'],
  lng: ['longitude', 'lng', 'lon', 'grid_longitude'],
  temp: ['temperature_c', 'temperature_celsius', 'air_temperature_c', 'temp_c'],
  rain: ['qpf_mm', 'precipitation_mm', 'rain_mm'],
  humidity: ['relative_humidity_percent', 'relative_humidity_pct', 'humidity_pct'],
};

function json(res, status, body, origin = '') {
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': status === 200 ? 'public, max-age=300, stale-while-revalidate=3600' : 'no-store',
    'x-content-type-options': 'nosniff',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers.vary = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function corsAllowed(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) return ALLOW_ORIGINLESS;
  return ALLOWED_ORIGINS.has(origin);
}

function rateAllowed(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '');
  const key = forwarded.split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  const minute = Math.floor(Date.now() / 60000);
  const current = rate.get(key);
  if (!current || current.minute !== minute) {
    for (const [id, entry] of rate) if (entry.minute !== minute) rate.delete(id);
    if (rate.size >= 1024) return false;
    rate.set(key, { minute, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= RATE_LIMIT_PER_MINUTE;
}

function validPath(value) {
  return /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(value);
}

function validTable(value) {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(value);
}

async function accessToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt - 60000) return tokenCache.token;
  const response = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' } },
  );
  if (!response.ok) throw new Error('metadata_token_' + response.status);
  const body = await response.json();
  tokenCache = {
    token: body.access_token,
    expiresAt: Date.now() + Number(body.expires_in || 300) * 1000,
  };
  return tokenCache.token;
}

async function bqFetch(path, init = {}) {
  const token = await accessToken();
  const response = await fetch('https://bigquery.googleapis.com/bigquery/v2/' + path, {
    ...init,
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.error?.message || 'bigquery_http_' + response.status;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return body;
}

function flattenFields(fields, prefix = '') {
  const out = [];
  for (const field of fields || []) {
    const path = prefix ? prefix + '.' + field.name : field.name;
    out.push({ path, type: field.type, mode: field.mode || 'NULLABLE' });
    if (Array.isArray(field.fields)) out.push(...flattenFields(field.fields, path));
  }
  return out;
}

function envColumn(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) return '';
  if (!validPath(value)) throw new Error('invalid_column_' + name.toLowerCase());
  return value;
}

function findCandidate(fields, candidates) {
  for (const candidate of candidates) {
    const match = fields.find((field) => field.path.toLowerCase() === candidate);
    if (match) return match.path;
  }
  return '';
}

async function discoverSource() {
  let table = TABLE_OVERRIDE.trim();
  if (table && !validTable(table)) throw new Error('invalid_weather_insights_table');

  if (!table) {
    const listing = await bqFetch(
      'projects/' + encodeURIComponent(PROJECT) +
      '/datasets/' + encodeURIComponent(DATASET) +
      '/tables?maxResults=100',
    );
    const tables = (listing.tables || [])
      .map((entry) => entry.tableReference)
      .filter(Boolean);
    if (tables.length !== 1) {
      return {
        ready: false,
        reason: tables.length ? 'table_configuration_required' : 'linked_dataset_empty',
        tableCount: tables.length,
        tables: DEBUG_SCHEMA ? tables.map((t) => t.tableId) : undefined,
      };
    }
    table = tables[0].projectId + '.' + tables[0].datasetId + '.' + tables[0].tableId;
  }

  const parts = table.split('.');
  const metadata = await bqFetch(
    'projects/' + encodeURIComponent(parts[0]) +
    '/datasets/' + encodeURIComponent(parts[1]) +
    '/tables/' + encodeURIComponent(parts[2]),
  );
  const fields = flattenFields(metadata.schema?.fields || []);

  const columns = {
    time: envColumn('WEATHER_INSIGHTS_TIME_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.time),
    geography: envColumn('WEATHER_INSIGHTS_GEOGRAPHY_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.geography),
    geographyPolygon: envColumn('WEATHER_INSIGHTS_GEOGRAPHY_POLYGON_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.geographyPolygon),
    lat: envColumn('WEATHER_INSIGHTS_LAT_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.lat),
    lng: envColumn('WEATHER_INSIGHTS_LNG_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.lng),
    temp: envColumn('WEATHER_INSIGHTS_TEMP_C_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.temp),
    rain: envColumn('WEATHER_INSIGHTS_RAIN_MM_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.rain),
    humidity: envColumn('WEATHER_INSIGHTS_HUMIDITY_PCT_COLUMN') || findCandidate(fields, COLUMN_CANDIDATES.humidity),
  };

  const missing = ['time', 'temp', 'rain', 'humidity', 'geography'].filter(key => !columns[key] || !fields.some(field => field.path === columns[key]));
  return {
    ready: missing.length === 0,
    reason: missing.length ? 'column_configuration_required' : 'ready',
    table,
    columns,
    missing,
    schema: DEBUG_SCHEMA ? fields : undefined,
  };
}

function param(name, type, value) {
  return {
    name,
    parameterType: { type },
    parameterValue: { value: String(value) },
  };
}

async function runQuery(query, parameters, maximumBytesBilled) {
  const request = {
    query,
    useLegacySql: false,
    useQueryCache: true,
    maximumBytesBilled,
    labels: {component:'nano_climate', feature:'weather_history'},
    timeoutMs: 20000,
    location: LOCATION,
    parameterMode: 'NAMED',
    queryParameters: parameters,
  };
  let result = await bqFetch(
    'projects/' + encodeURIComponent(PROJECT) + '/queries',
    { method: 'POST', body: JSON.stringify(request) },
  );

  if (!result.jobComplete && result.jobReference?.jobId) {
    const jobId = encodeURIComponent(result.jobReference.jobId);
    for (let attempt = 0; attempt < 8 && !result.jobComplete; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      result = await bqFetch(
        'projects/' + encodeURIComponent(PROJECT) +
        '/queries/' + jobId +
        '?location=' + encodeURIComponent(result.jobReference.location || LOCATION) +
        '&timeoutMs=10000',
      );
    }
  }
  if (!result.jobComplete || result.errors?.length || result.pageToken) throw new Error('bigquery_query_incomplete');
  console.log(JSON.stringify({event:'nano_climate_history_query',bytesProcessed:result.totalBytesProcessed??null,bytesBilled:result.totalBytesBilled??null,cacheHit:result.cacheHit??null}));
  return decodeRows(result);
}

async function statusPayload() {
  if (!PROJECT_QUOTA_VERIFIED) return {ok:false,reason:'unavailable'};
  try {
    const source = await discoverSource();
    return {
      ok: source.ready,
      project: PROJECT,
      dataset: DATASET,
      location: LOCATION,
      // Enables operators to confirm the Cloud Run revision actually has the
      // protective budget code; AWS Amplify builds do not deploy this service.
      costGuard: { maxBytesBilledByRange: RANGE_MAX_BYTES_BILLED, instanceMaxDailyQueryAttempts: INSTANCE_MAX_DAILY_QUERY_ATTEMPTS, projectQuotaVerified: PROJECT_QUOTA_VERIFIED },
      historyRanges: ['7d','30d'],
      reason: source.reason,
      tableCount: source.tableCount,
      table: source.ready || DEBUG_SCHEMA ? source.table : undefined,
      columns: source.ready || DEBUG_SCHEMA ? source.columns : undefined,
      missing: source.missing,
      tables: source.tables,
      schema: source.schema,
    };
  } catch (error) {
    const message = String(error?.message || error);
    if (/Not found|404/i.test(message)) {
      return { ok: false, project: PROJECT, dataset: DATASET, location: LOCATION, reason: 'linked_dataset_missing' };
    }
    // Raw BigQuery messages can carry project and query internals; keep them in server logs only.
    console.warn(JSON.stringify({ event: 'bigquery_source_unavailable', detail: DEBUG_SCHEMA ? message.slice(0, 300) : undefined }));
    return { ok: false, project: PROJECT, dataset: DATASET, location: LOCATION, reason: 'bigquery_unavailable' };
  }
}

async function handleInsights(req, res, url) {
  const origin = String(req.headers.origin || '');
  if (!corsAllowed(req)) return json(res, 403, { error: 'origin_not_allowed' }, origin);
  if (!PROJECT_QUOTA_VERIFIED) return json(res,503,{error:'unavailable'},origin);
  if (!rateAllowed(req)) return json(res, 429, { error: 'rate_limited' }, origin);

  const lat = parseNumber(url.searchParams.get('lat'), -90, 90);
  const lng = parseNumber(url.searchParams.get('lng'), -180, 180);
  const range = String(url.searchParams.get('range') || '30d').toLowerCase();
  if (lat === null || lng === null || !Object.hasOwn(RANGE_MAX_BYTES_BILLED,range)) {
    return json(res, 400, { error: 'invalid_request' }, origin);
  }


  const gridLat = Math.round(lat * 10) / 10;
  const gridLng = Math.round(lng * 10) / 10;
  const cacheKey = [gridLat.toFixed(1), gridLng.toFixed(1), range].join(':');
  const cachedEntry = cache.get(cacheKey);
  const cached = cachedEntry && Date.now() - cachedEntry.ts < 7 * 86400000 ? cachedEntry : null;
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return json(res, 200, { ...cached.body, cached: true }, origin);
  }

  // Budget failures must not trigger an uncapped fallback query. Use an
  // expired in-process summary if one exists, with truthful staleness metadata.
  const budgetFallback = () => {
    if (cached) return json(res, 200, { ...cached.body, cached: true, stale: true }, origin);
    return json(res, 429, { error: 'query_budget_reached' }, origin);
  };

  // Simultaneous requests for the same grid/range share one BigQuery query.
  let pending = inFlight.get(cacheKey);
  if (!pending) {
    if (!reserveQueryBudget()) return budgetFallback();
    pending = (async () => {
      const source = await discoverSource();
      if (!source.ready) {
        const error = new Error(source.reason);
        error.code = source.reason;
        throw error;
      }
      const window = historyWindow(range);
      const rows = await runQuery(weatherSql(source), [
        param('lat', 'FLOAT64', gridLat),
        param('lng', 'FLOAT64', gridLng),
        param('start_ts', 'TIMESTAMP', window.start),
        param('end_ts', 'TIMESTAMP', window.end),
        param('expected_hours', 'INT64', window.hours),
      ], RANGE_MAX_BYTES_BILLED[range]);
      const summary = cleanSummary(rows[0], range);
      if (!summary) {
        const error = new Error('no_historical_weather_for_location');
        error.code = 'no_historical_weather_for_location';
        throw error;
      }
      const body = {
        ok: true,
        ...summary,
        coverage_start: summary.coverageStart,
        coverage_end: summary.coverageEnd,
        generatedAt: new Date().toISOString(),
      };
      cache.set(cacheKey, { ts: Date.now(), body });
      // Cloud Run's in-memory cache is optional and bounded, not durable.
      if (cache.size > 256) cache.delete(cache.keys().next().value);
      return body;
    })();
    inFlight.set(cacheKey, pending);
  }

  try {
    const body = await pending;
    return json(res, 200, body, origin);
  } catch (error) {
    // Cached data is always preferable to attempting another expensive query.
    if (cached) return json(res, 200, { ...cached.body, cached: true, stale: true }, origin);
    const message = String(error?.message || error);
    const tooLarge = /maximum bytes billed|bytes.*limit|limit.*bytes billed|billingTierLimitExceeded/i.test(message);
    console.warn(JSON.stringify({event:'nano_climate_history_failure',range,costLimit:tooLarge}));
    const code = error?.code || (tooLarge ? 'query_cost_cap_exceeded' : 'weather_insights_query_failed');
    const status = tooLarge || code === 'query_cost_cap_exceeded' ? 422 : code === 'no_historical_weather_for_location' ? 404 : 503;
    if (DEBUG_SCHEMA) console.warn(JSON.stringify({ event: 'nano_climate_history_failure_detail', detail: message.slice(0, 300) }));
    return json(res, status, { error: code }, origin);
  } finally {
    if (inFlight.get(cacheKey) === pending) inFlight.delete(cacheKey);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');

  if (req.method === 'OPTIONS') {
    const origin = String(req.headers.origin || '');
    if (!origin || !ALLOWED_ORIGINS.has(origin)) return json(res, 403, { error: 'origin_not_allowed' }, origin);
    res.writeHead(204, {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET,OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '3600',
      vary: 'Origin',
    });
    return res.end();
  }

  if (req.method === 'GET' && url.pathname === '/healthz') {
    return json(res, 200, { ok: true, service: 'vayulok-weather-insights' });
  }

  if (req.method === 'GET' && url.pathname === '/v1/weather-insights/status') {
    const status = await statusPayload();
    return json(res, status.ok ? 200 : 503, status, String(req.headers.origin || ''));
  }

  if (req.method === 'GET' && url.pathname === '/v1/weather-insights') {
    return handleInsights(req, res, url);
  }

  return json(res, 404, { error: 'not_found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(JSON.stringify({
    service: 'vayulok-weather-insights',
    port: PORT,
    project: PROJECT,
    dataset: DATASET,
    location: LOCATION,
    maxBytesBilledByRange: RANGE_MAX_BYTES_BILLED,
    instanceMaxDailyQueryAttempts: INSTANCE_MAX_DAILY_QUERY_ATTEMPTS,
  }));
});
