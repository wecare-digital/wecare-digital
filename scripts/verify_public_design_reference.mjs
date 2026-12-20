#!/usr/bin/env node
/**
 * Build a temporary, isolated Next.js fixture from the exact production gallery
 * and production CSS import order. No new public route, account, session, or
 * provider credential. Requires the repository's installed dependencies and
 * Playwright/Chromium in a QA environment (not a production dependency).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { verifyWorkspacePageShell } from './verify_workspace_page_shell.mjs';
import { verifyWorkspaceControls } from './verify_workspace_controls.mjs';
import { verifyWorkspaceDataPresentation } from './verify_workspace_data_presentation.mjs';
import { verifyWorkspaceDialogs } from './verify_workspace_dialogs.mjs';
import { verifySharedV4Fields } from './verify_shared_v4_fields.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const scope = process.env.PUBLIC_DESIGN_SCOPE || 'all';
assert.ok(['all', 'master'].includes(scope), 'Choose all or master gallery coverage');
const mode = process.env.PUBLIC_DESIGN_MODE || 'check';
assert.ok(['check', 'record', 'compare'].includes(mode), 'Choose check, record or compare');
const baseline = process.env.PUBLIC_DESIGN_BASELINE ? resolve(process.env.PUBLIC_DESIGN_BASELINE) : null;
if (mode !== 'check') assert.ok(baseline, 'Set PUBLIC_DESIGN_BASELINE to an explicit baseline directory');
const output = process.env.PUBLIC_DESIGN_OUTPUT ? resolve(process.env.PUBLIC_DESIGN_OUTPUT) : await mkdtemp(join(tmpdir(), 'wecare-design-evidence-'));
assert.ok(!baseline || (output !== baseline && !output.startsWith(baseline + sep) && !baseline.startsWith(output + sep)), 'Baseline and actual evidence must be separate directories');
await mkdir(output, { recursive: true });
const { chromium } = await import('playwright').catch(() => { throw new Error('Install Playwright and Chromium in the separate QA environment.'); });
const { AxeBuilder } = await import('@axe-core/playwright').catch(() => { throw new Error('Install @axe-core/playwright in the separate QA environment (not a production dependency).'); });
const accessibilityTags = ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'];
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (process.env.PUBLIC_QA_REVISION) assert.equal(revision, process.env.PUBLIC_QA_REVISION, 'Gallery checkout must match the expected revision');
// A focused working-tree run records exact source hashes instead of claiming a
// clean release revision. The existing all/record/compare gate remains strict.
if (scope === 'master') {
  assert.equal(mode, 'check', 'Master gallery coverage is independent of public screenshot baselines');
  const focusedBrowser = await chromium.launch({ headless: true, ...(process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE } : {}) });
  try {
    await verifyMasterDesignReference({ browser: focusedBrowser, root, output, revision });
  } finally { await focusedBrowser.close(); }
  console.log('Master gallery focused QA complete; evidence: ' + output);
  process.exit(0);
}
assert.equal(execFileSync('git', ['status','--porcelain','--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim(), '', 'Gallery requires a clean tracked checkout');
const fixture = await mkdtemp(join(tmpdir(), 'wecare-public-design-fixture-'));
const scenarios = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'narrow', width: 320, height: 800 },
  { name: 'fold-cover', width: 280, height: 653 },
  { name: 'phone-rtl', width: 390, height: 844, rtl: true },
  { name: 'forced-colors', width: 390, height: 844, forcedColors: 'active' },
];
const components = [
  'src/components/workspace/platform/PublicDesignReference.tsx',
  'src/components/ui/IconButton.tsx',
  'src/components/ui/Button.tsx',
  'src/components/ui/ActionGlyph.tsx',
  'src/components/ui/FieldFeedback.tsx',
  'src/contexts/ActionFeedbackSlot.tsx',
  'src/hooks/useActionStatus.ts',
  'src/components/ui/Spinner.tsx',
  'src/components/ui/Modal.tsx',
  'src/components/ui/InfoTooltip.tsx',
  'src/components/ui/Table.tsx',
  'src/components/ui/DataLoading.tsx',
  'src/components/ui/EmptyState.tsx',
  'src/lib/scrollLock.ts',
  'src/lib/useHydrated.ts',
  'src/lib/scheduleRequest.ts',
  'src/lib/dialogKeyboard.ts',
  'src/lib/design-tokens.ts',
  'src/components/PublicSearchDropdown.tsx',
  'src/components/SearchMatchText.tsx',
  'src/lib/navigationSearch.ts',
  'src/components/PublicSearchControls.tsx',
  'src/components/SearchClearButton.tsx',
  'src/components/VoiceSearchMic.tsx',
  'src/components/PublicSelectionControls.tsx',
  'src/components/ui/Switch.tsx',
  'src/components/PublicProgress.tsx',
  'src/components/public/PublicNotice.tsx',
  'src/components/NanoClimateUiPrimitives.tsx',
  'src/components/NanoClimatePresentation.ts',
  'src/components/NanoClimateLive.helpers.ts',
  'src/components/NanoClimateLive.types.ts',
  'src/lib/publicVoiceSearch.ts',
  'src/lib/iconGlyphs.tsx',
  'src/hooks/useOverlay.ts',
  'src/lib/overlayStack.ts',
  'src/lib/recordPresentation.ts',
  'src/components/ui/Checkbox.tsx',
  'src/components/public/PublicControlShelf.tsx',
  'src/components/BrandBadge.tsx',
  'src/components/RotatingPill.tsx',
  'src/lib/publicHeroRotation.ts',
  'src/components/public/BharatStateProfile.tsx',
  'src/lib/actionOutcome.ts',
  'src/lib/design-tokens.generated.ts',
  'src/components/BrandMark.tsx',
  'src/components/SearchResultPresentation.tsx',
  'src/components/public/PublicDataResults.tsx',
  'src/components/public/usePublicShelf.ts',
  'src/components/ui/ActionDisclosure.tsx',
  'src/components/ui/ActionLink.tsx',
  'src/components/ui/DataCoverageNotice.tsx',
  'src/components/ui/Pagination.tsx',
  'src/components/ui/Popover.tsx',
  'src/components/ui/Select.tsx',
  'src/components/ui/Tabs.tsx',
  'src/content/bharatStates.json',
  'src/lib/bharatGeography.ts',
  'src/lib/dataQuery.ts',
  'src/lib/dataState.ts',
  'src/lib/formatting.ts',
  'src/lib/money.ts',
  'src/lib/publicShelfGeometry.ts',
  'src/lib/workspaceControlContracts.ts',
  'src/lib/workspaceDataNavigation.ts',
];
const { writeGlobalStyles, globalStylesheetUrls } = await import('./generate-global-css.cjs').then(module => module.default);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
let server, browser;
const evidence = [];
try {
  for (const file of components) {
    const dest = join(fixture, file);
    await mkdir(dirname(dest), { recursive: true });
    await cp(join(root, file), dest);
  }
  await cp(join(root, 'src/styles'), join(fixture, 'src/styles'), { recursive: true });
  await symlink(join(root, 'node_modules'), join(fixture, 'node_modules'), 'junction');
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  await writeFile(join(fixture, 'package.json'), JSON.stringify({ name: 'wecare-public-design-fixture', private: true, type: 'module', dependencies: pkg.dependencies, devDependencies: pkg.devDependencies }));
  // Same compiler options the app relies on: some copied libs import with a literal `.ts` specifier.
  await writeFile(join(fixture, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2020', lib: ['dom', 'dom.iterable', 'esnext'], allowJs: true, skipLibCheck: true, strict: true, noEmit: true, esModuleInterop: true, module: 'esnext', moduleResolution: 'bundler', allowImportingTsExtensions: true, resolveJsonModule: true, isolatedModules: true, jsx: 'react-jsx', incremental: true, plugins: [{ name: 'next' }] }, include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'], exclude: ['node_modules'] }));
  await writeFile(join(fixture, 'next.config.mjs'), "export default { output: 'export', reactStrictMode: true, images: { unoptimized: true } };\n");
  await mkdir(join(fixture, 'src/pages'), { recursive: true });
  writeGlobalStyles(root, join(fixture, 'public', 'vendor'));
  await cp(join(root,'public/fonts'),join(fixture,'public/fonts'),{recursive:true});
  const stylesheet=globalStylesheetUrls(fixture,true).public;
  await writeFile(join(fixture, 'src/pages/_app.tsx'), "import type { AppProps } from 'next/app';\nimport Head from 'next/head';\nexport default function App({ Component, pageProps }: AppProps) { return <><Head><link rel=\"stylesheet\" href=\""+stylesheet+"\" /><link rel=\"stylesheet\" href=\"/fonts/inter-4.1.css\" /></Head><Component {...pageProps} /></>; }\n");
  await writeFile(join(fixture, 'src/pages/index.tsx'), "import PublicDesignReference from '../components/workspace/platform/PublicDesignReference';\nexport default function Fixture() { return <main style={{maxWidth:1300, margin:'0 auto', padding:'16px', boxSizing:'border-box'}}><PublicDesignReference /></main>; }\n");
  // Deliberately do not inherit application credentials or public provider keys.
  execFileSync(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'build', '--webpack'], {
    cwd: fixture, stdio: 'inherit', timeout: 300000,
    env: { PATH: process.env.PATH || '', HOME: process.env.HOME || fixture, TMPDIR: tmpdir(), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' },
  });
  const webroot = join(fixture, 'out');
  server = createServer(async (req, res) => {
    try {
      if (!['GET', 'HEAD'].includes(req.method || '')) { res.writeHead(405); res.end(); return; }
      const pathname = decodeURIComponent(new URL(req.url || '/', 'http://127.0.0.1').pathname);
      const file = resolve(webroot, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(webroot + sep)) { res.writeHead(403); res.end(); return; }
      const content = await readFile(file);
      res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch { res.writeHead(404); res.end(); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, ...(process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE } : {}) });
  const environment = { browser: browser.version(), platform: process.platform, arch: process.arch, deviceScaleFactor: 1, reducedMotion: 'reduce' };
  if (mode === 'compare') {
    const manifest = JSON.parse(await readFile(join(baseline, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.environment, environment, 'Use the same Chromium/OS environment as the approved baseline');
  }
  for (const scenario of scenarios) {
    const context = await browser.newContext({
      viewport: { width: scenario.width, height: scenario.height }, deviceScaleFactor: 1,
      locale: 'en-IN', timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce',
      forcedColors: scenario.forcedColors || 'none', serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const blocked = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === origin && ['GET', 'HEAD'].includes(request.method())) return route.continue();
      blocked.push(request.method() + ' ' + new URL(request.url()).origin);
      return route.abort();
    });
    if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', ws => ws.close());
    await context.addInitScript(() => {
      window.__previewSpeechAttempts = 0;
      class ForbiddenSpeech { constructor() { window.__previewSpeechAttempts++; throw Error('Voice preview must not construct speech recognition'); } }
      Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: ForbiddenSpeech });
      Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: ForbiddenSpeech });
    });
    try {
      await page.goto(origin, { waitUntil: 'networkidle' });
      const gallery = page.locator('[data-public-design-scope]');
      await gallery.getByRole('heading', { name: 'Public component gallery' }).waitFor();
      // Exercise every interaction under the scenario's direction, not just its screenshot.
      if (scenario.rtl) await gallery.getByRole('group', { name: 'Preview direction' }).getByRole('button', { name: 'RTL' }).click();
      assert.equal(await gallery.locator('.reference-canvas').getAttribute('dir'), scenario.rtl ? 'rtl' : 'ltr');
      if (scenario.rtl) assert.equal(await gallery.locator('.reference-canvas').evaluate(el => getComputedStyle(el).direction), 'rtl');
      assert.equal(await gallery.locator('#reference-note-count bdi').evaluate(el => getComputedStyle(el).direction), 'ltr', 'Numeric character count keeps value/limit order in RTL');
      const accessibility = [];
      const audit = async label => {
        const result = await new AxeBuilder({page}).include('[data-public-design-scope]').withTags(accessibilityTags).analyze();
        accessibility.push({ label, violations: result.violations.map(v => ({id:v.id, impact:v.impact, nodes:v.nodes.map(n => ({target:n.target, failureSummary:n.failureSummary}))})), incomplete: result.incomplete.map(v => ({id:v.id, nodes:v.nodes.map(n => n.target)})) });
        await writeFile(join(output, scenario.name + '-accessibility.json'), JSON.stringify(accessibility, null, 2));
      };
      await audit('resting');
      const search = gallery.getByRole('searchbox', { name: 'Search sample measurements' });
      assert.equal(await gallery.getByText('Search sample measurements', { exact: true }).count(), 1, 'Search has one permanent visual label');
      assert.equal(await gallery.locator('[data-public-search-icon], .public-search-icon').count(), 0, 'Icon-free public search');
      assert.ok(await search.evaluate(el => parseFloat(getComputedStyle(el).paddingInlineStart) <= 12), 'No reserved magnifier space');
      const assertRoundedSearch = async label => {
        const radii = await search.evaluate(el => {
          const style = getComputedStyle(el);
          return [style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomLeftRadius,style.borderBottomRightRadius];
        });
        assert.ok(radii.every(radius => radius === '10px'), 'Rounded shared search corners: ' + label + ' (' + radii.join(', ') + ')');
      };
      const sharedSurface = async () => search.evaluate(el => {
        const parent=el.parentElement, style=getComputedStyle(parent), inputStyle=getComputedStyle(el), bounds=parent.getBoundingClientRect();
        const buttons=[...parent.querySelectorAll(':scope > button.public-search-clear,:scope > button.voice-search-mic')];
        const controls=[el,...buttons].map(node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,radius:getComputedStyle(node).borderTopLeftRadius,mic:node.classList.contains('voice-search-mic'),bg:getComputedStyle(node).backgroundColor};});
        return {focusVisible:el.matches(':focus-visible'),inputShadow:inputStyle.boxShadow,focusSize:inputStyle.backgroundSize,focusImage:inputStyle.backgroundImage,radius:style.borderTopLeftRadius,underline:style.borderBottomWidth,underlineColor:style.borderTopColor,topWidth:style.borderTopWidth,outlineColor:style.outlineColor,outlineWidth:style.outlineStyle==='none'?'0px':style.outlineWidth,outlineStyle:style.outlineStyle,caretColor:inputStyle.caretColor,image:style.backgroundImage,inputColor:inputStyle.color,background:style.backgroundColor,inputBackground:inputStyle.backgroundColor,controls,contained:controls.every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1),overlap:controls.some((a,i)=>controls.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1))};
      });
      const idle=await sharedSurface();
      assert.equal(idle.radius,'13px','Approved integrated search frame');
      assert.equal(idle.underline,'2px','Stable perimeter');
      assert.equal(idle.topWidth,'2px','Stable top edge');
      if (!scenario.forcedColors) {
        assert.equal(idle.background,'rgb(243, 249, 224)','Pale lime field');
        assert.equal(idle.image,'none','Flat field');
        assert.equal(idle.inputColor,'rgb(26, 58, 42)','Forest search text');
        assert.equal(idle.inputBackground,'rgba(0, 0, 0, 0)','Input shares container tint');
      }
      assert.ok(idle.contained && !idle.overlap,'Idle search controls fit within the unified surface');
      if (!scenario.forcedColors) assert.equal(await gallery.getByRole('button', { name: 'Voice search (preview only)' }).first().evaluate(el=>getComputedStyle(el).borderInlineStartWidth),'0px','No microphone divider');
      await assertRoundedSearch('idle');
      const placeholder = await search.getAttribute('placeholder');
      assert.ok(placeholder,'Search retains its real placeholder');
      assert.ok(await search.evaluate(el=>Number(getComputedStyle(el,'::placeholder').opacity)>0),'Idle placeholder visible');
      await search.focus();
      // Require actual focus and the approved frame without a dark perimeter.
      await page.waitForFunction(el => el === document.activeElement && el.parentElement.matches(':focus-within'), await search.elementHandle());
      if (!scenario.forcedColors) await page.waitForFunction(el => getComputedStyle(el.parentElement).backgroundColor === 'rgb(235, 245, 210)', await search.elementHandle());
      if (!scenario.forcedColors) await page.waitForFunction(el => getComputedStyle(el.parentElement).borderTopColor === 'rgb(209, 244, 112)', await search.elementHandle());
      if (scenario.forcedColors) {
        assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches),'Forced-colours emulation is active');
        await page.waitForFunction(el => {
          const style = getComputedStyle(el.parentElement);
          return !['none','hidden'].includes(style.outlineStyle) && parseFloat(style.outlineWidth) >= 2;
        }, await search.elementHandle(), {timeout:3000});
      }
      const focused=await sharedSurface();
      if (!scenario.forcedColors) {
        assert.equal(focused.background,'rgb(235, 245, 210)','Shared tonal active frame');
        assert.equal(focused.image,'none');
        assert.equal(idle.underlineColor,'rgba(0, 0, 0, 0)','Integrated search reserves a transparent idle perimeter');
        assert.equal(focused.underlineColor,'rgb(209, 244, 112)','Active lime perimeter');
        assert.equal(focused.outlineStyle,'none');assert.equal(focused.outlineWidth,'0px');
        if(focused.focusVisible){assert.equal(focused.inputShadow,'none');assert.equal(focused.focusSize,'24px 2px');assert.match(focused.focusImage,/linear-gradient/);}
        assert.equal(focused.caretColor,'rgb(26, 58, 42)','Visible forest caret');
        assert.equal(focused.underline,idle.underline,'Focus does not change underline thickness');
      } else {
        assert.ok(!['none','hidden'].includes(focused.outlineStyle)&&parseFloat(focused.outlineWidth)>=2,'Forced-colours search retains a visible outline');
      }
      await assertRoundedSearch('focus');
      assert.equal(await search.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'1','Approved focused voice-search prompt visible');
      assert.equal(await search.getAttribute('placeholder'),placeholder,'Placeholder attribute unchanged');
      await search.fill('wind');
      await gallery.getByText('1 result', { exact: true }).waitFor();
      const typed=await sharedSurface();
      if (!scenario.forcedColors) {assert.equal(typed.outlineStyle,'none');if(typed.focusVisible){assert.equal(typed.inputShadow,'none');assert.equal(typed.focusSize,'24px 2px');assert.match(typed.focusImage,/linear-gradient/);}assert.equal(typed.underlineColor,'rgb(209, 244, 112)','Typing retains lime accent');assert.equal(typed.caretColor,'rgb(26, 58, 42)','Caret remains visible while typing');}
      assert.equal(await search.inputValue(),'wind','Actual query is retained');
      assert.equal(typed.controls.length,3,'Input, clear and preview microphone share one surface');
      assert.ok(typed.contained && !typed.overlap,'Typed search controls do not overlap even when wrapping');
      assert.ok(typed.controls.slice(1).every(r=>r.width>=43 && r.height>=43 && r.radius==='50%'),'Rounded accessories retain touch targets');
      assert.equal(await gallery.locator('[data-reference-search-results]').innerText(), '1 result');
      if (!scenario.forcedColors && await page.evaluate(()=>matchMedia('(hover: hover) and (pointer: fine)').matches)) {
        const clear=gallery.getByRole('button',{name:'Clear search',exact:true});
        await clear.hover();
        await page.waitForFunction(el=>getComputedStyle(el).backgroundColor==='rgb(209, 244, 112)',await clear.elementHandle());
        assert.equal(await clear.evaluate(el=>getComputedStyle(el) .borderRadius),'50%','Circular lime accessory hover');
      }
      await gallery.getByRole('button', { name: 'Clear search', exact: true }).click();
      assert.equal(await search.inputValue(), '');
      assert.ok(await search.evaluate(el => el === document.activeElement), 'Clear restores search focus');
      await assertRoundedSearch('cleared');
      assert.equal(await search.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'1','Cleared voice-search prompt restored while focused');
      await search.blur();
      assert.ok(await search.evaluate(el=>Number(getComputedStyle(el,'::placeholder').opacity)>0),'Empty placeholder restored on blur');
      assert.equal(await search.getAttribute('placeholder'),placeholder,'Placeholder attribute remains unchanged');
      assert.ok(await gallery.getByRole('button', { name: 'Voice search (preview only)' }).evaluateAll(els => els.length > 0 && els.every(el => el.disabled)));
      const trigger = gallery.locator('.public-picker-trigger');
      await trigger.click();
      const combo = gallery.getByRole('combobox', { name: 'Search measurement' });
      assert.equal(await gallery.locator('[data-public-picker-search] > svg, [data-public-search-icon], .public-search-icon').count(), 0, 'Icon-free searchable picker');
      await combo.focus();
      assert.equal(await combo.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'1','Shared focused voice picker prompt visible');
      if (!scenario.forcedColors) {
        await page.waitForFunction(el=>getComputedStyle(el.parentElement).borderTopColor==='rgb(209, 244, 112)',await combo.elementHandle());
        assert.equal(await combo.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgb(235, 245, 210)','Compact picker shares active search surface');
         assert.equal(await combo.evaluate(el=>getComputedStyle(el.parentElement).outlineStyle),'none','No redundant picker focus ring');
      } else {
        assert.ok(await combo.evaluate(el=>{const s=getComputedStyle(el.parentElement);return !['none','hidden'].includes(s.outlineStyle)&&parseFloat(s.outlineWidth)>=2;}),'Forced-colours picker retains system focus');
      }
      await combo.fill('zzzzzz-no-match');
      await gallery.locator('.public-picker-empty').waitFor({state:'visible'});
      assert.equal(await gallery.locator('.public-picker-list').getByRole('option').count(),0,'No fabricated matches');
      await gallery.locator('.public-picker-search').getByRole('button',{name:'Clear search'}).click();
      assert.equal(await combo.inputValue(),'','Clear restores picker query');
      await combo.fill('humidity');
      await gallery.getByRole('option', { name: /Humidity/ }).waitFor();
      const pickerRadii=await combo.evaluate(el=>({frame:getComputedStyle(el.parentElement).borderRadius,input:getComputedStyle(el).borderRadius,accessories:[...el.parentElement.querySelectorAll('button.public-search-clear,button.voice-search-mic')].map(node=>getComputedStyle(node).borderRadius)}));
      assert.equal(pickerRadii.frame,'13px','Connected picker search frame');
      assert.equal(pickerRadii.input,'10px','Native picker query radius');
      assert.ok(pickerRadii.accessories.length>=1&&pickerRadii.accessories.every(radius=>radius==='50%'),'Circular picker accessories');
      assert.equal(await gallery.locator('.public-picker-list').getByRole('option').count(),1,'One actual matching measurement');
      const matchedOption=gallery.getByRole('option',{name:/Humidity/});
      assert.equal(await matchedOption.getAttribute('data-active'),'true','Single matching option is active');
      assert.equal(await matchedOption.getAttribute('aria-selected'),'false','Active result is not yet the committed selection');
      assert.equal(await combo.getAttribute('aria-activedescendant'),await matchedOption.getAttribute('id'),'Keyboard active descendant matches the real result');
      if (!scenario.forcedColors) assert.equal(await matchedOption.evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));return getComputedStyle(el).backgroundColor}),'rgb(235, 245, 210)','Keyboard-active result is distinct from a committed lime selection');
      else assert.ok(await matchedOption.evaluate(el=>(()=>{const s=getComputedStyle(el);return !['none','hidden'].includes(s.outlineStyle)&&parseFloat(s.outlineWidth)>=2;})()),'Forced-colors active option remains visible');
      await audit('open filtered picker');
      await combo.press('Enter');
      assert.match(await trigger.innerText(), /Humidity/);
      assert.ok(await trigger.evaluate(el => el === document.activeElement), 'Selection restores trigger focus');
      await trigger.click();
      const selectedOption=gallery.getByRole('option',{name:/Humidity/});
      await selectedOption.waitFor({state:'visible'});
      assert.equal(await selectedOption.getAttribute('aria-selected'),'true');
      if (!scenario.forcedColors) assert.equal(await selectedOption.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(209, 244, 112)','Committed selection uses brand lime');
      await combo.press('Escape');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      assert.ok(await trigger.evaluate(el => el === document.activeElement), 'Escape restores trigger focus');
      const modeGroup = gallery.getByRole('group', { name: 'Climate mode' });
      await modeGroup.getByRole('button', { name: 'Weather', exact: true }).click();
      assert.equal(await modeGroup.getByRole('button', { name: 'Weather', exact: true }).getAttribute('aria-pressed'), 'true');
      assert.ok(await modeGroup.getByRole('button', { name: 'Forecast (disabled)' }).isDisabled());
      const toggle = gallery.getByRole('switch', { name: 'Heatmap (sample)' });
      await toggle.focus(); await toggle.press('Space');
      assert.equal(await toggle.getAttribute('aria-checked'), 'true');
      const switchGeometry=await toggle.locator('.public-switch-track').evaluate(el=>{const track=el.getBoundingClientRect(),thumb=el.firstElementChild.getBoundingClientRect();return {width:track.width,height:track.height,thumbWidth:thumb.width,thumbHeight:thumb.height,contained:thumb.left>=track.left&&thumb.right<=track.right&&thumb.top>=track.top&&thumb.bottom<=track.bottom};});
      assert.equal(switchGeometry.width,50);assert.equal(switchGeometry.height,28);
      assert.equal(switchGeometry.thumbWidth,22);assert.equal(switchGeometry.thumbHeight,22);
      assert.ok(switchGeometry.contained,'Switch thumb remains inside the track in either direction');
      assert.ok(await gallery.getByRole('switch', { name: 'Disabled switch' }).isDisabled());
      const slider = gallery.getByRole('slider', { name: 'Sample opacity' });
      await slider.focus(); await slider.press('Home'); await slider.press(scenario.rtl ? 'ArrowLeft' : 'ArrowRight');
      assert.equal(await slider.inputValue(), '1');
      assert.equal(await slider.getAttribute('aria-valuetext'), '1 percent');
      assert.ok(await slider.evaluate(el => {const s=getComputedStyle(el.nextElementSibling);return !['none','hidden'].includes(s.outlineStyle)&&parseFloat(s.outlineWidth)>=2;}), 'Keyboard slider focus must remain visible');
      assert.ok(await gallery.getByRole('slider', { name: 'Disabled opacity' }).isDisabled());
      const progress = gallery.getByRole('progressbar', { name: 'Sample humidity' });
      assert.equal(await progress.getAttribute('aria-valuenow'), '64');
      assert.equal(await progress.locator('.public-progress-handle').count(), 0);
      assert.deepEqual(await progress.evaluate(el => { const css = getComputedStyle(el); return [css.height, css.columnGap]; }), ['8px', '4px']);
      const primary = gallery.getByRole('button', { name: 'Continue (sample)' });
      const buttonStyle = await primary.evaluate(el => ({ height: el.getBoundingClientRect().height, radius: getComputedStyle(el).borderTopLeftRadius, background: getComputedStyle(el).backgroundColor }));
      assert.ok(buttonStyle.height >= 44, 'Primary action target');
      assert.equal(buttonStyle.radius, '13px');
      if (!scenario.forcedColors) assert.equal(buttonStyle.background, 'rgb(209, 244, 112)');
      await primary.click();
      await gallery.getByText('Sample action completed.', { exact: true }).waitFor();
      assert.ok(await gallery.getByRole('button', { name: 'Disabled action' }).isDisabled());
      const processing = gallery.getByRole('button', { name: 'Processing…' });
      assert.ok(await processing.isDisabled());
      assert.equal(await processing.getAttribute('aria-busy'),'true');
      assert.equal(await processing.evaluate(el=>el.disabled),false,'Busy action keeps its keyboard position');
      await processing.focus();
      assert.ok(await processing.evaluate(el=>el===document.activeElement),'Busy action remains focusable');
      assert.equal(await processing.evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))),false,'Busy action cancels activation');
      if (!scenario.forcedColors) {
        const disabledSkin=await gallery.getByRole('button',{name:'Disabled action'}).evaluate(el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,opacity:s.opacity};});
        assert.deepEqual(disabledSkin,{background:'rgb(241, 243, 239)',opacity:'1'});
        const loadingSkin=await processing.evaluate(el=>{const s=getComputedStyle(el),svg=el.querySelector('[data-wc-action-progress]'),indicator=getComputedStyle(svg);return {background:s.backgroundColor,radius:s.borderTopLeftRadius,indicator:indicator.animationName,track:getComputedStyle(svg.querySelector('circle')).stroke,arc:getComputedStyle(svg.querySelector('path')).stroke,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};});
        assert.equal(loadingSkin.background,'rgb(235, 245, 210)');
        assert.equal(loadingSkin.radius,'13px');
        assert.equal(loadingSkin.track,'rgb(178, 203, 112)');
        assert.equal(loadingSkin.arc,'rgb(26, 58, 42)');
        assert.equal(loadingSkin.indicator,loadingSkin.reduced?'none':'public-form-spin');
      }
      const sampleName = gallery.getByRole('textbox', { name: 'First name' });
      const sampleLastName = gallery.getByRole('textbox', { name: 'Last name' });
      assert.equal(await sampleName.getAttribute('placeholder'),'First name');
      assert.equal(await sampleLastName.getAttribute('placeholder'),'Last name');
      const sampleNote = gallery.getByRole('textbox', { name: 'Sample note' });
      const sampleSubmit = gallery.getByRole('button', { name: 'Submit sample' });
      assert.ok(await sampleSubmit.isDisabled());
      await sampleName.fill('Synthetic customer');
      await sampleNote.fill('Synthetic request only');
      const fieldGeometry = await sampleNote.evaluate(el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, minimum: getComputedStyle(el).minBlockSize, resize: getComputedStyle(el).resize }));
      assert.equal(fieldGeometry.minimum, '116px', scenario.name + ': multiline minimum before focus');
      assert.ok(fieldGeometry.height >= 116, scenario.name + ': multiline resting height');
      assert.equal(fieldGeometry.resize, 'vertical');
      await sampleName.focus();
      await page.keyboard.press('Tab');
      assert.ok(await sampleLastName.evaluate(el=>document.activeElement===el&&el.matches(':focus-visible')),'Keyboard reaches Last name after First name');
      await page.keyboard.press('Tab');
      assert.ok(await sampleNote.evaluate(el => document.activeElement === el && el.matches(':focus-visible')), 'Keyboard reaches the existing note field');
      if (!scenario.forcedColors) await page.waitForFunction(el => getComputedStyle(el.closest('[data-public-integrated-field]')).backgroundColor === 'rgb(235, 245, 210)', await sampleNote.elementHandle());
      const fieldStyle = await sampleNote.evaluate(el => {
        const s = getComputedStyle(el);
        return { background:s.backgroundColor, radius:s.borderTopLeftRadius, height:el.getBoundingClientRect().height, width:el.getBoundingClientRect().width, outline:s.outlineWidth, outlineStyle:s.outlineStyle, outlineColor:s.outlineColor, outlineOffset:s.outlineOffset, shadow:s.boxShadow, borders:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth], image:s.backgroundImage, size:s.backgroundSize };
      });
      if (!scenario.forcedColors) assert.equal(fieldStyle.radius, '13px');
      assert.ok(fieldStyle.height >= 116, scenario.name + ': focused multiline geometry ' + JSON.stringify(fieldStyle));
      assert.ok(Math.abs(fieldStyle.height - fieldGeometry.height) <= 1 && Math.abs(fieldStyle.width - fieldGeometry.width) <= 1, 'Focus must not change field dimensions');
      if (scenario.forcedColors) {
        assert.ok(parseFloat(fieldStyle.outline) >= 2 && fieldStyle.outlineStyle !== 'none', 'Forced colours retain visible system focus');
      } else {
        assert.equal(fieldStyle.background, 'rgba(0, 0, 0, 0)','Native textarea shares its integrated frame');
        assert.equal(fieldStyle.outlineStyle, 'none');
        assert.equal(await sampleNote.evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px','Integrated field has no duplicate inner perimeter');
        const labelSkin=await gallery.locator('label[for="reference-note"]').evaluate(el=>{const s=getComputedStyle(el);return {background:s.backgroundColor,decoration:s.textDecorationLine,padding:s.paddingBlockStart};});
        assert.deepEqual(labelSkin,{background:'rgb(209, 244, 112)',decoration:'none',padding:'2px'},'Connected label shares the search focus state');
        assert.equal(fieldStyle.shadow, 'none');
        assert.deepEqual(fieldStyle.borders, ['0px','0px','0px','0px']);
        assert.match(fieldStyle.image,/linear-gradient/);
        await page.waitForFunction(el=>getComputedStyle(el).backgroundSize==='24px 2px',await sampleNote.elementHandle());
      }
      // Keyboard focus and pointer hover are independent. On a narrow
      // viewport scrolling can put the old pointer over the field.
      if (!scenario.forcedColors && await page.evaluate(()=>matchMedia('(hover: hover) and (pointer: fine)').matches)) {
        await sampleSubmit.focus();
        await sampleNote.hover();
        await page.waitForFunction(el=>!el.matches(':focus')&&el.matches(':hover')&&getComputedStyle(el).borderBottomWidth==='0px',await sampleNote.elementHandle());
        assert.equal(await sampleNote.evaluate(el=>getComputedStyle(el.closest('[data-public-integrated-field]')).backgroundColor),'rgb(243, 249, 224)','Pointer hover does not claim keyboard focus');
        await sampleSubmit.hover();
      } else await page.mouse.move(0,0);
      await sampleSubmit.focus();
      assert.ok(await sampleNote.evaluate(el => el.getBoundingClientRect().height >= 116), scenario.name + ': multiline height after blur');
      if (!scenario.forcedColors) {
        await page.waitForFunction(el => getComputedStyle(el.closest('[data-public-integrated-field]')).backgroundColor === 'rgb(243, 249, 224)', await sampleNote.elementHandle());
        await page.waitForFunction(el=>getComputedStyle(el).backgroundSize==='0px 2px',await sampleNote.elementHandle());
        await page.waitForFunction(el=>!el.matches(':focus')&&!el.matches(':hover')&&getComputedStyle(el).borderBottomWidth==='0px',await sampleNote.elementHandle());
        assert.equal(await sampleNote.evaluate(el => getComputedStyle(el).outlineStyle), 'none', 'Filled field returns to resting outline on blur');
      }
      if (!scenario.forcedColors) {
        await sampleNote.evaluate(el=>el.setAttribute('aria-invalid','true'));
        assert.equal(await gallery.locator('label[for="reference-note"]').evaluate(el=>getComputedStyle(el,'::after').content),'"!"','Unmapped native invalid state retains a non-colour label cue');
        await sampleNote.focus();
         await page.waitForFunction(el=>{const s=getComputedStyle(el);return s.borderTopWidth==='0px'&&s.outlineStyle==='none';},await sampleNote.elementHandle());
         assert.equal(await gallery.locator('label[for="reference-note"]').evaluate(el=>getComputedStyle(el,'::after').content),'"!"','Focus preserves the non-colour invalid cue');
         await sampleNote.evaluate(el=>el.removeAttribute('aria-invalid'));
      }
      await sampleSubmit.click();
      await gallery.getByText('Sample form completed.', { exact: true }).waitFor();
      const sampleEmail=gallery.getByRole('textbox',{name:'Sample email'});
      await sampleEmail.fill('invalid@');await sampleEmail.blur();
      assert.equal(await sampleEmail.getAttribute('aria-invalid'),'true','Actual invalid input is exposed to assistive technology');
      assert.equal(await sampleEmail.getAttribute('aria-describedby'),'reference-email-error');
      const emailFrame=sampleEmail.locator('xpath=ancestor::*[@data-field-feedback-frame]');
      const emailNotice=emailFrame.getByRole('alert');
      assert.equal(await emailNotice.innerText(),'Enter a valid email address.');
      const emailDisclosure=emailFrame.getByRole('button',{name:'Correction required — show details'});
      assert.ok(await emailDisclosure.evaluate(el=>{const r=el.getBoundingClientRect();return r.width>=44&&r.height>=44;}),'Error disclosure retains its touch target');
      await emailDisclosure.click();
      await emailFrame.locator('[data-field-feedback-detail]').waitFor({state:'visible'});
      await audit('field validation');
      await emailFrame.getByRole('button',{name:'Correction required — hide details'}).press('Escape');
      await emailFrame.locator('[data-field-feedback-detail]').waitFor({state:'hidden'});
      await sampleEmail.fill('sample@example.com');await sampleEmail.blur();
      assert.equal(await sampleEmail.getAttribute('aria-invalid'),'false','Valid local format clears invalid semantics');
      assert.equal(await sampleEmail.getAttribute('aria-describedby'),null);
      await emailFrame.locator('[data-field-feedback-glyph="valid"]').waitFor();
      assert.equal(await emailFrame.getByRole('status').innerText(),'Email format valid','Local validation does not imply backend verification');
      const publicIcon = gallery.getByRole('button', { name: 'Refresh public example' });
      const iconGeometry = await publicIcon.evaluate(el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, radius: getComputedStyle(el).borderTopLeftRadius }));
      assert.ok(iconGeometry.width >= 44 && iconGeometry.height >= 44);
      assert.equal(iconGeometry.radius, '50%');
      await publicIcon.click();
      await gallery.getByText('Public icon action completed.', { exact: true }).waitFor();
      assert.ok(await gallery.getByRole('button', { name: 'Disabled public settings' }).isDisabled());
      const details = gallery.getByText('Sample details', { exact: true });
      await details.focus(); await details.press('Enter');
      assert.ok(await details.evaluate(el => el.parentElement.open), 'Native details opens by keyboard');
      await details.press('Space');
      assert.ok(await details.evaluate(el => !el.parentElement.open), 'Native details closes by keyboard');
      const info = gallery.getByRole('button', { name: 'About this sample' });
      await info.focus();
      const tooltip = page.getByRole('tooltip');
      await tooltip.waitFor({ state: 'visible' });
      assert.equal(await info.getAttribute('aria-describedby'), await tooltip.getAttribute('id'));
      assert.ok(await tooltip.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1; }), 'Tooltip fits viewport');
      await info.press('Escape');
      await tooltip.waitFor({ state: 'detached' });
      const dialogTrigger = gallery.getByRole('button', { name: 'Open sample dialog' });
      await dialogTrigger.click();
      const dialog = gallery.getByRole('dialog', { name: 'Sample dialog' });
      await dialog.waitFor();
      const close = dialog.getByRole('button', { name: 'Close modal' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Close modal');
      await audit('open dialog');
      await close.press('Shift+Tab');
      assert.ok(await dialog.getByRole('button', { name: 'Done' }).evaluate(el => el === document.activeElement), 'Dialog wraps keyboard focus');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.ok(await dialogTrigger.evaluate(el => el === document.activeElement), 'Dialog returns focus');
      const file = gallery.getByLabel('Sample file (local only)');
      await file.setInputFiles({ name: 'synthetic.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') });
      assert.equal(await file.evaluate(el => el.files?.[0]?.name), 'synthetic.txt');
      if (!scenario.forcedColors) assert.equal(await file.evaluate(el => getComputedStyle(el).borderTopLeftRadius), '13px');
      assert.equal(await gallery.getByRole('table', { name: 'Synthetic request summary' }).getByRole('row').count(), 3);
      const error = gallery.getByRole('alert').filter({ hasText: 'Sample reading could not be retrieved.' });
      assert.equal(await error.count(), 1);
      if (!scenario.forcedColors) {
        assert.equal(await error.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(243, 249, 224)');
        assert.equal(await error.evaluate(el => getComputedStyle(el).color), 'rgb(26, 58, 42)');
      }
      await gallery.getByRole('group', { name: 'Sample measurement units' }).getByRole('button', { name: 'Imperial' }).click();
      assert.match(await gallery.locator('.reference-reading').innerText(), /76\.28°F/);
      assert.equal(await gallery.locator('.reference-missing strong').innerText(), '—');
      await gallery.getByRole('button', { name: 'Try again (sample)' }).click();
      await gallery.getByText('Sample retry completed.', { exact: true }).waitFor();
      await gallery.getByRole('button', { name: 'Reset examples' }).click();
      if (scenario.rtl) await gallery.getByRole('group', { name: 'Preview direction' }).getByRole('button', { name: 'RTL' }).click();
      assert.equal(await gallery.locator('.reference-canvas').getAttribute('dir'), scenario.rtl ? 'rtl' : 'ltr');
      assert.equal(await sampleName.inputValue(), '');
      assert.equal(await sampleLastName.inputValue(), '');
      assert.equal(await sampleNote.inputValue(), '');
      assert.equal(await file.inputValue(), '', 'Reset clears the native file selection');
      const stamps = await gallery.locator('.vl-ui-freshness-stamp').evaluateAll(nodes => nodes.map(el => {
        const r = el.getBoundingClientRect(), parent = el.parentElement.getBoundingClientRect();
        const label = el.querySelector(':scope > span'), text = label.getBoundingClientRect();
        return {
          text: label.textContent, width: r.width, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
          fitsParent: r.left >= parent.left - 2 && r.right <= parent.right + 2,
          fitsLabel: text.left >= r.left - 2 && text.right <= r.right + 2 &&
            label.scrollWidth <= label.clientWidth + 2,
          wraps: getComputedStyle(label).whiteSpace === 'normal',
        };
      }));
      assert.equal(stamps.length, 2, 'Both freshness states are present');
      for (const stamp of stamps) {
        assert.ok(stamp.fitsParent && stamp.fitsLabel && stamp.wraps && stamp.scrollWidth <= stamp.clientWidth + 2,
          scenario.name + ': freshness stamp overflows or clips its label ' + JSON.stringify(stamp));
      }
      const bounds = await gallery.evaluate(el => {
        const r = el.getBoundingClientRect();
        return { width: r.width, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, pageWidth: document.documentElement.clientWidth, pageScroll: document.documentElement.scrollWidth };
      });
      assert.ok(bounds.scrollWidth <= bounds.clientWidth + 2 && bounds.pageScroll <= bounds.pageWidth + 2, scenario.name + ': horizontal overflow ' + JSON.stringify(bounds));
      await audit('reset');
      assert.equal(await page.evaluate(() => window.__previewSpeechAttempts), 0);
      assert.deepEqual(blocked, [], 'Fixture attempted nonlocal or non-read-only requests');
      assert.deepEqual(errors, [], 'Browser errors');
      // Remove transient focus/hover so snapshots represent the same idle state.
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(()=>[...document.fonts].some(f=>f.family.replace(/["']/g,'').toLowerCase()==='inter'&&f.status==='loaded')),scenario.name+': same-origin Inter did not load');
      const png = await gallery.screenshot({ path: join(output, scenario.name + '.png'), animations: 'disabled', caret: 'hide', scale: 'css' });
      const violations = accessibility.flatMap(a => a.violations.map(v => ({state:a.label, id:v.id, nodes:v.nodes.map(n => n.target)})));
      evidence.push({ ...scenario, file: scenario.name + '.png', sha256: createHash('sha256').update(png).digest('hex'), bounds, accessibilityFile: scenario.name + '-accessibility.json', violations });
      assert.deepEqual(violations, [], 'Accessibility findings: inspect the scenario JSON and screenshot');
      console.log(scenario.name + ': interaction, keyboard, accessibility, state, geometry and network checks passed');
    } catch (error) {
      await page.screenshot({ path: join(output, scenario.name + '-failure.png'), fullPage: true }).catch(() => {});
      throw error;
    } finally { await context.close(); }
  }
  // Workspace evidence is independent of the approved public baseline.
  if (mode === 'check') {
    await verifyMasterDesignReference({ browser, root, output, revision });
    await verifySharedV4Fields(browser);
    await verifyWorkspacePageShell({ browser, root, output, AxeBuilder });
    await verifyWorkspaceControls({ browser, root, output, AxeBuilder });
    await verifyWorkspaceDataPresentation({ browser, root, output, AxeBuilder });
    await verifyWorkspaceDialogs({ browser, root, output, AxeBuilder });
  }
  const manifest = { revision, environment, scenarios: evidence };
  // Keep the public record/compare schema stable; attach staff evidence only to checks.
  if (mode === 'check') manifest.workspaceEvidence = ['workspace-navigation.json', 'workspace-controls.json', 'workspace-data-region.json', 'workspace-data-presentation.json', 'workspace-dialogs.json'];
  if (mode === 'check') manifest.masterGalleryEvidence = 'master-gallery.json';
  await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  if (mode === 'record') {
    // Never replace an approved baseline automatically.
    await mkdir(baseline, { recursive: false });
    for (const item of evidence) await cp(join(output, item.file), join(baseline, item.file), { errorOnExist: true, force: false });
    await writeFile(join(baseline, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  } else if (mode === 'compare') {
    const approved = JSON.parse(await readFile(join(baseline, 'manifest.json'), 'utf8'));
    assert.deepEqual(approved.scenarios.map(s => s.name), evidence.map(s => s.name), 'Baseline scenario matrix changed');
    const changed = [];
    for (const item of evidence) {
      const expected = await readFile(join(baseline, item.file));
      const actual = await readFile(join(output, item.file));
      if (!expected.equals(actual)) changed.push(item.name);
    }
    assert.deepEqual(changed, [], 'Visual changes: inspect actual and approved PNGs before recording a replacement baseline');
  }
  console.log('Public design reference QA complete; evidence: ' + output);
} finally {
  if (browser) await browser.close();
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await rm(fixture, { recursive: true, force: true });
}

/** Actual embedded master gallery, with production Workspace CSS and no auth or
 * provider clients. Only the unused outer Layout/SEO and Next router are stubbed.
 * Viewport sizes below are real browser viewports, not the gallery width preset. */
