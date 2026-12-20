// Run after npm run build. Read only the static export, including signed-out gates.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
const root = resolve(process.argv[2] || 'out');
const read = file => readFileSync(join(root, file), 'utf8');
const cssFiles = new Set();
const totals = { pages: 0, articles: 0, guides: 0, searchInputs: 0, workspace: 0 };
const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
for (const file of files) {
  const path = file.replaceAll('\\', '/');
  if (!/(^|\/)index\.html$/.test(path) || path === '404/index.html' || path.startsWith('_next/')) continue;
  const html = read(path);
  const style = html.match(/href="(\/vendor\/global-(?:public|workspace)[.\w-]*\.css)"/);
  assert.ok(style, path + ' missing global stylesheet');
  cssFiles.add(style[1]);
  totals.pages++;
  if (path.startsWith('ws/')) totals.workspace++;
  if (path.startsWith('post/')) {
    const classes = html.match(/<h1\b[^>]*class="([^"]*)"/)?.[1].split(/\s+/);
    assert.ok(classes?.includes('post-title'), path);
    totals.articles++;
  }
  if (/^elsewhere\/visa\/[^/]+\/index.html$/.test(path)) totals.guides++;
  const inputs = html.match(/<input\b[^>]*\btype="search"/g) || [];
  const frames = html.match(/<[^>]+\sdata-public-search-field="(?:standard|compact)"/g) || [];
  assert.equal(inputs.length, frames.length, path + ' search inputs and shared frames');
  assert.ok((html.match(/data-public-field-label-row=/g) || []).length >= frames.length, path);
  totals.searchInputs += inputs.length;
}
// Only check referenced assets. A repeat build can retain archived hashes.
assert.ok([...cssFiles].some(name => name.startsWith('/vendor/global-workspace.')), 'Missing workspace stylesheet');
for (const file of cssFiles) {
  const css = read(file);
  for (const role of ['--public-amber-edge','--public-purple-edge','--public-green-edge','--public-blue-edge',
    '--public-search-shell-radius','--public-search-field-surface','--public-title-stroke-height','--public-focus-outline',
    '--reading-measure','--reading-link-offset','--reading-target-gap']) {
    assert.ok(css.includes(role+':'), file+' missing '+role);
  }
}
assert.equal(totals.guides, 250);
assert.ok(totals.articles && totals.workspace && totals.searchInputs);
console.log('Shared design export', totals);
