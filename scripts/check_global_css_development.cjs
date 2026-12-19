'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { globalStylesheetName, globalStylesheetUrls } = require('./generate-global-css.cjs');
const { setTimeout: wait } = require('node:timers/promises');

async function until(predicate) {
  const deadline = Date.now() + 20000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'CSS regeneration did not complete');
    await wait(25);
  }
}

test('development CSS rebuilds on source edits, retries after errors, and stops on cleanup', async () => {
  let watchGlobalCss;
  try { ({ watchGlobalCss } = require('./dev-with-global-css.cjs')); }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  assert.equal(typeof watchGlobalCss, 'function', 'development CSS watcher is missing');
  const root = mkdtempSync(join(tmpdir(), 'wecare-css-watch-'));
  const styles = join(root, 'src', 'styles');
  mkdirSync(styles, { recursive: true });
  const source = join(styles, 'tokens.css');
  const output = join(root, 'generated.css');
  const errors = [];
  const regenerate = () => {
    const css = readFileSync(source, 'utf8');
    if (css === 'invalid') throw new Error('invalid CSS fixture');
    writeFileSync(output, css);
  };
  writeFileSync(source, 'initial');
  regenerate();
  const stop = watchGlobalCss(root, ['tokens.css'], regenerate, {
    interval: 30, debounce: 25, onError: error => errors.push(error.message),
  });
  try {
    writeFileSync(source, 'updated CSS');
    await until(() => readFileSync(output, 'utf8') === 'updated CSS');
    writeFileSync(source, 'invalid');
    await until(() => errors.length === 1);
    assert.equal(readFileSync(output, 'utf8'), 'updated CSS');
    writeFileSync(source, 'corrected CSS');
    await until(() => readFileSync(output, 'utf8') === 'corrected CSS');
    stop();
    writeFileSync(source, 'after cleanup');
    await wait(200);
    assert.equal(readFileSync(output, 'utf8'), 'corrected CSS');
  } finally {
    stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test('production stylesheet URLs pin exact bytes; development retains stable aliases', () => {
  const root = mkdtempSync(join(tmpdir(), 'wecare-global-css-version-'));
  const vendor = join(root,'public','vendor');
  mkdirSync(vendor,{recursive:true});
  try {
    for (const name of ['public','workspace']) {
      const css = '/* '+name+' */ .sample{color:black}';
      writeFileSync(join(vendor,'global-'+name+'.css'),css);
      writeFileSync(join(vendor,globalStylesheetName(name,css)),css);
    }
    const original=globalStylesheetUrls(root,true);
    assert.match(original.public,/^\/vendor\/global-public\.[a-f0-9]{64}\.css$/);
    assert.match(original.workspace,/^\/vendor\/global-workspace\.[a-f0-9]{64}\.css$/);
    assert.equal(globalStylesheetUrls(root,false).public,'/vendor/global-public.css');
    const changed='/* changed */ .sample{color:green}';
    writeFileSync(join(vendor,'global-public.css'),changed);
    assert.throws(()=>globalStylesheetUrls(root,true),/ENOENT/);
    const changedFile=join(vendor,globalStylesheetName('public',changed));
    writeFileSync(changedFile,changed);
    const next=globalStylesheetUrls(root,true);
    assert.notEqual(next.public,original.public);
    assert.equal(next.workspace,original.workspace);
    writeFileSync(changedFile,'wrong bytes');
    assert.throws(()=>globalStylesheetUrls(root,true),/Versioned stylesheet bytes differ/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('public-lite prunes only positively staff Layout-scoped rules', () => {
  const {pruneStaffLayoutRules} = require('./generate-global-css.cjs');
  const source = '.layout .a{color:red}.layout,.public{color:blue}.layout-other{color:green}:root{--x:1}@media(min-width:1px){.layout:hover{color:pink}.public{color:black}}@keyframes move{from{opacity:0}to{opacity:1}}';
  const result = pruneStaffLayoutRules(source);
  assert.equal(result.removed, 2);
  assert.doesNotMatch(result.css, /color:red|color:pink/);
  for (const keep of ['.layout,.public','.layout-other',':root','color:black','@keyframes move']) assert.ok(result.css.includes(keep), keep);
  const app = readFileSync(join(__dirname,'..','src/pages/_app.tsx'),'utf8');
  assert.match(app,/if \( isPublic \)[\s\S]*?<link rel="stylesheet" href=\{ GLOBAL_PUBLIC_LITE_STYLESHEET \}/);
  assert.match(app,/router\.pathname === '\/vault'[\s\S]*?<link rel="stylesheet" href=\{ GLOBAL_PUBLIC_STYLESHEET \}/);
});

test('public-lite also excludes explicitly staff-only authenticated surface roots', () => {
  const {pruneStaffLayoutRules} = require('./generate-global-css.cjs');
  const source = '.workspace-shell .a{color:red}.pf-auth-surface .a{color:red}.contacts-auth-surface:hover{color:red}.contacts-auth-modal .a{color:red}.workspace-shell-extra{color:blue}.pf-auth-surface,.public{color:blue}:not(.contacts-auth-modal){color:blue}@media(min-width:1px){.contacts-auth-modal .b{color:red}}';
  const result = pruneStaffLayoutRules(source);
  assert.equal(result.removed, 5);
  assert.doesNotMatch(result.css, /color:red/);
  assert.match(result.css, /\.workspace-shell-extra/);
  assert.match(result.css, /\.pf-auth-surface,\.public/);
  assert.match(result.css, /:not\(\.contacts-auth-modal\)/);
});

test('public policy tail stays dynamically split with SSR; Home is excluded by the shared resolver', () => {
  const app=readFileSync(join(__dirname,'..','src/pages/_app.tsx'),'utf8');
  assert.match(app,/const PublicPolicyDetails = dynamic\( \(\) => import\( '\.\.\/components\/public\/PublicPolicyDetails' \) \);/);
  assert.match(app,/\{ !focusedCheckout && <>\s*<ErrorBoundary fallback=\{ null \}><PublicPolicyDetails \/><\/ErrorBoundary>/);
  assert.doesNotMatch(app,/\{ router\.pathname !== '\/' && <ErrorBoundary fallback=\{ null \}><PublicPolicyDetails/);
  const resolver=readFileSync(join(__dirname,'..','src/content/publicPolicyDetails.ts'),'utf8');
  assert.match(resolver,/if \( pathname === '\/' \|\| pathname === '\/404' \) return null;/);
  const policies=JSON.parse(readFileSync(join(__dirname,'..','src/content/productDataPolicies.json'),'utf8'));
  assert.equal(policies['/'].commerce,false);
  assert.deepEqual(policies['/'].rows.map(row=>row.label),['Applicable policies']);
  assert.deepEqual(policies['/'].rows[0].links.map(link=>link.href),['/terms/','/privacy/']);
});

test('public-lite excludes verified workspace-specific classes but retains mixed selectors', () => {
  const {pruneStaffLayoutRules} = require('./generate-global-css.cjs');
  const result = pruneStaffLayoutRules('.whatsapp-inbox .row{color:red}.waba-selector{color:red}.floating-agent-container{color:red}.pf-preset-table td{color:red}.pf-item-fields{color:red}.waba-selector,.public{color:blue}.pf-item-fields-extra{color:blue}');
  assert.equal(result.removed, 5);
  assert.doesNotMatch(result.css, /color:red/);
  assert.match(result.css, /\.waba-selector,\.public/);
  assert.match(result.css, /\.pf-item-fields-extra/);
});