async function verifyMasterDesignReference({ browser, root, output, revision }) {
  const require = createRequire(import.meta.url);
  const { build } = require('esbuild');
  const { transformAsync } = require('@babel/core');
  const styledJsx = require('styled-jsx/babel');
  const { compileGlobalStyles, ORDER } = require('./generate-global-css.cjs');
  const sha256 = value => createHash('sha256').update(value).digest('hex');
  const sourceHashes = new Map();
  const remember = async file => {
    const content = await readFile(join(root, file));
    sourceHashes.set(file, sha256(content));
    return content;
  };
  for (const name of [...ORDER, 'tokens.css']) await remember(join('src/styles', name));
  await remember('scripts/verify_public_design_reference.mjs');
  const ws = process.env.PUBLIC_DESIGN_SHELL === 'ws';
  const offlineIcon = ws ? await remember('public/meta-icon.png') : null;
  const css = compileGlobalStyles(root)[ws ? 'public' : 'workspace'];
  let fonts = (await remember('public/fonts/inter-4.1.css')).toString();
  for (const match of [...fonts.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/g)]) {
    const file = join('public/fonts', match[1].split('/').pop());
    const data = await remember(file);
    fonts = fonts.replace(match[0], 'url(data:font/woff2;base64,' + data.toString('base64') + ')');
  }
  const result = await build({
    absWorkingDir: root, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
    define: { 'process.env': '{"NODE_ENV":"production"}' }, metafile: true,
    stdin: { resolveDir: root, loader: 'tsx', contents: `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {StyleRegistry} from 'styled-jsx';
import DesignReference from './src/components/workspace/platform/DesignReference';
${ws ? "import WsShell from './src/components/ws/WsShell';" : "import PageShell from './src/components/PageShell';"}
import {ActionNotificationProvider} from './src/contexts/ActionNotificationProvider';
createRoot(document.getElementById('root')).render(<StyleRegistry><ActionNotificationProvider scope="workspace">
 ${ws ? '<WsShell active="settings"><div data-master-fixture=""><DesignReference embedded/></div></WsShell>' : `
 <div className="layout workspace-shell" data-master-fixture=""><main className="main-content workspace-main"><div className="inner-content-container">
  <PageShell title="Platform" subtitle="Synthetic component verification" tabs={[{id:'design-reference',label:'Design Reference'}]} defaultTab="design-reference">
   {()=> <DesignReference embedded/>}
  </PageShell>
 </div></main></div>`}
</ActionNotificationProvider></StyleRegistry>);
` },
    plugins: [{ name: 'master-gallery-boundaries', setup(build) {
      if (ws) {
        // Do not bundle the authenticated record client into a provider-free gallery.
        build.onResolve({ filter: /\/SearchModal$/ }, () => ({path:'search', namespace:'master-search'}));
        build.onLoad({filter: /.*/, namespace:'master-search'}, () => ({contents:'export default function Search(){throw Error("Search is outside the gallery fixture")}'}));
        build.onResolve({ filter: /hooks\/useUserRole$/ }, () => ({path:'role', namespace:'master-role'}));
        build.onLoad({filter: /.*/, namespace:'master-role'}, () => ({
          contents: "export const PARTNER_WS_HOME='/ws/account/'; export const useUserRole=()=>({role:'Viewer',loading:false});"
        }));
      }
      build.onResolve({ filter: /^next(\/.*)?$/ }, args => ({ path: args.path, namespace: 'master-next' }));
      build.onLoad({ filter: /.*/, namespace: 'master-next' }, args => ({ loader: 'tsx', resolveDir: root, contents: args.path === 'next/link' ? `
import React from 'react';
export default function FixtureLink({href, prefetch, replace, scroll, ...props}) {
  return <a {...props} href={typeof href === 'string' ? href : href.pathname} />;
}` : `
import React from 'react';
const events={on(){},off(){},emit(){}};
const router={events,pathname:'/workspace/platform',asPath:'/workspace/platform/?view=design-reference',query:{view:'design-reference'},isReady:true,push:async()=>{throw Error('Unexpected fixture navigation')},replace:async()=>{throw Error('Unexpected fixture navigation')},prefetch:async()=>{}};
${ws ? "Object.assign(router,{pathname:'/ws/design-reference',asPath:'/ws/design-reference/',query:{}});" : ''}
export const useRouter=()=>router;
export const usePathname=()=>router.pathname;
export const useSearchParams=()=>new URLSearchParams('view=design-reference');
export default Object.assign(({children})=>children??null,router);
` }));
      build.onResolve({ filter: /(?:^|\/)components\/(?:Layout|SEO)$/ }, args => args.importer.endsWith('/platform/DesignReference.tsx')
        ? { path: args.path, namespace: 'master-unused-shell' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'master-unused-shell' }, () => ({ contents: "export default function UnusedOuterShell(){throw Error('The master fixture must use the embedded production gallery');}" }));
      build.onLoad({ filter: /\/src\/.*\.[cm]?[jt]sx?$/ }, async args => {
        const file = args.path.slice(root.length).replace(/^[/\\]/, '');
        const source = (await remember(file)).toString();
        // Preserve production styled-jsx scoping; esbuild alone would leave
        // :global selectors and jsx attributes as inert, unscoped markup.
        const transformed = source.includes('<style jsx') ? await transformAsync(source, {
          filename: args.path, babelrc: false, configFile: false,
          parserOpts: { plugins: ['jsx', 'typescript'] }, plugins: [[styledJsx, { optimizeForSpeed: false }]],
        }) : null;
        return { contents: transformed?.code || source, loader: extname(args.path).endsWith('x') ? 'tsx' : 'ts' };
      });
    } }],
  });
  assert.deepEqual(Object.keys(result.metafile.inputs).filter(file => /^src\/(?:api|services)\//.test(file)), [], 'Master gallery fixture must not import provider clients');
  const report = {
    revision, trackedChanges: execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean),
    syntheticOnly: true, authentication: 'No credentials or authenticated session; actual embedded component',
    environment: { browser: browser.version(), platform: process.platform, arch: process.arch, deviceScaleFactor: 1, reducedMotion: 'reduce' },
    shell: ws ? "ws" : "workspace", [ws ? "publicCssSha256" : "workspaceCssSha256"]: sha256(css), bundleSha256: sha256(result.outputFiles[0].text),
    sourceHashes: Object.fromEntries([...sourceHashes].sort(([a], [b]) => a.localeCompare(b))), scenarios: [],
  };
  const saveReport = () => writeFile(join(output, 'master-gallery.json'), JSON.stringify(report, null, 2));
  for (const scenario of [
    { name: 'master-desktop', width: 1440, height: 900 },
    { name: 'master-tablet', width: 768, height: 1024 },
    { name: 'master-phone', width: 390, height: 844 },
    { name: 'master-forced', width: 1280, height: 900, forced: true },
    { name: 'master-fold-rtl', width: 280, height: 653, rtl: true },
  ]) {
    const context = await browser.newContext({ viewport: { width: scenario.width, height: scenario.height }, deviceScaleFactor: 1,
      forcedColors: scenario.forced ? 'active' : 'none', locale: 'en-IN', timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await context.newPage(), blocked = [], errors = [];
    const entry = { ...scenario, startedAt: new Date().toISOString(), screenshots: [], checks: {}, blocked, errors };
    report.scenarios.push(entry);
    page.on('pageerror', error => errors.push(error.stack || error.message));
    // Render the existing local brand asset in place of the remote image only.
    // All other requests still fail the gallery contract.
    if (offlineIcon) entry.brandFixture = 'public/meta-icon.png';
    await context.route('**/*', route => { blocked.push(route.request().method() + ' ' + route.request().url()); return route.abort(); });
    if (offlineIcon) await context.route('https://wecare.digital/get/o/stream/media/m/wecaredigital-192-v1.svg',
      route => route.fulfill({ contentType: 'image/png', body: offlineIcon }));
    if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', socket => { blocked.push('WEBSOCKET ' + socket.url()); socket.close(); });
    try {
      await page.setContent('<!doctype html><html lang="en" dir="' + (scenario.rtl ? 'rtl' : 'ltr') + '"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic master component gallery</title></head><body><div id="root"></div></body></html>');
      // No microphone capability is exposed in this provider-free fixture.
      await page.evaluate(() => {
        Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: undefined });
        Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, value: undefined });
      });
      await page.addStyleTag({ content: fonts + '\n' + css });
      await page.addScriptTag({ content: result.outputFiles[0].text });
      assert.deepEqual(errors, [], 'Master gallery initialization errors');
      await page.getByRole('heading', { name: 'Design Reference — WECARE.DIGITAL', exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => matchMedia('(forced-colors: active)').matches), !!scenario.forced);
      await page.getByRole('button', {name: '280 px', exact: true}).click();
      await page.getByRole('button', {name: 'Try action', exact: true}).press('Space');
      await page.getByText('Selected width 280 px · Activations 1', { exact: true }).waitFor();
      await page.evaluate(() => window.scrollTo(0, 0));
      if (ws) {
        const links = page.locator('.ws-bottomnav a');
        assert.equal(await links.count(), 7);
        if (await links.first().isVisible()) {
          const sizes = await links.evaluateAll(nodes => nodes.map(n => [n.offsetWidth, n.offsetHeight]));
          assert.ok(sizes.every(([w,h]) => w >= 44 && h >= 44));
          assert.ok(await links.evaluateAll(nodes => nodes.every(node => {
            const label = node.querySelector('.ws-bottom-label');
            return label.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight;
          })), 'Each mobile label must fit its own target');
          entry.checks.mobileTargets = sizes;
        }
      }
      entry.actualViewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, direction: getComputedStyle(document.documentElement).direction,
        mobileQuery: matchMedia('(max-width: 768px)').matches, documentWidth: document.documentElement.clientWidth, documentScrollWidth: document.documentElement.scrollWidth }));
      assert.equal(entry.actualViewport.width, scenario.width, 'Actual viewport width');
      assert.equal(entry.actualViewport.height, scenario.height, 'Actual viewport height');
      assert.equal(entry.actualViewport.mobileQuery, scenario.width <= 768, 'Actual mobile media query, not a container preset');
      assert.equal(entry.actualViewport.direction, scenario.rtl ? 'rtl' : 'ltr');
      assert.ok(await page.evaluate(() => [...document.fonts].some(font => font.family.replace(/["']/g, '').toLowerCase() === 'inter' && font.status === 'loaded')), 'Production Inter font loaded');
      const catalog = page.locator('#master-workspace-catalog');
      const section = title => catalog.locator(':scope > section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
      const form = section('5. Form Inputs');
      const labels = form.locator('.form-group').filter({ has: page.getByText('Checkbox + Radio', { exact: true }) });
      const pairGeometry = await labels.locator(':scope > div').evaluate(row => {
        const bounds = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
        return { row: bounds(row), flexWrap: getComputedStyle(row).flexWrap, pairs: [...row.children].map(label => {
          const input = label.querySelector('input');
          const text = [...label.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()).flatMap(node => {
            const range = document.createRange(); range.selectNodeContents(node);
            return [...range.getClientRects()].map(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }));
          });
          return { label: label.textContent.trim(), bounds: bounds(label), input: bounds(input), text };
        }) };
      });
      assert.equal(pairGeometry.flexWrap, 'wrap');
      assert.ok(pairGeometry.row.left >= -1 && pairGeometry.row.right <= scenario.width + 1, 'Selection row fits the actual viewport');
      assert.deepEqual(pairGeometry.pairs.map(pair => pair.label), ['WhatsApp', 'SMS', 'Active', 'Inactive']);
      for (const pair of pairGeometry.pairs) {
        assert.ok(pair.text.length > 0 && Math.max(...pair.text.map(r => r.top)) - Math.min(...pair.text.map(r => r.top)) <= 1, pair.label + ' stays on one text line');
        assert.ok(pair.bounds.left >= pairGeometry.row.left - 1 && pair.bounds.right <= pairGeometry.row.right + 1, pair.label + ' fits its row');
        assert.ok(pair.text.every(r => r.left >= pair.bounds.left - 1 && r.right <= pair.bounds.right + 1), pair.label + ' text stays within its label');
        assert.ok(pair.text.every(r => scenario.rtl ? r.right <= pair.input.left - 5 : r.left >= pair.input.right + 5), pair.label + ' text does not overlap its control');
        assert.equal(pair.input.width, scenario.width <= 768 ? 44 : 24, 'Native control keeps its responsive size');
      }
      const rowCount = new Set(pairGeometry.pairs.map(pair => Math.round(pair.bounds.top))).size;
      if (scenario.width <= 390) assert.ok(rowCount > 1, 'Narrow labels wrap as intact pairs');
      entry.checks.selectionLabels = { ...pairGeometry, rowCount };
      await labels.getByRole('checkbox', { name: 'SMS', exact: true }).check();
      await labels.getByRole('radio', { name: 'Inactive', exact: true }).check();
      assert.ok(await labels.getByRole('checkbox', { name: 'SMS', exact: true }).isChecked());
      assert.ok(!(await labels.getByRole('radio', { name: 'Active', exact: true }).isChecked()));
      await labels.getByRole('checkbox', { name: 'SMS', exact: true }).uncheck();
      await labels.getByRole('radio', { name: 'Active', exact: true }).check();
      const screenshot = async (target, name) => {
        const file = scenario.name + '-' + name + '.png';
        const bytes = await target.screenshot({ path: join(output, file), animations: 'disabled', caret: 'hide', scale: 'css' });
        entry.screenshots.push({ file, sha256: sha256(bytes) });
      };
      await screenshot(labels, 'selection-labels');
      await screenshot(page, 'viewport');
      const microCard = section('34. Micro-Components').locator('.inner-card').filter({ has: page.getByRole('heading', { name: 'Toggle Switch', exact: true }) });
      const microSwitch = microCard.getByRole('switch', { name: 'Enabled', exact: true });
      const disabledSwitch = microCard.getByRole('switch', { name: 'Disabled', exact: true });
      const otherSwitch = section('8. Tabs & Navigation').getByRole('switch', { name: 'Enabled', exact: true });
      assert.equal(await microSwitch.getAttribute('aria-checked'), 'true');
      assert.equal(await otherSwitch.getAttribute('aria-checked'), 'true');
      assert.ok(await disabledSwitch.isDisabled(), 'Disabled sample is a native disabled switch');
      const switchGeometry = await microSwitch.evaluate(el => {
        const track = el.querySelector('.public-switch-track,.ui-switch-track'), thumb = track.firstElementChild;
        const a = track.getBoundingClientRect(), b = thumb.getBoundingClientRect();
        return { track: { width: a.width, height: a.height }, thumb: { width: b.width, height: b.height }, thumbInset: b.top - a.top, targetHeight: el.getBoundingClientRect().height };
      });
      assert.deepEqual(switchGeometry.track, { width: 50, height: 28 });
      assert.deepEqual(switchGeometry.thumb, { width: 22, height: 22 });
      assert.equal(switchGeometry.thumbInset, 3);
      assert.ok(switchGeometry.targetHeight >= 44);
      await microSwitch.click();
      assert.equal(await microSwitch.getAttribute('aria-checked'), 'false');
      assert.equal(await otherSwitch.getAttribute('aria-checked'), 'true', 'Micro switch state is independent of section 8');
      await otherSwitch.click();
      await microSwitch.focus(); await microSwitch.press('Space');
      assert.equal(await microSwitch.getAttribute('aria-checked'), 'true');
      assert.equal(await otherSwitch.getAttribute('aria-checked'), 'false', 'Section 8 state is independent of micro switches');
      await disabledSwitch.evaluate(el => el.click());
      assert.equal(await disabledSwitch.getAttribute('aria-checked'), 'false', 'Disabled sample ignores native click');
      await otherSwitch.click();
      entry.checks.microSwitch = { ...switchGeometry, independentState: true, keyboardToggle: true, disabledIgnoresClick: true };
      await screenshot(microCard, 'switches');
      entry.checks.headers = {};
      for (const [name, expected] of [ ['Responsive breakpoints', 'Breakpoint'], ['Motion tokens', 'Token'], ['Foundation files', 'File'],
        ['Design token values', 'Token'], ['PWA and native patterns', 'Pattern'], ['Design rules checklist', '#'] ]) {
        const actual = (await catalog.getByRole('table', { name, exact: true }).getByRole('columnheader').first().textContent()).trim();
        assert.equal(actual, expected, name + ' has a plain first-column heading');
        entry.checks.headers[name] = actual;
      }
      const ruleTable = catalog.getByRole('table', { name: 'Design rules checklist', exact: true });
      const guidance = {};
      for (const name of ['Field treatment', 'Input radius', 'Action feedback', 'Focus rings']) {
        guidance[name] = await ruleTable.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) }).textContent();
      }
      assert.match(guidance['Field treatment'], /2px lime/);
      assert.match(guidance['Input radius'], /outer frames: 13px/);
      assert.match(guidance['Action feedback'], /page or dialog flow/);
      assert.doesNotMatch(guidance['Action feedback'], /Top-right|max 3 visible/);
      assert.match(guidance['Focus rings'], /3px olive outline/);
      entry.checks.guidance = guidance;
      const tabs = page.locator('[data-master-fixture] .tabs[data-wc-tabs]');
      entry.checks.tabs = [];
      for (let index = 0; index < await tabs.count(); index++) {
        const group = tabs.nth(index), selected = group.getByRole('tab', { selected: true });
        const inspect = async () => selected.evaluate(el => { const s = getComputedStyle(el); return {
          text: el.textContent, radii: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius],
          background: s.backgroundColor, height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width,
        }; });
        const initial = await inspect();
        assert.deepEqual(initial.radii, ['8px', '8px', '8px', '8px'], 'Selected shared Tabs retain 8px corners in Workspace');
        if (scenario.forced) assert.ok(await selected.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth) >= 2));
        else assert.equal(initial.background, 'rgb(209, 244, 112)');
        await selected.focus(); await selected.press(scenario.rtl ? 'ArrowLeft' : 'ArrowRight');
        const moved = await inspect();
        assert.notEqual(moved.text, initial.text, 'Shared tab keyboard selection changes');
        assert.deepEqual(moved.radii, initial.radii, 'Newly selected tab retains approved corners');
        await group.getByRole('tab', { selected: true }).press('Home');
        entry.checks.tabs.push({ index, initial, moved, keyboardDirection: scenario.rtl ? 'ArrowLeft' : 'ArrowRight' });
      }
      assert.ok(entry.checks.tabs.length >= 3, 'Reference, main and sub tab examples were checked');
      await screenshot(section('8. Tabs & Navigation').locator('[data-wc-tabs]').first(), 'tabs');
      assert.deepEqual(blocked, [], 'Master gallery attempted a network operation');
      assert.deepEqual(errors, [], 'Master gallery browser errors');
      entry.status = 'passed'; entry.completedAt = new Date().toISOString();
      console.log(scenario.name + ': intact labels, shared switches, headers, guidance and tab geometry passed');
    } catch (error) {
      entry.status = 'failed'; entry.error = String(error); entry.completedAt = new Date().toISOString();
      await page.screenshot({ path: join(output, scenario.name + '-failure.png'), animations: 'disabled' }).catch(() => {});
      await saveReport();
      throw error;
    } finally { await context.close(); }
    await saveReport();
  }
  for (const [file, expected] of sourceHashes) assert.equal(sha256(await readFile(join(root, file))), expected, 'Source changed during master gallery verification: ' + file);
  report.completedAt = new Date().toISOString(); report.status = 'passed';
  await saveReport();
}
