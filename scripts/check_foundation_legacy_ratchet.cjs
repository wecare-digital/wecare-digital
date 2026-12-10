#!/usr/bin/env node
const { has } = require('./lib/source_match.cjs');
/* Ratchet: legacy raw-markup counts under src may only go down.
 * Baselines live in config/foundation-legacy-ratchet.json. After a real migration,
 * lower the numbers with `node scripts/check_foundation_legacy_ratchet.cjs --update`. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const baselinePath = path.join(root, 'config/foundation-legacy-ratchet.json');
const ui = path.join('src', 'components', 'ui') + path.sep;

const METRICS = {
  // Raw tables outside the shared Table primitive itself.
  rawTableFiles: { pattern: /<table[\s>]/, unit: 'files' },
  rawTableTags: { pattern: /<table[\s>]/g, unit: 'tags' },
  // Local spinner keyframes and class names instead of ui/Spinner or FieldGlyph.
  localSpinnerKeyframes: { pattern: /@keyframes\s+[\w-]*spin[\w-]*/gi, unit: 'matches' },
  // Local overlay/backdrop classes instead of ui/Modal.
  localOverlayClasses: { pattern: /className=["'{`][^"'`}]*(?:modal-overlay|modal-backdrop|-overlay|-backdrop)\b/g, unit: 'matches' },
  // Local empty-state class names instead of ui/EmptyState.
  localEmptyClasses: { pattern: /className=["'][^"']*\b(?:pf|sc|an|cl|co|se|au|sl|ir)-empty\b/g, unit: 'matches' },
  // Native buttons and checkboxes outside the shared primitives (ratchet only; many are legitimate in public pages).
  rawButtonTags: { pattern: /<button[\s>]/g, unit: 'tags' },
  // Shared Button with variant="bare": structural controls (scrims, nav and disclosure triggers, list rows, options, composite cards) whose own class owns the layout. Listed per file in the inventory.
  bareButtonUses: { pattern: /variant="bare"/g, unit: 'uses' },
  rawCheckboxInputs: { pattern: /type="checkbox"/g, unit: 'matches' },
  // Local switch markup instead of the shared .ui-switch.
  localToggleClasses: { pattern: /className=["'][^"']*\b(?!ui-)[a-z]+-(?:toggle|switch)\b/g, unit: 'matches' },
};

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx|ts|jsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function measure() {
  const result = {};
  const files = walk(path.join(root, 'src')).filter(f => !path.relative(root, f).startsWith(ui));
  for (const [name, { pattern }] of Object.entries(METRICS)) {
    let total = 0;
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      if (name === 'rawTableFiles') { if (pattern.test(text)) total += 1; continue; }
      total += (text.match(pattern) || []).length;
    }
    result[name] = total;
  }
  return result;
}

const current = measure();
if (has(process.argv, '--update')) {
  fs.writeFileSync(baselinePath, JSON.stringify(current, null, 2) + '\n');
  console.log('Updated', baselinePath, current);
  process.exit(0);
}
const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
let failed = false;
for (const [name, value] of Object.entries(current)) {
  const limit = baseline[name];
  if (typeof limit !== 'number') { console.error(`Missing baseline for ${name}`); failed = true; continue; }
  if (value > limit) { console.error(`${name}: ${value} exceeds ratchet ${limit}`); failed = true; }
  else if (value < limit) console.log(`${name}: ${value} is below ratchet ${limit}; run --update to lock it in.`);
}
if (failed) process.exit(1);
console.log('Foundation legacy ratchet passed', current);
