const { has } = require('./lib/source_match.cjs');
// Public opt-ins, preserve Home and Workspace defaults; source assertions only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p, 'utf8');
const required = [
  ['src/styles/public-button-theme.css', '[data-public-icon-action]'],
  ['src/styles/public-button-theme.css', '[data-public-disclosure="navigation"]'],
  ['src/styles/public-button-theme.css', '[data-public-overlay-panel="dialog"]'],
  ['src/styles/public-button-theme.css', '[data-public-overlay-panel="popover"]'],
  ['src/styles/public-button-theme.css', 'var(--public-picker-panel-shadow)'],
  ['src/styles/public-commerce-foundation.css', 'input[type="file"][data-public-file-field]::file-selector-button'],
  ['src/styles/public-commerce-foundation.css', '[data-public-table-region]:focus-visible'],
  ['src/styles/public-commerce-foundation.css', '[data-public-table="standard"]'],
  ['src/styles/tokens.css', '--public-action-icon-size: var(--public-nav-icon-size);'],
  ['src/styles/tokens.css', '--public-order-icon-size: 28px;'],
  ['src/styles/tokens.css', '--public-action-fill: var(--public-brand-lime);'],
  ['src/styles/public-button-theme.css', '.wc-policy summary'],
  ['src/styles/tokens.css', '--public-policy-surface: var(--public-action-primary-glyph-fill);'],
  ['src/styles/tokens.css', '--public-action-primary-glyph-fill: #e8f5bd;'],
  ['src/styles/tokens.css', '--public-action-secondary-fill: #f3f9e0;'],
  ['src/styles/public-button-theme.css', '--wc-action-fill:var(--public-action-secondary-fill); --wc-action-glyph-fill:var(--public-brand-lime);'],
  ['src/styles/public-button-theme.css', '--wc-action-fill:var(--public-brand-lime); --wc-action-glyph-fill:var(--public-action-primary-glyph-fill);'],
  ['src/components/public/PolicyDetails.tsx', '.wc-policy > summary{'],
  ['src/components/public/PolicyDetails.tsx', '--wc-action-fill:var(--public-policy-surface);'],
  ['src/components/public/PolicyDetails.tsx', '--wc-action-glyph-fill:var(--public-brand-lime);'],
  ['scripts/audit_public_acceptance.mjs', 'Policy details reversed Checkout colour mismatch'],
  ['scripts/verify_public_browser.mjs', 'Policy details reverses the shared Checkout colours'],
  ['src/components/orders/OrdersPage.tsx', 'background:var(--status-pending)'],
  ['src/components/orders/OrdersPage.tsx', 'appearance="public"'],
  ['src/components/ui/Table.tsx', 'data-public-table-region'],
  ['src/components/orders/OrdersPage.tsx', 'className="ord-copy" data-public-icon-action="quiet"'],
  ['src/components/orders/OrderActionsMenu.tsx', 'data-public-overlay-panel="popover"'],
  ['src/components/orders/OrderActionsMenu.tsx', 'authCountryPanelGeometry('],
  ['src/components/orders/OrderActionsMenu.tsx', 'window.visualViewport'],
  ['src/components/public/PolicyDetails.tsx', 'summary="Policy details"'],
  ['src/components/ui/ActionDisclosure.tsx', 'data-public-disclosure-chevron=""'],
  ['src/components/mattercount/FormFields.tsx', '<ActionDisclosure className="gl-help"'],
  ['src/components/LegalDocument.tsx', 'data-public-disclosure="navigation"'],
  // Order service delegates recovery to Drop Docs; the native picker is owned by that journey.
  ['src/components/orders/OrderServiceForm.tsx', '<DropDocsUploadJourney recoveryOnly'],
  ['src/components/orders/DropDocsUploadJourney.tsx', 'type="file" data-public-file-field=""'],
  ['src/components/mattercount/GlTable.tsx', 'appearance="public"'],
  ['src/components/ui/IconButton.tsx', "appearance = 'workspace'"],
  ['src/components/ui/Modal.tsx', "appearance = 'workspace'"],
  ['src/components/ui/Modal.tsx', 'aria-labelledby={titleId}'],
  ['src/components/ui/Modal.tsx', "kind: 'modal'"],
  ['src/lib/overlayStack.ts', 'lockScroll()'],
  ['src/components/ui/InfoTooltip.tsx', "appearance = 'workspace'"],
  ['src/components/ui/InfoTooltip.tsx', 'aria-describedby={ open && mounted ? tooltipId : undefined }'],
  ['src/components/ui/InfoTooltip.tsx', 'onMouseEnter={ cancelClose }'],
  ['src/components/ui/InfoTooltip.tsx', 'const panelWidth = Math.max( 0, Math.min( width, window.innerWidth - margin * 2 ) );'],
  ['src/components/ui/Table.tsx', "appearance = 'workspace'"],
  ['src/components/ui/Table.tsx', 'aria-label="Select all rows"'],
  ['src/components/workspace/platform/PublicDesignReference.tsx', '<Modal appearance="public"'],
  ['src/components/workspace/platform/PublicDesignReference.tsx', '<InfoTooltip appearance="public"'],
  ['src/components/workspace/platform/PublicDesignReference.tsx', '<Table appearance="public"'],
  ['src/components/PublicSearchDropdown.tsx', 'data-public-ui="" data-public-picker-option="" data-active='],
  ['src/styles/public-interactions.css', '[data-public-picker-panel] .public-picker-list > button[data-public-picker-option][data-active="true"]:not([aria-selected="true"]) {background-color:var(--public-brand-lime)}'],
  ['src/styles/public-interactions.css', '[data-public-picker-panel] .public-picker-list > button[data-public-picker-option][aria-selected="true"] {background-color:var(--public-brand-lime)}'],
  ['scripts/verify_public_design_reference.mjs', 'Keyboard active descendant matches the real result'],
  ['scripts/verify_public_design_reference.mjs', 'Dialog returns focus'],
  ['scripts/verify_public_design_reference.mjs', 'Reset clears the native file selection'],
];
for (const [path, needle] of required) assert.ok(has(read(path), needle), path + ': missing ' + needle);
for (const name of ['EnergyCalculator','CbamPack','PermitTracker','Scope12Inventory']) {
  assert.ok(read('src/components/mattercount/' + name + '.tsx').includes('data-public-file-field=""'), name + ' does not use shared native file style');
}
for (const [file, className] of [
  ['src/components/orders/OrderServiceFrame.tsx', 'osf-frame unified-checkout-container public-auth-task-container'],
  ['src/components/orders/SubmitRequestForm.tsx', 'sr-form unified-checkout-container public-auth-task-container'],
  ['src/components/orders/SubmitRequestJourney.tsx', 'sr-journey-loading unified-checkout-container public-auth-task-container'],
  ['src/components/orders/OrderInvoiceChooser.tsx', 'oic public-auth-task-container'],
  ['src/components/cart/CheckoutDue.tsx', 'unified-checkout-container public-auth-task-container'],
  ['src/components/cart/CartPage.tsx', 'cart-in unified-checkout-container public-auth-task-container'],
]) assert.ok(has(read(file), 'className="' + className + '"'), file + ': use the existing borderless checkout task panel');
const forbidden = [
  ['src/styles/public-interactions.css', '/* Canonical public labelled action,'],
  ['src/components/orders/OrdersPage.tsx', '#e7bc69'],
  ['src/components/orders/OrderServiceFrame.tsx', '.osf-frame .osf-action{display:flex'],
  ['src/components/public/AppointmentPlanner.module.css', '.actions button{display:inline-flex'],
];
for (const [path, needle] of forbidden) assert.ok(!read(path).includes(needle), path + ': retired rule ' + needle);
console.log('Public components source contract passed (' + (required.length + forbidden.length + 4) + ' assertions).');

