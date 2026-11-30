// Pure BigQuery decoding and historical-weather normalization. No I/O.

function finiteNumber(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function parseNumber(value, min, max) {
  const n = finiteNumber(value);
  return n !== null && n >= min && n <= max ? n : null;
}

function decodeValue(field, cell) {
  if (!cell || cell.v === null || cell.v === undefined) return null;
  // BigQuery repeated RECORD cells are arrays, not single record objects.
  if (field.mode === 'REPEATED') {
    return Array.isArray(cell.v)
      ? cell.v.map((item) => decodeValue({ ...field, mode: 'NULLABLE' }, item))
      : null;
  }
  if (field.type === 'RECORD' || field.type === 'STRUCT') {
    if (!Array.isArray(cell.v?.f)) return null;
    const nested = {};
    (field.fields || []).forEach((child, index) => {
      nested[child.name] = decodeValue(child, cell.v.f[index]);
    });
    return nested;
  }
  const value = cell.v;
  if (['INTEGER', 'INT64', 'FLOAT', 'FLOAT64', 'NUMERIC', 'BIGNUMERIC'].includes(field.type)) {
    return finiteNumber(value);
  }
  if (field.type === 'BOOLEAN' || field.type === 'BOOL') return value === true || value === 'true';
  if (field.type === 'TIMESTAMP') {
    const seconds = finiteNumber(value);
    if (seconds !== null) {
      const timestamp = new Date(seconds * 1000);
      return Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : null;
    }
    return null;
  }
  return value;
}

export function decodeRows(result) {
  const fields = result.schema?.fields || [];
  return (result.rows || []).map((row) => {
    const out = {};
    fields.forEach((field, index) => {
      out[field.name] = decodeValue(field, row.f?.[index]);
    });
    return out;
  });
}

export function cleanSummary(row, range) {
  const sampleHours = finiteNumber(row?.sample_hours);
  if (!Number.isSafeInteger(sampleHours) || sampleHours <= 0) return null;
  const round = (value, digits = 1) => {
    const n = finiteNumber(value);
    if (n === null) return null;
    const scale = 10 ** digits;
    const rounded = Math.round(n * scale) / scale;
    return Number.isFinite(rounded) ? rounded : null;
  };
  const expectedHours=range==='7d'?168:range==='30d'?720:0;
  if (!expectedHours || sampleHours>expectedHours) return null;
  const daily=Array.isArray(row.daily)?row.daily.flatMap(item=>{
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item?.day||'') || !Number.isFinite(Date.parse(item.day+'T00:00:00Z'))) return [];
    const hours=finiteNumber(item.sample_hours), tempHours=finiteNumber(item.temperature_hours);
    if(!Number.isSafeInteger(hours)||hours<1||hours>24||!Number.isSafeInteger(tempHours)||tempHours<0||tempHours>hours)return [];
    return [{day:item.day,sampleHours:hours,temperatureHours:tempHours,meanTemperatureC:round(item.mean_temperature_c),
      minTemperatureC:round(item.min_temperature_c),maxTemperatureC:round(item.max_temperature_c),
      precipitationMm:hours===24?round(item.precipitation_mm):null,meanHumidityPct:round(item.mean_humidity_pct)}];
  }):[];
  if(!daily.length||daily.length>expectedHours/24||new Set(daily.map(item=>item.day)).size!==daily.length||
      daily.reduce((sum,item)=>sum+item.sampleHours,0)!==sampleHours)return null;
  return {
    range,
    coverageStart: row.coverage_start || null,
    coverageEnd: row.coverage_end || null,
    gridDistanceKm: round(row.grid_distance_km, 2),
    sampleHours,
    expectedHours,
    temperatureHours:finiteNumber(row.temperature_hours),
    precipitationHours:finiteNumber(row.precipitation_hours),
    humidityHours:finiteNumber(row.humidity_hours),
    meanTemperatureC: round(row.mean_temperature_c),
    minTemperatureC: round(row.min_temperature_c),
    maxTemperatureC: round(row.max_temperature_c),
    precipitationMm: round(row.precipitation_mm),
    meanHumidityPct: round(row.mean_humidity_pct),
    daily,
  };
}


