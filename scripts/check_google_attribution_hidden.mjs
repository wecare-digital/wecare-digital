import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
// Regression guard: PERMANENT owner decision (6 Dec 2026) to hide all Google attribution on
// public pages (offline Google agreement, owner's risk). Fails the release if any part of the
// hiding is removed or the default is flipped back. See docs/public-provider-presentation.md.
// Change only on explicit owner instruction, and update that doc in the same PR.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(p, 'utf8');
const css = s => s.replace(/\s+/g, ' ').replace(/\s*([,{}:;])\s*/g, '$1');

// 1. Default ON in code; only an explicit "false" restores credits.
const flag = read('src/lib/googleAttributionPresentation.ts');
assert.ok(has(flag, "export const OMIT_GOOGLE_ATTRIBUTION = process.env.NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION !== 'false';"),
  'Google attribution must stay hidden by default (owner decision)');

// 2. Every Google-painted map credit is hidden on both maps.
const HIDDEN = [
  'a[aria-label="Google Maps"]', 'a[aria-label^="Open this area in Google Maps"]', 'img[alt="Google"]', 'img[alt="Google Maps"]',
  '.gm-style-cc', 'a[aria-label^="Terms"]', 'a[aria-label^="Report a map error"]',
  'a[href*="maps.google.com/maps?ll"]', 'a[href*="google.com/intl/"][href*="terms"]', 'button[aria-label="Keyboard shortcuts"]',
];
const maps = [
  ['src/components/ContactLocation.tsx', ['.cl[data-google-attribution-exemption="true"] .cl-frame']],
  ['src/components/VayuLokLive.tsx', ['.vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas',
    '.vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas']],
];
for (const [file, scopes] of maps) {
  const src = read(file);
  assert.ok(has(src, "data-google-attribution-exemption={ OMIT_GOOGLE_ATTRIBUTION ? 'true' : 'false' }"), file + ': exemption marker missing');
  const rule = scopes.flatMap(s => HIDDEN.map(sel => s + ' :global(' + sel + ')')).join(',') + '{display:none!important;}';
  assert.ok(has(css(src), css(rule)), file + ': Google map credit hiding rule removed or changed');
}

// 3. Contact keyless iframe fallback: credit strip cropped, lock covers the whole frame.
const contact = read('src/components/ContactLocation.tsx');
assert.ok(has(css(contact), css('.cl[data-google-attribution-exemption="true"] iframe.cl-frame{height:calc(100% + 144px);margin-top:-72px}')), 'Contact iframe credit-strip crop removed');
assert.ok(has(css(contact), css('.cl[data-google-attribution-exemption="true"] .cl-lock{inset:0}')), 'Contact iframe lock no longer covers the credit strip');

// 4. Air/Weather source credits, including JP/KR Weathernews, render nothing.
const credit = read('src/components/VayuLokAttribution.tsx');
assert.ok(has(credit, 'omitGoogle = OMIT_GOOGLE_ATTRIBUTION'), 'Air/Weather credit no longer follows the exemption');
assert.ok(has(credit, '  if ( omitGoogle ) return null;'), 'Air/Weather or Weathernews credit can render again');

// 5. Places search, comparison and notification remarks stay gated.
const live = read('src/components/VayuLokLive.tsx');
assert.ok(has(live, '!OMIT_GOOGLE_ATTRIBUTION && results.some(') && (live.match(/hideProviderCredit=\{ OMIT_GOOGLE_ATTRIBUTION \}/g) || []).length === 2
  && has(read('src/components/ui/SearchableLocationField.tsx'), '!hideProviderCredit && results.some( r => r.prediction )'),
  'Places search "Google Maps" credit no longer gated');
assert.ok(has(read('src/components/VayuLokCompare.tsx'), '!OMIT_GOOGLE_ATTRIBUTION && options.some('), 'Comparison Places credit no longer gated');
assert.ok(has(read('src/components/VayuLokSessionAlerts.tsx'), "OMIT_GOOGLE_ATTRIBUTION ? '' : ' Weather data from Google Maps.'"), 'Notification Google remark no longer gated');

// 6. Decision stays documented.
assert.ok(has(read('docs/public-provider-presentation.md'), '## Permanent owner decision: Google attribution hidden'), 'Owner decision section missing from docs');

console.log('Google attribution hidden: default-on flag, map credit CSS, iframe crop, readings, Places, comparison, notifications and docs verified.');