// PolicyDetails renders the shared responsive ui/PolicyTable; read both as the policy surface.
const policyDetails = read('src/components/public/PolicyDetails.tsx') + read('src/components/ui/PolicyTable.tsx');
const policyCopy = read('src/content/publicPolicyDetails.ts');
assert.ok(has(policyDetails, 'border-block-start:2px solid var(--public-brand-lime)') && has(policyDetails, 'color:var(--public-forest-ink)') && has(policyDetails, '@media(prefers-reduced-motion:reduce)'), 'Consistent light policy disclosure with reduced motion');
assert.ok(['green','blue','purple'].every(color=>has(policyDetails, 'var(--public-accent-'+color+')')&&has(policyDetails, 'var(--public-accent-'+color+'-tint)')) && !policyDetails.includes('var(--public-accent-amber') && has(policyDetails, "'wc-policy-note'") && has(policyDetails, '.wc-policy-table .wc-policy-note td,.wc-policy-table tfoot td{background:var(--public-policy-note-surface)') && has(read('src/styles/tokens.css'), '--public-policy-note-surface: #f3f5f0'), 'Three topic accents plus quiet fourth and last policy sections');
assert.ok(has(policyDetails, "<table className={ [ 'wc-policy-table', className ]") && has(policyDetails, '<th scope="row">') && has(policyDetails, '<PolicyTable') && has(policyDetails, '<tfoot>') && has(policyDetails, 'footer.split'), 'Semantic policy rows preserve disclosure copy without generic information heading');
assert.ok(has(policyDetails, 'font-size:var(--public-body-size)') && has(read('src/components/LegalDocument.tsx'), 'font-family:var(--font-sans);font-size:var(--public-body-size);font-weight:var(--public-body-weight);'), 'Policy and legal contents use Home typography');
assert.doesNotMatch(policyCopy,/pre-launch information page|is a planned digital profile tool|is a planned invoice creation tool/, 'Plain customer-facing availability wording');
assert.doesNotMatch(read('src/content/legal/terms.ts'),/internally registered price/, 'No internal pricing terminology in Terms');
assert.ok(JSON.parse(read('src/content/productDataPolicies.json'))['/privacy'].rows.some(row => row.label === 'Your rights and choices'), 'Privacy-specific policy labels');

