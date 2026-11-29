import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { loadTsxModule } from './helpers/loadTsx.mjs';

const { exports: { formatEnvironmentSections } } = loadTsxModule({
  file: 'src/components/VayuLokEnvironmentData.ts',
  globals: { require: name => name.includes('constants') ? { API_BASE: 'https://unit-test.invalid' } : {} },
});

test('PVGIS and SPARTAN retain missing, zero and historical semantics', () => {
  const items = formatEnvironmentSections({sources:{
    pvgis:{status:'budget_limited'},
    spartan:{status:'ok',site:'Delhi',pm25UgM3:41.52,endDate:'2024-03-06',method:'filter'},
  }});
  assert.equal(items.length,2);
  assert.equal(items[0].rows.length,0);
  assert.match(items[0].note,/budget/);
  assert.match(items[1].note,/Historical scientific/);
  assert.ok(items[1].rows.some(x=>x.value==='2024-03-06'));
});

test('removed sources are ignored and disabled sources are hidden', () => {
  const items = formatEnvironmentSections({sources:{
    elevation:{status:'ok',elevationM:5}, cpcb:{status:'ok',station:'X'}, solar:{status:'ok',panels:3},
    solar_data_layers:{status:'ok',imageryQuality:'HIGH'}, solarDataLayers:{status:'ok',imageryQuality:'HIGH'},
    pvgis:{status:'disabled'}, spartan:{status:'no_data'},
  }});
  assert.equal(items.map(x=>x.key).join(','),'spartan');
  assert.match(items[0].note,/No supported reading/);
});

test('source addition preserves the shared hero and original map design', () => {
  const page=readFileSync(new URL('../src/pages/atmos/nano-climate.tsx',import.meta.url),'utf8');
  const live=readFileSync(new URL('../src/components/VayuLokLive.tsx',import.meta.url),'utf8');
  assert.match(page, /badgeLabel="Nano Climate by WECARE.DIGITAL"/);
  assert.match(page, /words=\{ cycleWords \}/);
  assert.match(page, /<VayuLokApprovedGlobe/);
  assert.doesNotMatch(page, /atlasEnabled\s*\?|vl-atlas-page-head/);
  assert.ok(live.includes('padding-inline-start:10px;border-inline-start:3px solid var(--lime)'));
  assert.equal((live.match(/ref=\{ mapHost \}/g)||[]).length,1);
  assert.doesNotMatch(live, /useVayuLokEnvironmentData|Environmental insights|location_context/);
});

test('environment cards are keyed to the selected coordinates so a new search never shows older place data', () => {
  const source=readFileSync(new URL('../src/components/VayuLokEnvironmentData.ts',import.meta.url),'utf8');
  assert.match(source, /const key = active \? \[lat, lng, region\]\.join\( ':' \)/);
  assert.match(source, /result\?\.key === key \? result\.data : loading/);
  assert.match(source, /envelope\.latitude !== lat \|\| envelope\.longitude !== lng/);
  assert.match(source, /controller\.abort\(\)/);
});

test('historical weather serves only the 30 day range from the raw table under the 1 GiB cap', () => {
  const server=readFileSync(new URL('../gcp/vayulok-weather-insights/server.mjs',import.meta.url),'utf8');
  assert.match(server, /HARD_MAX_BYTES_PER_QUERY = 1073741824n/);
  assert.match(server, /requested > 0n && requested < ceiling \? requested : ceiling/);
  assert.match(server, /lat === null \|\| lng === null \|\| range !== '30d'/);
  assert.doesNotMatch(server, /!range\s*===/);
  assert.doesNotMatch(server, /'1y'|'5y'|aggregate|AGGREGATE/i);
  assert.match(server, /reserveQueryBudget\(\)/);
  assert.match(server, /\], RANGE_MAX_BYTES_BILLED\['30d'\]\);/);
  assert.match(server, /import \{ cleanSummary, decodeRows, parseNumber \} from '\.\/weather-data\.mjs'/);
  const docker=readFileSync(new URL('../gcp/vayulok-weather-insights/Dockerfile',import.meta.url),'utf8');
  assert.match(docker, /COPY package\.json server\.mjs weather-data\.mjs \.\//);
  assert.equal(existsSync(new URL('../gcp/vayulok-weather-insights/aggregate.mjs',import.meta.url)), false);
});

test('the weather history widget offers only the working 30 day range', () => {
  const ui=readFileSync(new URL('../src/components/VayuLokWeatherInsights.tsx',import.meta.url),'utf8');
  assert.match(ui, /type Range = '30d';/);
  assert.doesNotMatch(ui, /'1y'|'5y'|coveragePartial/);
});

test('weather-insights server returns 400 for any range other than 30d', async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [new URL('../gcp/vayulok-weather-insights/server.mjs', import.meta.url).pathname], {
    env: { ...process.env, PORT: String(port), ALLOW_ORIGINLESS: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 10000);
      child.once('error', reject);
      child.stdout.once('data', () => { clearTimeout(timer); resolve(); });
    });
    const base = `http://127.0.0.1:${port}/v1/weather-insights?lat=28.6&lng=77.2`;
    for (const range of ['1y', '5y', '7d', 'anything', '30dx']) {
      const response = await fetch(`${base}&range=${range}`);
      assert.equal(response.status, 400, `range=${range}`);
      assert.deepEqual(await response.json(), { error: 'invalid_request' });
    }
    const badCoords = await fetch(`http://127.0.0.1:${port}/v1/weather-insights?lat=999&lng=77.2&range=30d`);
    assert.equal(badCoords.status, 400);
  } finally {
    child.kill();
  }
});
