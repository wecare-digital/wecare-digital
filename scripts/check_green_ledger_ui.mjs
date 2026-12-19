// Offline UI checks for the MatterCount energy calculator (no browser needed).
//
// What it covers:
//   1. Privacy and determinism: no network, storage, cookie or clock APIs in src/lib/mattercount,
//      src/components/mattercount and the page (comments are stripped first).
//   2. Wording: no em or en dashes in the feature files, no banned words in rendered text.
//   3. Forms: every control has a visible label and a "Why do we need this?" disclosure,
//      ids are unique, and no numeric control has a default value of 0.
//   4. Keyboard: no positive tabindex, no click handlers on non-interactive elements.
//   5. Colour: WCAG 2.x contrast of every --gl-* colour pair used by the page.
//   6. Reflow, touch target, focus, reduced motion and print rules exist in the page styles.
//   7. The report renders every section, UNKNOWN is text with a symbol, and the fixed limits wording is present.
//
// What it cannot cover (needs a real browser): measured 200 percent zoom, real focus order, screen
// reader output, the print preview. See docs/green-ledger/stage-b/02-security-accessibility.md.
import { build, transform } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const failures = [];
let passed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (e) {
    failures.push(`${name}: ${e.message}`);
  }
};
const ok = (cond, message) => {
  if (!cond) {
    throw new Error(message);
  }
};

// The tests/green-ledger folder was removed with the tests directory (#2714), so a missing folder is empty.
const walk = (dir) =>
  (existsSync(dir) ? readdirSync(dir) : []).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const SOURCE_DIRS = ['src/lib/mattercount', 'src/components/mattercount', 'src/pages/atmos/mattercount'];
const PAGE = 'src/pages/atmos/mattercount.tsx';
const SOURCE_FILES = [...SOURCE_DIRS.flatMap(walk).filter((f) => /\.(ts|tsx)$/.test(f)), PAGE];
const TEXT_FILES = [
  ...SOURCE_FILES,
  ...walk('tests/green-ledger').filter((f) => /\.ts$/.test(f)),
  ...walk('docs/green-ledger/stage-b').filter((f) => /\.md$/.test(f)),
  'scripts/check_green_ledger_ui.mjs',
];

