// Source contracts for the two approved public masters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p, 'utf8');
const theme = read('src/styles/public-button-theme.css');
const forms = read('src/styles/public-commerce-foundation.css');
const scope = ':is(:root:has([data-public-auth-button-theme="active"]), [data-public-design-scope])';
const required = [
  [theme, scope],
  [theme, 'background: var(--public-lime-tint); color: var(--public-brand-green);'],
  [theme, 'text-decoration: underline;'],
  [theme, 'min-height: var(--public-form-control-height)'],
  [theme, '.osf-action, .gl-btn, .eta-action, [data-public-action], [data-public-state] > button'],
  [theme, 'box-shadow: none; transform: none;'],
  [forms, scope + ' [data-public-form-field]'],
  [forms, 'select[data-public-form-field]'],
  [forms, '--control-border-w: 0px;'],
  [forms, 'textarea[data-public-form-field]'],
  [forms, 'var(--public-form-textarea-height)'],
  [forms, 'var(--public-form-focus-width)'],
  [read('src/styles/tokens.css'), '--public-form-control-height: 52px;'],
  [read('src/styles/tokens.css'), '--public-form-textarea-height: 116px;'],
  [read('src/styles/tokens.css'), '--public-form-focus-width: 2px;'],
  [read('src/pages/_app.tsx'), "data-public-auth-button-theme={ router.pathname === '/' ? undefined : 'active' }"],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'background:var(--public-lime-tint)'],
  [read('src/components/RotatingHero.tsx'), 'font-size:var(--public-hero-size)'],
  [read('src/pages/index.tsx'), 'font-size:var(--public-hero-size)'],
  [read('src/components/greenLedger/FormFields.tsx'), 'data-public-form-field=""'],
  [read('src/components/greenLedger/GreenLedgerStyles.tsx'), 'var(--public-content-max)'],
  [read('src/components/greenLedger/GreenLedgerStyles.tsx'), '@media print'],
  [read('src/components/greenLedger/GreenLedgerStyles.tsx'), 'var(--public-body-size)'],
  [read('src/components/ElsewhereTravelAssistant.tsx'), '<textarea data-public-form-field=""'],
  [read('src/components/public/AppointmentPlanner.tsx'), 'data-public-action=""'],
  [read('src/components/workspace/platform/PublicDesignReference.tsx'), 'Submit Request form foundation'],
  [read('scripts/verify_public_design_reference.mjs'), "rgba(209, 244, 112, 0.22)"],
  [read('scripts/verify_public_browser.mjs'), "protected Home action fill"],
  [read('scripts/verify_public_browser.mjs'), "protected Home action radius"],
  [read('src/components/public/ClosingBand.tsx'), 'border-radius:var(--public-cta-radius)'],
  [read('src/components/public/ClosingBand.tsx'), 'background:var(--public-brand-lime)'],
  [forms, '.sr-form select, .sr-form input[type="date"]'],
];
for (const [source, needle] of required) assert.ok(source.includes(needle), 'Public experience contract: ' + needle);
for (const name of ['EnergyCalculator','CbamPack','PermitTracker','Scope12Inventory']) {
  const source = read('src/components/greenLedger/' + name + '.tsx');
  assert.ok(source.includes('<GreenLedgerStyles />') && !source.includes('<style jsx global>'), name + ' duplicated calculator stylesheet');
}
assert.ok(!theme.includes('background: var(--public-brand-lime); }'), 'Retired bright browse button override');
assert.ok(!read('src/components/ElsewhereTravelAssistant.tsx').includes('var(--public-accent-amber)'), 'Travel checkout must use the approved action theme');
console.log('Public experience source contract passed (' + (required.length + 6) + ' assertions).');