export function historyWindow(range, now = new Date()) {
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 0;
  if (!days || !Number.isFinite(now.getTime())) throw new Error('invalid_history_window');
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1);
  return { start:new Date(end-days*86400000).toISOString(), end:new Date(end).toISOString(), hours:days*24 };
}

export function weatherSql(source) {
  const c=source.columns||{};
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(source.table||'') ||
      !['time','temp','rain','humidity','geography'].every(key=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(c[key]||''))) throw new Error('unsupported_history_schema');
  const table=String.fromCharCode(96)+source.table+String.fromCharCode(96);
  // One nearest cell for the whole interval; conflicting duplicate readings stay null.
  return [
    'WITH nearby AS (',
    ' SELECT '+c.time+' AS observed_at, '+c.temp+' AS temperature_c, '+c.rain+' AS precipitation_mm, '+c.humidity+' AS humidity_pct,',
    ' ST_DISTANCE('+c.geography+',ST_GEOGPOINT(@lng,@lat)) AS distance_m,',
    ' DENSE_RANK() OVER (ORDER BY ST_DISTANCE('+c.geography+',ST_GEOGPOINT(@lng,@lat)),ST_ASTEXT('+c.geography+')) AS cell_rank',
    ' FROM '+table,
    ' WHERE '+c.time+' >= @start_ts AND '+c.time+' < @end_ts',
    ' AND ST_INTERSECTSBOX('+c.geography+',GREATEST(-180,@lng-0.05),GREATEST(-90,@lat-0.05),LEAST(180,@lng+0.05),LEAST(90,@lat+0.05))',
    '), base AS (',
    ' SELECT observed_at, MAX(distance_m) AS distance_m,',
    ' IF(MIN(temperature_c)=MAX(temperature_c),MIN(temperature_c),NULL) AS temperature_c,',
    ' IF(MIN(precipitation_mm)=MAX(precipitation_mm),MIN(precipitation_mm),NULL) AS precipitation_mm,',
    ' IF(MIN(humidity_pct)=MAX(humidity_pct),MIN(humidity_pct),NULL) AS humidity_pct',
    ' FROM nearby WHERE cell_rank=1 GROUP BY observed_at',
    '), daily AS (',
    ' SELECT DATE(observed_at) AS day, AVG(temperature_c) AS mean_temperature_c, MIN(temperature_c) AS min_temperature_c,',
    ' MAX(temperature_c) AS max_temperature_c, IF(COUNT(precipitation_mm)=24,SUM(precipitation_mm),NULL) AS precipitation_mm,',
    ' AVG(humidity_pct) AS mean_humidity_pct, COUNT(*) AS sample_hours, COUNT(temperature_c) AS temperature_hours',
    ' FROM base GROUP BY day',
    ') SELECT MAX(distance_m)/1000 AS grid_distance_km, MIN(observed_at) AS coverage_start, MAX(observed_at) AS coverage_end,',
    ' COUNT(*) AS sample_hours, COUNT(temperature_c) AS temperature_hours, COUNT(precipitation_mm) AS precipitation_hours, COUNT(humidity_pct) AS humidity_hours,',
    ' AVG(temperature_c) AS mean_temperature_c, MIN(temperature_c) AS min_temperature_c, MAX(temperature_c) AS max_temperature_c,',
    ' IF(COUNT(precipitation_mm)=@expected_hours,SUM(precipitation_mm),NULL) AS precipitation_mm, AVG(humidity_pct) AS mean_humidity_pct,',
    ' ARRAY(SELECT AS STRUCT CAST(day AS STRING) AS day,mean_temperature_c,min_temperature_c,max_temperature_c,precipitation_mm,mean_humidity_pct,sample_hours,temperature_hours FROM daily ORDER BY day) AS daily',
    ' FROM base',
  ].join('\n');
}