// ------------------------------------------------------------------ 1. privacy and determinism
const FORBIDDEN_API = /\b(fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon|WebSocket|EventSource|importScripts)\b|document\s*\.\s*cookie/;
// Parsing a given date (new Date(text)) is allowed. Reading the current time or random numbers is not.
const FORBIDDEN_CLOCK = /\bDate\s*\.\s*now\b|\bnew\s+Date\s*\(\s*\)|\bMath\s*\.\s*random\b/;
// Customer opt-in cloud panels are the only feature files allowed to call fetch (signed-in, no-store, credentials omitted).
// Every other forbidden API still applies to them, and fetch stays forbidden everywhere else.
const CLOUD_FETCH_FILES = new Set(['src/components/mattercount/CloudCasesPanel.tsx', 'src/components/mattercount/CloudRecordsPanel.tsx']);
const FORBIDDEN_API_NO_FETCH = new RegExp(FORBIDDEN_API.source.replace('fetch|', ''));
const stripped = new Map();
for (const f of SOURCE_FILES) {
  const out = await transform(readFileSync(f, 'utf8'), { loader: f.endsWith('x') ? 'tsx' : 'ts', jsx: 'preserve', legalComments: 'none' });
  stripped.set(f, out.code);
}
check('no network or storage APIs in feature code', () => {
  for (const [f, code] of stripped) {
    const m = (CLOUD_FETCH_FILES.has(f) ? FORBIDDEN_API_NO_FETCH : FORBIDDEN_API).exec(code);
    ok(m === null, `${f} uses ${m && m[0]}`);
  }
});
check('library does not read the clock or random numbers', () => {
  for (const [f, code] of stripped) {
    if (f.startsWith('src/lib/mattercount')) {
      const m = FORBIDDEN_CLOCK.exec(code);
      ok(m === null, `${f} uses ${m && m[0]}`);
    }
  }
});
check('no dangerouslySetInnerHTML, eval or Function constructor', () => {
  for (const [f, code] of stripped) {
    ok(!/dangerouslySetInnerHTML|\beval\s*\(|new\s+Function\b|innerHTML/.test(code), `${f} uses unsafe HTML or code execution`);
  }
});

// ------------------------------------------------------------------ 2. wording
check('no em or en dashes in feature files', () => {
  for (const f of TEXT_FILES) {
    const text = readFileSync(f, 'utf8');
    ok(!/[\u2014\u2013]/.test(text), `${f} has an em or en dash`);
  }
});

// ------------------------------------------------------------------ 3, 4, 6. static source checks
const calc = readFileSync('src/components/mattercount/EnergyCalculator.tsx', 'utf8');
const page = readFileSync(PAGE, 'utf8');
const report = readFileSync('src/components/mattercount/AssessmentReport.tsx', 'utf8');

check('one MatterCount page owns navigation, heading and metadata', () => {
  ok((stripped.get(PAGE).match(/<main\b/g) ?? []).length === 1, 'page must have exactly one <main>');
  ok(/<(Tabs|PublicControlShelf)\b/.test(page) && /role="tabpanel"/.test(page), 'page must use a tablist and accessible panels');
  ok(/<PageMeta\b/.test(page), 'page must use PageMeta');
  for (const [name, src] of [['EnergyCalculator', calc], ['AssessmentReport', report], ['FormFields', readFileSync('src/components/mattercount/FormFields.tsx', 'utf8')]]) {
    ok(!/<h1\b/.test(src), `${name} must not add an h1`);
    ok(!/<main\b/.test(src), `${name} must not add a main`);
  }
});

check('keyboard: no positive tabindex, no click handlers on non-interactive elements', () => {
  for (const f of SOURCE_FILES.filter((x) => x.endsWith('.tsx'))) {
    const src = readFileSync(f, 'utf8');
    ok(!/tabIndex=\{\s*[1-9]/.test(src) && !/tabindex="[1-9]/i.test(src), `${f} has a positive tabindex`);
    ok(!/<(div|span|p|li|td|tr|section)\b[^>]*\bonClick=/.test(src), `${f} has onClick on a non-interactive element`);
    ok(!/accessKey/.test(src), `${f} uses accessKey`);
  }
});

check('error summary and report heading receive focus', () => {
  ok(/role="alert"[^>]*tabIndex=\{ -1 \}[^>]*ref=\{ summaryRef \}|ref=\{ summaryRef \}/.test(calc), 'error summary needs a ref and tabIndex -1');
  ok(/summaryRef\.current\?\.focus\(\)/.test(calc), 'summaryRef must be focused after a failed run');
  ok(/reportHeadingRef\.current\?\.focus\(\)/.test(calc), 'report heading must be focused after a run');
  ok(/aria-live="polite"/.test(calc), 'a polite live region is needed for status messages');
  ok(/aria-describedby/.test(readFileSync('src/components/mattercount/FormFields.tsx', 'utf8')), 'errors must be linked with aria-describedby');
});

const sharedStyleSource = readFileSync('src/components/mattercount/MatterCountStyles.tsx', 'utf8');
// Wide tables scroll inside their own region: GlTable renders ui/Table, whose region sets overflowX:auto inline.
const tableScrollOwned = /regionClassName="gl-table-wrap"/.test(readFileSync('src/components/mattercount/GlTable.tsx', 'utf8')) && /role="region"[^>]*overflowX: 'auto'/.test(readFileSync('src/components/ui/Table.tsx', 'utf8'));
const css = (sharedStyleSource.match(/<style jsx global>\{`([\s\S]*?)`\}<\/style>/) ?? [])[1] ?? '';
check('all four tools mount the shared screen and print styles', () => {
  for (const name of ['EnergyCalculator', 'CbamPack', 'PermitTracker', 'Scope12Inventory']) {
    const source = readFileSync('src/components/mattercount/' + name + '.tsx', 'utf8');
    ok(source.includes('<MatterCountStyles />') && !source.includes('<style jsx global>'), name + ' must use the shared stylesheet');
  }
});
check('page styles are gl- scoped', () => {
  ok(css.length > 500, 'style block not found');
  const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(media|keyframes)[^{]*\{/g, ' ').match(/[^{}@]+(?=\{)/g) ?? [];
  const printAllowed = /^(header|footer|nav|body \*|\.rh-shell|\.rh-hero)/;
  for (const raw of selectors) {
    for (const sel of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
      if (/^(to|from|\d+%)$/.test(sel)) continue;
      ok(sel.includes('.gl-') || printAllowed.test(sel) || /^\.gl-page/.test(sel), `unscoped selector: ${sel}`);
    }
  }
});

check('reflow, touch target, focus, reduced motion, forced colours and print rules exist', () => {
  ok(/min-height:44px/.test(css), 'controls need min-height:44px');
  ok(/:focus-visible(?::not\([^)]*\))?\{outline:3px/.test(css), 'a visible focus outline of 3px is needed');
  ok(/prefers-reduced-motion:reduce/.test(css), 'reduced motion rule missing');
  ok(/forced-colors:active/.test(css), 'forced colours rule missing');
  ok(/@media print/.test(css), 'print rules missing');
  ok(/overflow-wrap:anywhere/.test(css), 'long words must wrap');
  ok(/max-width:480px/.test(css), 'a narrow-screen rule is needed');
  ok(/minmax\(0,1fr\)/.test(css), 'grid columns must be allowed to shrink');
  const declarations = css.replace(/@(media|keyframes)[^{]*\{/g, ' ');
  const fixedWidths = [...declarations.matchAll(/(?<![-a-z])(?:min-)?width:(\d+)px/g)].filter((m) => Number(m[1]) > 44 && !/max-width/.test(m[0]));
  ok(fixedWidths.length === 0, `fixed pixel widths above 44px: ${fixedWidths.map((m) => m[0]).join(', ')}`);
  ok(/overflow-x:auto/.test(css) || tableScrollOwned, 'wide tables must scroll inside their own region, not the page');
});

check('RotatingHero and RotatingPill respect prefers-reduced-motion', () => {
  // RotatingHero has had no animation of its own since #3146 (the eyebrow entrance was removed);
  // its only motion is RotatingPill. It passes if it animates nothing, or gates what it animates.
  const hero = readFileSync('src/components/RotatingHero.tsx', 'utf8');
  ok(!/@keyframes|animation\s*:/.test(hero) || /prefers-reduced-motion/.test(hero), 'RotatingHero animates without a reduced-motion rule');
  ok(/prefers-reduced-motion/.test(readFileSync('src/components/RotatingPill.tsx', 'utf8')), 'RotatingPill');
});

// ------------------------------------------------------------------ 5. contrast
const luminance = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// --gl-* colours point at the shared public tokens; resolve var() chains through tokens.css to a hex value.
const tokenSource = readFileSync('src/styles/tokens.css', 'utf8');
const tokens = {};
// The first declaration is the light :root value; later ones are scoped overrides.
for (const m of tokenSource.matchAll(/^\s*--([a-z0-9-]+):\s*([^;]+);/gm)) if (!(m[1] in tokens)) tokens[m[1]] = m[2].trim();
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
const resolveColour = (value, depth = 0) => {
  const v = value.trim();
  const ref = /^var\(--([a-z0-9-]+)(?:,[^)]*)?\)$/.exec(v);
  if (ref && depth < 10 && tokens[ref[1]]) return resolveColour(tokens[ref[1]], depth + 1);
  // Translucent tints are composited over the white page surface.
  const rgba = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(v);
  if (rgba) {
    const a = Number(rgba[4]);
    return '#' + [rgba[1], rgba[2], rgba[3]].map((c) => hex2(Number(c) * a + 255 * (1 - a))).join('');
  }
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
};
const vars = Object.fromEntries([...css.matchAll(/--gl-([a-z]+):([^;]+);/g)].map((m) => [m[1], resolveColour(m[2])]).filter(([, v]) => v));
// [foreground, background, minimum ratio, where it is used]
const PAIRS = [
  ['ink', 'surface', 4.5, 'body text'],
  ['ink', 'tint', 4.5, 'help text, notices'],
  ['muted', 'surface', 4.5, 'hints, units, disabled buttons'],
  ['forest', 'surface', 4.5, 'headings, links, secondary buttons'],
  ['forest', 'tint', 4.5, 'bannered text'],
  ['forest', 'lime', 4.5, 'headline band'],
  ['lime', 'forest', 4.5, 'primary button, table header'],
  ['border', 'surface', 3, 'input borders (non-text)'],
  ['forest', 'surface', 3, 'focus outline (non-text)'],
  ['lime', 'surface', 1, 'focus halo, supplementary only (the 3px forest outline carries the contrast)'],
];
check('colour tokens match the brand and every pair meets WCAG', () => {
  ok(vars.forest === '#1a3a2a' && vars.lime === '#d1f470', 'forest and lime must match the design tokens');
  const used = new Set();
  const lines = [];
  for (const [fg, bg, min, where] of PAIRS) {
    ok(vars[fg] && vars[bg], `missing variable for ${fg} or ${bg}`);
    used.add(fg);
    used.add(bg);
    const r = ratio(vars[fg], vars[bg]);
    lines.push(`  ${fg} ${vars[fg]} on ${bg} ${vars[bg]}: ${r.toFixed(2)}:1 (needs ${min}) ${where}`);
    ok(r >= min, `${fg} on ${bg} is ${r.toFixed(2)}:1, needs ${min}`);
  }
  for (const name of Object.keys(vars)) {
    if (name !== 'hairline') {
      ok(used.has(name), `colour --gl-${name} is not covered by a contrast pair`);
    }
  }
  if (process.env.GL_UI_VERBOSE) {
    console.log(lines.join('\n'));
  }
});

// ------------------------------------------------------------------ 3, 7. rendered markup
const dir = mkdtempSync(join(ROOT, '.gl-ui-qa-'));
try {
  const entry = join(dir, 'entry.tsx');
  const rel = (p) => relative(dir, join(ROOT, p)).split('\\').join('/');
  writeFileSync(
    entry,
    [
      `export { default as EnergyCalculator } from '${rel('src/components/mattercount/EnergyCalculator.tsx')}';`,
      `export { default as AssessmentReport } from '${rel('src/components/mattercount/AssessmentReport.tsx')}';`,
      `export { buildReport, findBannedWords, reportStrings, LIMITS_TEXT } from '${rel('src/lib/mattercount/report.ts')}';`,
      `export { exportCsv, exportJson } from '${rel('src/lib/mattercount/exports.ts')}';`,
      `export { default as CbamPack } from '${rel('src/components/mattercount/CbamPack.tsx')}';`,
      `export { default as CbamReport } from '${rel('src/components/mattercount/CbamReport.tsx')}';`,
      `export * as cbam from '${rel('src/lib/mattercount/cbam.ts')}';`,
      `export * as cbamFields from '${rel('src/lib/mattercount/cbamFields.ts')}';`,
      `export { default as PermitTracker } from '${rel('src/components/mattercount/PermitTracker.tsx')}';`,
      `export { default as PermitReport } from '${rel('src/components/mattercount/PermitReport.tsx')}';`,
      `export * as permits from '${rel('src/lib/mattercount/permits.ts')}';`,
      `export * as permitFields from '${rel('src/lib/mattercount/permitFields.ts')}';`,
      `export { default as Scope12Inventory } from '${rel('src/components/mattercount/Scope12Inventory.tsx')}';`,
      `export { default as Scope12Report } from '${rel('src/components/mattercount/Scope12Report.tsx')}';`,
      `export * as scope12 from '${rel('src/lib/mattercount/scope12.ts')}';`,
      `export * as scope12Fields from '${rel('src/lib/mattercount/scope12Fields.ts')}';`,
      `export * as fields from '${rel('src/lib/mattercount/fields.ts')}';`,
      '',
    ].join('\n'),
  );
  const outfile = join(dir, 'bundle.mjs');
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    // CommonJS dependencies such as next/router call require('react'), which ESM output needs a require for.
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: 'silent',
  });
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const m = await import(pathToFileURL(outfile).href);

  const realError = console.error;
  console.error = (...args) => {
    // styled-jsx attributes (jsx, global) are only compiled away by the Next build.
    if (!/non-boolean attribute/.test(String(args[0]))) {
      realError(...args);
    }
  };
  const form = renderToStaticMarkup(React.createElement(m.EnergyCalculator));
  console.error = realError;

  const attr = (tag, name) => (new RegExp(`\\b${name}="([^"]*)"`).exec(tag) ?? [])[1];
  const controls = [...form.matchAll(/<(input|select|textarea)\b[^>]*>|<button\b[^>]*role="combobox"[^>]*>/g)].map((x) => x[0]);
  const labelFors = new Set([...form.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map((x) => x[1]));
  const ids = [...form.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);

  check('rendered form: ids are unique', () => {
    ok(new Set(ids).size === ids.length, `duplicate ids: ${ids.filter((x, i) => ids.indexOf(x) !== i).join(', ')}`);
  });
  check('rendered form: every control has a visible label', () => {
    ok(controls.length >= 20, `expected at least 20 controls, found ${controls.length}`);
    for (const c of controls) {
      const id = attr(c, 'id');
      ok(id, `control without id: ${c.slice(0, 80)}`);
      ok(labelFors.has(id), `control ${id} has no <label for>`);
    }
  });
  check('rendered form: every field has a "Why do we need this?" disclosure', () => {
    const fieldControls = controls.filter((c) => attr(c, 'id') !== 'gl-import-file');
    const helps = (form.match(/<details class="gl-help"><summary data-public-disclosure="action" data-public-disclosure-chevron="" data-wc-action="[a-z]+" data-wc-action-size="sm">Why do we need this\?<\/summary><p>[^<]{20,}<\/p><\/details>/g) ?? []).length;
    ok(helps === fieldControls.length, `${helps} help blocks for ${fieldControls.length} fields`);
  });
  check('rendered form: no numeric control has a default value', () => {
    for (const c of controls) {
      if (/type="text"/.test(c)) {
        ok(/value=""/.test(c), `text control starts non-empty: ${c.slice(0, 100)}`);
      }
      ok(!/value="0"/.test(c), `control defaults to 0: ${c.slice(0, 100)}`);
    }
  });
  check('rendered form: missing inputs are UNKNOWN', () => {
    ok(/A blank field makes only the results that need it UNKNOWN/.test(form), 'blank rule text missing');
  });

  const fields = m.fields;
  check('field definitions: labels, help and collect text on every field', () => {
    const all = [...fields.PROJECT_FIELDS, ...fields.LINE_FIELDS, ...fields.SENSITIVITY_FIELDS];
    const seen = new Set();
    for (const f of all) {
      ok(f.label.length > 2 && f.help.length >= 40 && f.collect.length > 5, `field ${f.id} lacks label, help or collect text`);
      ok(!seen.has(f.id), `duplicate field id ${f.id}`);
      seen.add(f.id);
      ok(f.kind !== 'select' || f.options !== undefined || f.id.endsWith('_unit'), `select ${f.id} has no options`);
    }
  });

  // Report render for a complete case and an incomplete case.
  // The synthetic fixture was deleted with the tests directory (#2714); read it from the commit before the deletion.
  const FIXTURE = 'tests/fixtures/green-ledger/synthetic/energy-cases.json';
  const fixtureText = existsSync(FIXTURE)
    ? readFileSync(FIXTURE, 'utf8')
    : execFileSync('git', ['show', `5c27faa46^:${FIXTURE}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const fixtures = JSON.parse(fixtureText).cases;
  const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  const render = (id) => {
    const input = structuredClone(fixtures.find((c) => c.id === id).input);
    const model = m.buildReport(input, { generatedAt: '2026-01-01T00:00:00.000Z', tariffSteps: ['-10', '0', '10'], hoursSteps: ['0', '10'] });
    const html = renderToStaticMarkup(
      React.createElement(m.AssessmentReport, { model, headingRef: { current: null }, onDownloadJson() {}, onDownloadCsv() {}, onPrint() {}, onEdit() {} }),
    );
    return { model, html, text: textOf(html) };
  };
  for (const id of ['SYN-E01', 'SYN-E03', 'SYN-E09']) {
    const { model, html, text } = render(id);
    check(`report ${id}: all sections present in order`, () => {
      const headings = [...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((x) => x[1]);
      const expected = ['Status', 'Result summary', 'Inputs as entered', 'Line detail', 'Calculation steps', 'Emissions', 'What-if table', 'Assumptions', 'Missing data', 'Next actions', 'Limits of this report', 'Reproduction block'];
      ok(JSON.stringify(headings) === JSON.stringify(expected), `headings were ${headings.join(' | ')}`);
      ok(/<h2[^>]*>MatterCount: Energy saving estimate<\/h2>/.test(html), 'report h2 missing');
      for (const l of m.LIMITS_TEXT) {
        ok(text.includes(l), 'fixed limits wording missing');
      }
      ok(text.includes(model.header.inputsHash) && text.includes(model.header.engineVersion), 'hash or engine version missing');
      ok(text.includes('Estimate from the figures you entered. Not a guarantee.'), 'status sentence missing');
    });
    check(`report ${id}: no banned words, no dashes, emissions UNKNOWN`, () => {
      ok(m.findBannedWords(text).length === 0, `banned words: ${m.findBannedWords(text).join(', ')}`);
      ok(!/[\u2014\u2013]/.test(text), 'dash in report text');
      ok(text.includes('Emissions: UNKNOWN (NO_AUTHORISED_FACTOR)'), 'emissions heading missing');
      ok(!/CO2|tCO2e|kgCO2e/i.test(text), 'emission unit text in report');
      ok(html.includes('class="gl-watermark"'), 'synthetic watermark missing');
    });
    check(`report ${id}: UNKNOWN is text with a symbol, not colour only`, () => {
      const total = (html.match(/<span class="gl-unknown">/g) ?? []).length;
      const good = (html.match(/<span class="gl-unknown"><span aria-hidden="true">\u26a0 <\/span>UNKNOWN/g) ?? []).length;
      if (model.raw.result.net_annual_saving_inr.kind === 'UNKNOWN') {
        ok(total > 0, 'no UNKNOWN cells rendered');
      }
      ok(total === good, `${total - good} UNKNOWN cells lack the symbol or the word`);
    });
  }
  check('energy and case reports use different heading IDs when both are mounted', () => {
    const { model } = render('SYN-E03');
    const reportProps = { model, headingRef: { current: null }, onDownloadJson() {}, onDownloadCsv() {}, onPrint() {}, onEdit() {} };
    const html = renderToStaticMarkup(React.createElement(React.Fragment, null,
      React.createElement(m.AssessmentReport, reportProps),
      React.createElement(m.AssessmentReport, reportProps),
    ));
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    const labelledBy = [...html.matchAll(/\baria-labelledby="([^"]+)"/g)].map(match => match[1]);
    ok(ids.length > 10 && new Set(ids).size === ids.length, 'report IDs collide');
    ok(labelledBy.every(id => ids.includes(id)), 'a report section has no matching heading');
  });
  check('report: CSV and JSON exports contain UNKNOWN as text', () => {
    const { model } = render('SYN-E03');
    ok(/,UNKNOWN,UNKNOWN,/.test(m.exportCsv(model)), 'CSV must write UNKNOWN');
    ok(JSON.parse(m.exportJson(model)).results.net_annual_saving_inr.kind === 'UNKNOWN', 'JSON must record UNKNOWN');
  });

  // ---------------------------------------------------------------- CBAM supplier pack
  const cbamForm = renderToStaticMarkup(React.createElement(m.CbamPack));
  const cbamSrc = readFileSync('src/components/mattercount/CbamPack.tsx', 'utf8');
  const cbamCtl = [...cbamForm.matchAll(/<(input|select|textarea)\b[^>]*>|<button\b[^>]*role="combobox"[^>]*>/g)].map((x) => x[0]);
  const cbamLabelFors = new Set([...cbamForm.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map((x) => x[1]));
  const cbamIds = [...cbamForm.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);

  check('cbam tab components do not add another h1 or main', () => {
    for (const f of ['CbamPack', 'CbamReport']) {
      const src = readFileSync(`src/components/mattercount/${f}.tsx`, 'utf8');
      ok(!/<h1\b/.test(src) && !/<main\b/.test(src), `${f} must not add an h1 or main`);
    }
  });
  check('cbam form: unique ids, every control labelled, every field has a "Why do we need this?" disclosure', () => {
    ok(new Set(cbamIds).size === cbamIds.length, 'duplicate ids');
    ok(cbamCtl.length >= 20, `expected at least 20 controls, found ${cbamCtl.length}`);
    for (const c of cbamCtl) {
      const id = attr(c, 'id');
      ok(id && cbamLabelFors.has(id), `control ${id} has no <label for>`);
    }
    const fieldControls = cbamCtl.filter((c) => !/^gl-import-/.test(attr(c, 'id')));
    const helps = (cbamForm.match(/<details class="gl-help"><summary data-public-disclosure="action" data-public-disclosure-chevron="" data-wc-action="[a-z]+" data-wc-action-size="sm">Why do we need this\?<\/summary><p>[^<]{20,}<\/p><\/details>/g) ?? []).length;
    ok(helps === fieldControls.length, `${helps} help blocks for ${fieldControls.length} fields`);
  });
  check('cbam form: no control starts with a value, so nothing defaults to 0', () => {
    for (const c of cbamCtl) {
      if (/type="text"/.test(c)) {
        ok(/value=""/.test(c), `text control starts non-empty: ${c.slice(0, 100)}`);
      }
      ok(!/value="0"/.test(c), `control defaults to 0: ${c.slice(0, 100)}`);
    }
  });
  check('cbam form: states blank is UNKNOWN, no login, no emission figures, not accepted by anyone', () => {
    const t = textOf(cbamForm);
    ok(/A blank field is listed as UNKNOWN/.test(t), 'blank input guidance missing');
    ok(m.cbam.CBAM_LIMITS_TEXT.some(line => /No default values or emission factors/.test(line)), 'report no-factor text missing');
    ok(m.cbam.CBAM_LIMITS_TEXT.some(line => /not checked, accepted or endorsed by the European Commission/.test(line)), 'report acceptance disclaimer missing');
    ok(m.cbam.findCbamBannedWords(t).length === 0, `banned words: ${m.cbam.findCbamBannedWords(t).join(', ')}`);
    ok(!/[\u2014\u2013]/.test(t), 'dash in form text');
  });
  check('cbam field definitions: label, help and collect text; unique ids per group', () => {
    for (const [group, list] of Object.entries({
      installation: m.cbamFields.INSTALLATION_FIELDS,
      product: m.cbamFields.PRODUCT_FIELDS,
      energy: m.cbamFields.ENERGY_FIELDS,
      heat: m.cbamFields.HEAT_FIELDS,
      precursor: m.cbamFields.PRECURSOR_FIELDS,
      other: m.cbamFields.OTHER_FIELDS,
    })) {
      const seen = new Set();
      for (const f of list) {
        ok(f.label.length > 2 && f.help.length >= 40 && f.collect.length > 5, `${group} field ${f.id} lacks label, help or collect text`);
        ok(!seen.has(f.id), `duplicate ${group} field id ${f.id}`);
        seen.add(f.id);
        ok(f.kind !== 'select' || f.options !== undefined, `select ${f.id} has no options`);
        ok(m.cbam.findCbamBannedWords(`${f.label} ${f.help} ${f.collect}`).length === 0, `banned word in ${group} field ${f.id}`);
      }
    }
  });
  check('cbam styles: gl- scoped, 44px targets, focus, reduced motion, forced colours, print, reflow', () => {
    const cbamCss = (sharedStyleSource.match(/<style jsx global>\{`([\s\S]*?)`\}<\/style>/) ?? [])[1] ?? '';
    ok(cbamCss.length > 500, 'style block not found');
    const selectors = cbamCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(media|keyframes)[^{]*\{/g, ' ').match(/[^{}@]+(?=\{)/g) ?? [];
    for (const raw of selectors) {
      for (const sel of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
        ok(sel.includes('.gl-') || /^(header|footer|nav|body \*|\.rh-shell|\.rh-hero)/.test(sel), `unscoped selector: ${sel}`);
      }
    }
    for (const [re, what] of [[/min-height:44px/, '44px'], [/:focus-visible(?::not\([^)]*\))?\{outline:3px/, 'focus outline'], [/prefers-reduced-motion:reduce/, 'reduced motion'], [/forced-colors:active/, 'forced colours'], [/@media print/, 'print'], [/overflow-wrap:anywhere/, 'wrapping'], [/max-width:480px/, 'narrow screens'], [/minmax\(0,1fr\)/, 'shrinking grid'], [tableScrollOwned ? /[\s\S]*/ : /overflow-x:auto/, 'table scroll']]) {
      ok(re.test(cbamCss), `${what} rule missing`);
    }
    const cbamVars = Object.fromEntries([...cbamCss.matchAll(/--gl-([a-z]+):([^;]+);/g)].map((x) => [x[1], resolveColour(x[2])]).filter(([, v]) => v));
    ok(JSON.stringify(cbamVars) === JSON.stringify(vars), 'colour variables differ from the energy calculator');
  });

  const cbamHtml = (form) => {
    const pack = m.cbam.buildCbamPack(form, '2026-01-01T00:00:00.000Z');
    const html = renderToStaticMarkup(
      React.createElement(m.CbamReport, { pack, headingRef: { current: null }, onDownloadJson() {}, onDownloadCsv() {}, onPrint() {}, onEdit() {} }),
    );
    return { pack, html, text: textOf(html) };
  };
  const filled = m.cbam.emptyCbamForm();
  filled.installation = { operator_name: 'Synthetic Works', installation_name: 'Plant 1', country: 'India', address: '1 Test Road', reporting_start: '2025-01-01', reporting_end: '2025-12-31' };
  filled.products = [{ id: 'P1', name: 'Test bolts', cn_code: '7318', production_route: 'Cold forming', quantity_produced: '10', quantity_unit: 'tonne', quantity_to_eu: '4' }];
  filled.energy = [{ id: 'E1', carrier: 'electricity', carrier_label: '', quantity: '1000', unit: 'kWh', source_note: '' }];
  for (const [name, f] of [['empty', m.cbam.emptyCbamForm()], ['partly filled', filled]]) {
    const { pack, html, text } = cbamHtml(f);
    check(`cbam report (${name}): sections, UNKNOWN as text with a symbol, limits wording, no banned words`, () => {
      const headings = [...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((x) => x[1]);
      ok(JSON.stringify(headings) === JSON.stringify(['Status', 'Completeness checklist', 'Missing data', 'Free official registration path', 'Limits of this data list']), `headings were ${headings.join(' | ')}`);
      for (const l of m.cbam.CBAM_LIMITS_TEXT) ok(text.includes(l), 'limits wording missing');
      ok(text.includes(pack.inputsHash) && text.includes(pack.reportId), 'hash or id missing');
      ok(/two-factor authentication/.test(text), 'EU Login two-factor note missing');
      ok(m.cbam.findCbamBannedWords(text).length === 0, `banned words: ${m.cbam.findCbamBannedWords(text).join(', ')}`);
      ok(!/[\u2014\u2013]/.test(text), 'dash in report text');
      ok(!/CO2|tCO2e|kgCO2e/i.test(text), 'emission unit text in report');
      const total = (html.match(/<span class="gl-unknown">/g) ?? []).length;
      const good = (html.match(/<span class="gl-unknown"><span aria-hidden="true">\u26a0 <\/span>UNKNOWN/g) ?? []).length;
      ok(total > 0 && total === good, `${total - good} UNKNOWN cells lack the symbol or the word`);
    });
  }
  check('cbam exports: CSV and JSON write UNKNOWN as text', () => {
    const { pack } = cbamHtml(m.cbam.emptyCbamForm());
    ok(/,UNKNOWN,UNKNOWN,/.test(m.cbam.exportCbamCsv(pack)), 'CSV must write UNKNOWN');
    ok(JSON.parse(m.cbam.exportCbamJson(pack)).checklist.every((c) => c.value === 'UNKNOWN'), 'JSON must record UNKNOWN');
  });

  // ---------------------------------------------------------------- permit and renewal tracker
  const permitSrc = readFileSync('src/components/mattercount/PermitTracker.tsx', 'utf8');
  const blankRows = m.permits.emptyPermitForm();
  blankRows.permits = [m.permits.emptyPermit('P1')];
  blankRows.conditions = [m.permits.emptyCondition('C1')];
  blankRows.parameters = [m.permits.emptyParameter('R1')];
  blankRows.measurements = [m.permits.emptyMeasurement('M1')];
  blankRows.actions = [m.permits.emptyAction('A1')];
  blankRows.checklist = [m.permits.emptyChecklistRow('K1')];
  const permitForm = renderToStaticMarkup(React.createElement(m.PermitTracker, { initialForm: blankRows }));
  const permitFormEmpty = renderToStaticMarkup(React.createElement(m.PermitTracker));
  const permitCtl = [...permitForm.matchAll(/<(input|select|textarea)\b[^>]*>|<button\b[^>]*role="combobox"[^>]*>/g)].map((x) => x[0]);
  const permitLabelFors = new Set([...permitForm.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map((x) => x[1]));
  const permitIds = [...permitForm.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);

  check('permit tab components do not add another h1 or main', () => {
    for (const f of ['PermitTracker', 'PermitReport']) {
      const src = readFileSync(`src/components/mattercount/${f}.tsx`, 'utf8');
      ok(!/<h1\b/.test(src) && !/<main\b/.test(src), `${f} must not add an h1 or main`);
    }
  });
  check('permit form: unique ids, every control labelled, every field has a "Why do we need this?" disclosure', () => {
    ok(new Set(permitIds).size === permitIds.length, `duplicate ids: ${permitIds.filter((x, i) => permitIds.indexOf(x) !== i).join(', ')}`);
    ok(permitCtl.length >= 33, `expected at least 35 controls, found ${permitCtl.length}`);
    for (const c of permitCtl) {
      const id = attr(c, 'id');
      ok(id && permitLabelFors.has(id), `control ${id} has no <label for>`);
    }
    const fieldControls = permitCtl.filter((c) => !/^gl-import-/.test(attr(c, 'id')));
    const helps = (permitForm.match(/<details class="gl-help"><summary data-public-disclosure="action" data-public-disclosure-chevron="" data-wc-action="[a-z]+" data-wc-action-size="sm">Why do we need this\?<\/summary><p>[^<]{20,}<\/p><\/details>/g) ?? []).length;
    ok(helps === fieldControls.length, `${helps} help blocks for ${fieldControls.length} fields`);
  });
  check('permit form: no control starts with a value, nothing is selected and nothing defaults to 0', () => {
    for (const c of permitCtl) {
      if (/type="text"/.test(c)) {
        ok(/value=""/.test(c), `text control starts non-empty: ${c.slice(0, 100)}`);
      }
      ok(!/value="0"/.test(c), `control defaults to 0: ${c.slice(0, 100)}`);
      ok(!/\bchecked\b/.test(c), `checkbox starts ticked: ${c.slice(0, 100)}`);
    }
    ok(!/<(input|select)\b/.test(permitFormEmpty.replace(/<input id="gl-import-file-permit"[^>]*>/, '').replace(/<select id="gl-permit-starter_permit"[\s\S]*?<\/select>/, '').replace(/<input id="gl-permit-as_of"[^>]*>/, '')), 'the empty page has controls other than import, date and starter select');
  });
  check('permit form: states blank is UNKNOWN, no login, no limits supplied, personal record, no banned words', () => {
    for (const t of [textOf(permitForm), textOf(permitFormEmpty)]) {
      ok(/A blank field is listed as UNKNOWN/.test(t), 'blank input guidance missing');
      ok(m.permits.PERMIT_LIMITS_TEXT.some(line => /not say that a permit is valid, renewed or needed/.test(line)), 'report no-limits text missing');
      ok(/not legal advice/.test(m.permits.PERMIT_LIMITS_TEXT.join(' ')) && /acceptance from, any authority/.test(m.permits.PERMIT_LIMITS_TEXT.join(' ')), 'report legal or acceptance disclaimer missing');
      ok(m.permits.findPermitBannedWords(t).length === 0, `banned words: ${m.permits.findPermitBannedWords(t).join(', ')}`);
      ok(!/[\u2014\u2013]/.test(t), 'dash in form text');
    }
  });
  check('permit field definitions: label, help and collect text; unique ids per group; no banned words', () => {
    const groups = {
      permit: m.permitFields.PERMIT_FIELDS,
      condition: m.permitFields.CONDITION_FIELDS,
      parameter: m.permitFields.PARAMETER_FIELDS,
      measurement: m.permitFields.MEASUREMENT_FIELDS,
      action: m.permitFields.ACTION_FIELDS,
      checklist: m.permitFields.CHECKLIST_FIELDS,
    };
    for (const [group, list] of Object.entries(groups)) {
      ok(new Set(list.map((f) => f.id)).size === list.length, `duplicate field id in ${group}`);
      for (const f of list) {
        ok(f.label && f.help.length >= 20 && f.collect, `${group} field ${f.id} lacks label, help or collect text`);
        ok(m.permits.findPermitBannedWords(`${f.label} ${f.help} ${f.collect}`).length === 0, `banned word in ${group} field ${f.id}`);
        ok(!f.options || f.options.every((o) => o.value === '' || !/^0$/.test(o.value)), `${group} field ${f.id} has an option valued 0`);
      }
    }
    for (const list of [m.permitFields.EVIDENCE_OPTIONS, m.permitFields.LIMIT_TYPE_OPTIONS, m.permitFields.ACTION_STATUS_OPTIONS]) {
      ok(list[0].value === '', 'first option of a choice must be the blank (UNKNOWN) choice');
    }
  });
  check('permit styles: gl- scoped, 44px targets, focus, reduced motion, forced colours, print, reflow', () => {
    const css = (sharedStyleSource.match(/<style jsx global>\{`([\s\S]*?)`\}<\/style>/) ?? [])[1] ?? '';
    ok(css.length > 500, 'style block not found');
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(media|keyframes)[^{]*\{/g, ' ').match(/[^{}@]+(?=\{)/g) ?? [];
    for (const raw of selectors) {
      for (const sel of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
        ok(sel.includes('.gl-') || /^(header|footer|nav|body \*|\.rh-shell|\.rh-hero)/.test(sel), `unscoped selector: ${sel}`);
      }
    }
    for (const [re, what] of [[/min-height:44px/, '44px'], [/:focus-visible(?::not\([^)]*\))?\{outline:3px/, 'focus outline'], [/prefers-reduced-motion:reduce/, 'reduced motion'], [/forced-colors:active/, 'forced colours'], [/@media print/, 'print'], [/overflow-wrap:anywhere/, 'wrapping'], [/max-width:480px/, 'narrow screens'], [/minmax\(0,1fr\)/, 'shrinking grid'], [tableScrollOwned ? /[\s\S]*/ : /overflow-x:auto/, 'table scroll'], [/\.gl-no-print[^{]*\{display:none!important/, 'print hides the form']]) {
      ok(re.test(css), `${what} rule missing`);
    }
    const permitVars = Object.fromEntries([...css.matchAll(/--gl-([a-z]+):([^;]+);/g)].map((x) => [x[1], resolveColour(x[2])]).filter(([, v]) => v));
    ok(JSON.stringify(permitVars) === JSON.stringify(vars), 'colour variables differ from the energy calculator');
  });

  const permitHtml = (form, today) => {
    const reg = m.permits.buildPermitRegister(form, today, '2026-03-01T00:00:00.000Z');
    const html = renderToStaticMarkup(
      React.createElement(m.PermitReport, { reg, headingRef: { current: null }, onDownloadJson() {}, onDownloadCsv() {}, onDownloadIcs() {}, onPrint() {}, onEdit() {}, onNotify() {} }),
    );
    return { reg, html, text: textOf(html) };
  };
  const permitFilled = m.permits.emptyPermitForm();
  permitFilled.permits = [{ ...m.permits.emptyPermit('P1'), reference: 'SYN-1', renewal_target_date: '2026-03-31' }, m.permits.emptyPermit('P2')];
  permitFilled.parameters = [{ ...m.permits.emptyParameter('R1'), permit_id: 'P1', name: 'Param A', unit: 'mg/L', limit_type: 'maximum', limit: '100', monitoring_days: '30' }];
  permitFilled.measurements = [
    { ...m.permits.emptyMeasurement('M1'), parameter_id: 'R1', date: '2026-02-10', value: '120', unit: 'mg/L' },
    { ...m.permits.emptyMeasurement('M2'), parameter_id: 'R1', date: '2026-02-11', value: '', unit: 'mg/L' },
  ];
  for (const [name, f] of [['empty', m.permits.emptyPermitForm()], ['partly filled', permitFilled]]) {
    const { reg, html, text } = permitHtml(f, '2026-03-01');
    check(`permit report (${name}): sections, UNKNOWN as text with a symbol, limits wording, no banned words`, () => {
      const headings = [...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((x) => x[1]);
      const expected = ['Status', 'Permits and renewal dates', 'Measurements against your limits', 'Monitoring dates', 'Corrective actions', 'Conditions and renewal steps', 'Reminders from today', 'Limits of this register'];
      ok(JSON.stringify(headings) === JSON.stringify(expected), `headings were ${headings.join(' | ')}`);
      for (const l of m.permits.PERMIT_LIMITS_TEXT) ok(text.includes(l), 'limits wording missing');
      ok(text.includes(reg.inputsHash) && text.includes(reg.registerId), 'hash or id missing');
      ok(m.permits.findPermitBannedWords(text).length === 0, `banned words: ${m.permits.findPermitBannedWords(text).join(', ')}`);
      ok(!/[\u2014\u2013]/.test(text), 'dash in report text');
      const total = (html.match(/<span class="gl-unknown">/g) ?? []).length;
      const good = (html.match(/<span class="gl-unknown"><span aria-hidden="true">\u26a0 <\/span>UNKNOWN/g) ?? []).length;
      ok(total === good, `${total - good} UNKNOWN cells lack the symbol or the word`);
      if (name === 'partly filled') {
        ok(total > 0, 'no UNKNOWN cells rendered');
        ok(text.includes('Over your entered limit') && text.includes('Planned renewal date ahead'), 'derived states missing');
        ok(!/compliant|within permit|in compliance/i.test(text), 'compliance wording');
      }
    });
  }
  check('permit exports: CSV and JSON write UNKNOWN as text; calendar file has no network content', () => {
    const { reg } = permitHtml(permitFilled, '2026-01-01');
    ok(/UNKNOWN/.test(m.permits.exportPermitCsv(reg, 'permits')), 'CSV must write UNKNOWN');
    ok(/,UNKNOWN,/.test(m.permits.exportPermitCsv(reg, 'measurements')), 'measurement CSV must write UNKNOWN');
    const permits = JSON.parse(m.permits.exportPermitJson(reg)).inputs.permits;
    ok(permits[1].renewal_target_date === '', 'JSON keeps blank entries blank');
    ok(!('valid_to' in permits[0]) && !('renewal_lead_days' in permits[0]), 'JSON must omit retired fields');
    const ics = m.permits.exportPermitIcs(reg);
    ok(/BEGIN:VEVENT/.test(ics) && !/https?:|ATTACH|URL[:;]|EXPIRY|End date of permit/i.test(ics), 'calendar file must hold planned events without expiry or links');
  });
  // ---------------------------------------------------------------- Scope 1 and 2 inventory
  const s12Src = readFileSync('src/components/mattercount/Scope12Inventory.tsx', 'utf8');
  const s12Blank = m.scope12.emptyScope12Form();
  s12Blank.lines = [m.scope12.emptyActivity('L1')];
  const s12Form = renderToStaticMarkup(React.createElement(m.Scope12Inventory, { initialForm: s12Blank }));
  const s12FormEmpty = renderToStaticMarkup(React.createElement(m.Scope12Inventory));
  const s12Ctl = [...s12Form.matchAll(/<(input|select|textarea)\b[^>]*>|<button\b[^>]*role="combobox"[^>]*>/g)].map((x) => x[0]);
  const s12LabelFors = new Set([...s12Form.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map((x) => x[1]));
  const s12Ids = [...s12Form.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);

  check('scope 1 and 2 tab components do not add another h1 or main', () => {
    for (const f of ['Scope12Inventory', 'Scope12Report']) {
      const src = readFileSync(`src/components/mattercount/${f}.tsx`, 'utf8');
      ok(!/<h1\b/.test(src) && !/<main\b/.test(src), `${f} must not add an h1 or main`);
    }
  });
  check('scope 1 and 2 form: unique ids, every control labelled, every field has a "Why do we need this?" disclosure', () => {
    ok(new Set(s12Ids).size === s12Ids.length, `duplicate ids: ${s12Ids.filter((x, i) => s12Ids.indexOf(x) !== i).join(', ')}`);
    ok(s12Ctl.length >= 24, `expected at least 24 controls, found ${s12Ctl.length}`);
    for (const c of s12Ctl) {
      const id = attr(c, 'id');
      ok(id && s12LabelFors.has(id), `control ${id} has no <label for>`);
    }
    const fieldControls = s12Ctl.filter((c) => !/^gl-import-/.test(attr(c, 'id')));
    const helps = (s12Form.match(/<details class="gl-help"><summary data-public-disclosure="action" data-public-disclosure-chevron="" data-wc-action="[a-z]+" data-wc-action-size="sm">Why do we need this\?<\/summary><p>[^<]{20,}<\/p><\/details>/g) ?? []).length;
    ok(helps === fieldControls.length, `${helps} help blocks for ${fieldControls.length} fields`);
  });
  check('scope 1 and 2 form: no control starts with a value and nothing defaults to 0', () => {
    for (const c of s12Ctl) {
      if (/type="text"/.test(c)) {
        ok(/value=""/.test(c), `text control starts non-empty: ${c.slice(0, 100)}`);
      }
      ok(!/value="0"/.test(c), `control defaults to 0: ${c.slice(0, 100)}`);
      ok(!/\bchecked\b/.test(c), `checkbox starts ticked: ${c.slice(0, 100)}`);
    }
    const bare = s12FormEmpty.replace(/<input id="gl-import-file-s12"[^>]*>/, '');
    const emptyCtl = [...bare.matchAll(/<(input|select)\b[^>]*>/g)].map((x) => attr(x[0], 'id'));
    ok(emptyCtl.every((id) => /^gl-s12-context-/.test(id)), `the empty page has controls other than import and context: ${emptyCtl.join(', ')}`);
  });
  check('scope 1 and 2 form: states blank is UNKNOWN, no login, no factor registered, no banned words', () => {
    for (const t of [textOf(s12Form), textOf(s12FormEmpty)]) {
      ok(/A blank field is listed as UNKNOWN/.test(t), 'blank input guidance missing');
      ok(/UNKNOWN/.test(m.scope12.SCOPE12_LIMITS_TEXT.join(' ')), 'report unknown guidance missing');
      ok(m.scope12.findScope12BannedWords(t).length === 0, `banned words: ${m.scope12.findScope12BannedWords(t).join(', ')}`);
      ok(!/[\u2014\u2013]/.test(t), 'dash in form text');
    }
  });
  check('scope 1 and 2 field definitions: label, help and collect text; unique ids; no banned words; first option is blank', () => {
    for (const [group, list] of Object.entries({ context: m.scope12Fields.CONTEXT_FIELDS, activity: m.scope12Fields.ACTIVITY_FIELDS })) {
      ok(new Set(list.map((f) => f.id)).size === list.length, `duplicate field id in ${group}`);
      for (const f of list) {
        ok(f.label && f.help.length >= 20 && f.collect, `${group} field ${f.id} lacks label, help or collect text`);
        ok(m.scope12.findScope12BannedWords(`${f.label} ${f.help} ${f.collect}`).length === 0, `banned word in ${group} field ${f.id}`);
        ok(!f.options || (f.options[0].value === '' && f.options.every((o) => !/^0$/.test(o.value))), `${group} field ${f.id} must start with a blank option and have none valued 0`);
      }
    }
  });
  check('scope 1 and 2 styles: gl- scoped, 44px targets, focus, reduced motion, forced colours, print, reflow', () => {
    const css = (sharedStyleSource.match(/<style jsx global>\{`([\s\S]*?)`\}<\/style>/) ?? [])[1] ?? '';
    ok(css.length > 500, 'style block not found');
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(media|keyframes)[^{]*\{/g, ' ').match(/[^{}@]+(?=\{)/g) ?? [];
    for (const raw of selectors) {
      for (const sel of raw.split(',').map((x) => x.trim()).filter(Boolean)) {
        ok(sel.includes('.gl-') || /^(header|footer|nav|body \*|\.rh-shell|\.rh-hero)/.test(sel), `unscoped selector: ${sel}`);
      }
    }
    for (const [re, what] of [[/min-height:44px/, '44px'], [/:focus-visible(?::not\([^)]*\))?\{outline:3px/, 'focus outline'], [/prefers-reduced-motion:reduce/, 'reduced motion'], [/forced-colors:active/, 'forced colours'], [/@media print/, 'print'], [/overflow-wrap:anywhere/, 'wrapping'], [/max-width:480px/, 'narrow screens'], [/minmax\(0,1fr\)/, 'shrinking grid'], [tableScrollOwned ? /[\s\S]*/ : /overflow-x:auto/, 'table scroll'], [/\.gl-no-print[^{]*\{display:none!important/, 'print hides the form']]) {
      ok(re.test(css), `${what} rule missing`);
    }
    const s12Vars = Object.fromEntries([...css.matchAll(/--gl-([a-z]+):([^;]+);/g)].map((x) => [x[1], resolveColour(x[2])]).filter(([, v]) => v));
    ok(JSON.stringify(s12Vars) === JSON.stringify(vars), 'colour variables differ from the energy calculator');
  });

  const s12Html = (form) => {
    const inv = m.scope12.buildScope12Inventory(form, '2026-03-01T00:00:00.000Z');
    const html = renderToStaticMarkup(
      React.createElement(m.Scope12Report, { inv, headingRef: { current: null }, onDownloadJson() {}, onDownloadCsv() {}, onPrint() {}, onEdit() {} }),
    );
    return { inv, html, text: textOf(html) };
  };
  const s12Filled = m.scope12.emptyScope12Form();
  s12Filled.context = { ...m.scope12.emptyContext(), organisation: 'SYN Org', period_start: '2025-04-01', period_end: '2025-06-30' };
  s12Filled.lines = [
    { ...m.scope12.emptyActivity('L1'), facility: 'SYN Plant', category: 'purchased_electricity', period_start: '2025-04-01', period_end: '2025-04-30', quantity: '1000', unit: 'kWh', evidence_status: 'held' },
    { ...m.scope12.emptyActivity('L2'), facility: 'SYN Plant', category: 'stationary_combustion', energy_type: 'SYN fuel' },
  ];
  for (const [name, f] of [['empty', m.scope12.emptyScope12Form()], ['partly filled', s12Filled]]) {
    const { inv, html, text } = s12Html(f);
    check(`scope 1 and 2 report (${name}): sections, UNKNOWN as text with a symbol, limits wording, no banned words`, () => {
      const headings = [...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((x) => x[1]);
      const expected = ['Status', 'Totals', 'Activity lines', 'Emission lines', 'Completeness', 'Period coverage', 'Limits of this inventory'];
      ok(JSON.stringify(headings) === JSON.stringify(expected), `headings were ${headings.join(' | ')}`);
      for (const l of m.scope12.SCOPE12_LIMITS_TEXT) ok(text.includes(l), 'limits wording missing');
      ok(text.includes(inv.inputsHash) && text.includes(inv.inventoryId) && text.includes(inv.bundleHash), 'hash, id or registry hash missing');
      ok(m.scope12.findScope12BannedWords(text).length === 0, `banned words: ${m.scope12.findScope12BannedWords(text).join(', ')}`);
      ok(!/[\u2014\u2013]/.test(text), 'dash in report text');
      const total = (html.match(/<span class="gl-unknown">/g) ?? []).length;
      const good = (html.match(/<span class="gl-unknown"><span aria-hidden="true">\u26a0 <\/span>UNKNOWN/g) ?? []).length;
      ok(total === good, `${total - good} UNKNOWN cells lack the symbol or the word`);
      ok(inv.totals.every((t) => t.status === 'UNKNOWN' && t.value === null), 'production bundle total must be UNKNOWN');
      ok(!/\btCO2e?\b|kgCO2|CO2e/.test(text), 'emission unit text with no registered factor');
      if (name === 'partly filled') {
        ok(total > 0 && text.includes('NO_AUTHORISED_FACTOR') && text.includes('MARKET_BASED_NO_INSTRUMENT'), 'reason codes missing');
        ok(text.includes('2025-05-01') && text.includes('2025-06-30'), 'period gap missing');
      }
    });
  }
  check('scope 1 and 2 exports: CSV and JSON write UNKNOWN as text and never a zero emission', () => {
    const { inv } = s12Html(s12Filled);
    const csv = m.scope12.exportScope12Csv(inv, 'lines');
    ok(/,UNKNOWN,,NO_AUTHORISED_FACTOR,/.test(csv), 'CSV must write UNKNOWN with its code');
    ok(!/,0,,/.test(csv), 'CSV must never write a zero emission');
    const json = JSON.parse(m.scope12.exportScope12Json(inv));
    ok(json.totals.every((t) => t.value === null), 'JSON totals must be null');
    ok(json.inputs.lines[1].quantity === '', 'JSON keeps blank entries blank');
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`MatterCount UI checks: ${failures.length} failed, ${passed} passed`);
  for (const f of failures) {
    console.error(` - ${f}`);
  }
  process.exit(1);
}
console.log(`MatterCount UI checks passed (${passed} checks).`);