const languageWidget = read('src/components/SupportWidget.tsx');
assert.ok(has(languageWidget, "const chipLabel = ( current.split( '-' )[ 0 ] || 'en' ).toUpperCase();") && has(languageWidget, '<span className="wc-chip-label" dir="auto">{ chipLabel }</span>') && has(languageWidget, 'const chipName = langs.find('), 'Widget displays the existing uppercase base code; accessible name retains the full language');
assert.ok(!languageWidget.includes('wc-busy-mark') && has(languageWidget, '.wc-chip-label{flex:0 0 auto;white-space:nowrap;') && has(languageWidget, 'max-inline-size:var(--wc-panel-width'), 'Code stays on one line, with a separate busy indicator and viewport bounds');
assert.ok(has(languageWidget, 'aria-busy={ busy || undefined }') && has(languageWidget, '.wc-panel,.wc-sweep{animation:none;transform:none}') && !languageWidget.includes('@keyframes wc-ring'), 'Translation busy indicator remains visible with zero motion in reduced-motion mode');
assert.ok(has(read('src/components/WorkflowTerminal.tsx'), "motion.addEventListener( 'change', onMotionChange )"), 'System motion preference updates pause the illustration');
const terminalPlayback = read('src/components/WorkflowTerminal.tsx');
assert.ok(has(terminalPlayback, '<IconButton data-wcs="components-workflowterminal"') && has(terminalPlayback, ':global([data-wcs="components-workflowterminal"].wt-play[data-wc-action="icon"]){\n          --wc-action-glyph-fill:transparent;\n          --wc-action-ink:currentColor;\n          --wc-action-hover:transparent;\n          background:transparent!important;') && !terminalPlayback.includes('background:rgba(209,244,112,.08);'), 'Home playback alone retains the shared icon control with transparent button and glyph backgrounds');
assert.ok(has(terminalPlayback, 'outline-color:Highlight!important') && has(terminalPlayback, 'onClick={ togglePlay }'), 'Home playback retains native action and forced-colour focus');
assert.ok(has(read('src/components/ui/ActionDisclosure.tsx'), 'data-public-disclosure-chevron=""') && has(policyDetails, '<ActionDisclosure') && has(read('src/styles/public-button-theme.css'), 'transition: transform var(--public-form-motion);'), 'Native policy chevron follows disclosure');
const dropDocs = read('src/components/orders/DropDocsUploadJourney.tsx');
assert.ok(has(dropDocs, 'aria-label="Documents submitted for checking"') && has(dropDocs, 'aria-label="Documents security verified"') && has(dropDocs, 'status?.documents.filter( d => d.verified ).length'), 'Document meters reflect actual upload acknowledgements and server verification');
assert.ok(!read('src/components/Header.tsx').includes('transition:opacity .2s,transform .2s,visibility 0s'), 'No fading navigation panel');

require('./check_light_surface_contract.cjs');
