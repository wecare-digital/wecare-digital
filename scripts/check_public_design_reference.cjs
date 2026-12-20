const { has } = require('./lib/source_match.cjs');
// Release-safe source contract; the separate browser runner compiles and exercises the gallery.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const read = path => readFileSync(path, 'utf8');
const page = read('src/components/workspace/platform/DesignReference.tsx');
const gallery = read('src/components/workspace/platform/PublicDesignReference.tsx');
const workspace = read('src/panels/workspace/platform/index.tsx');
const ws = read('src/pages/ws/design-reference.tsx');
const wsSettings = read('src/pages/ws/settings/index.tsx');
const theme = read('src/styles/public-button-theme.css');
const mic = read('src/components/VoiceSearchMic.tsx');
const search = read('src/components/PublicSearchControls.tsx');
const dropdown = read('src/components/PublicSearchDropdown.tsx');
const browser = read('scripts/verify_public_design_reference.mjs');
const assertions = [
  [ws, "import('../../components/workspace/platform/DesignReference')"],
  [ws, '<DesignReference embedded />'],
  [ws, "role === 'Admin' || role === 'Operator' || role === 'Viewer'"],
  [ws, '<SEO title="Design Reference" description="WECARE.DIGITAL staff design reference." noindex />'],
  [wsSettings, 'href="/ws/design-reference"'],
  [workspace, '<DesignReferenceHandoff />'],
  [workspace, "const destination = '/ws/design-reference'"],
  [page, "<PublicDesignReference />"],
  // One master reference: five reference specimens, public specimens and the Workspace catalog on one page.
  [page, "<ReferenceSpecimens />"],
  [page, 'id="master-workspace-catalog"'],
  [read('src/components/workspace/platform/ReferenceSpecimens.tsx'), '<ContextualFeedback kind="saved" title="Saved successfully" subtitle="Success" />'],
  [read('src/components/workspace/platform/ReferenceSpecimens.tsx'), '<IconButton icon={ item.icon }'],
  [read('src/components/workspace/platform/ReferenceSpecimens.tsx'), '<Switch checked={ false } onChange={ () => {} } disabled>'],
  [read('src/components/workspace/platform/ReferenceSpecimens.tsx'), 'docs/design/foundation/samples/v6-buttons.svg'],
  [gallery, 'data-public-design-scope=""'],
  [gallery, '<PublicSearchDropdown'],
  [gallery, '<PublicSearchAccessories'],
  [gallery, 'previewVoice'],
  [gallery, '<PublicSearchDropdown previewVoice'],
  [dropdown, 'previewVoice = false'],
  [dropdown, 'previewVoice={ previewVoice }'],
  [gallery, '<PublicSegmentedControl'],
  [gallery, '<Switch'],
  [gallery, '<PublicProgressIndicator'],
  [gallery, '<PublicProgressSlider'],
  [gallery, '<PublicNotice'],
  [gallery, '<NanoClimateDataCard'],
  [gallery, '<NanoClimateFreshnessStamp'],
  [gallery, 'formatClimateMeasure( undefined'],
  [gallery, 'dir={ direction }'],
  [gallery, 'data-preview-width={ width }'],
  [gallery, 'var(--public-card-radius)'],
  [gallery, 'var(--public-weather-surface)'],
  [gallery, 'data-public-state="error"'],
  [theme, ':is(:root:has([data-public-auth-button-theme="active"]), [data-public-design-scope])'],
  [mic, 'if ( previewOnly ) { setSupported( false ); setSupportChecked( true ); return; }'],
  [mic, 'if ( previewOnly || !recognition ) return;'],
  [mic, 'const unavailable = previewOnly || !supported;'],
  [search, 'previewOnly={ previewVoice }'],
  [browser, "output: 'export'"],
  [browser, 'context.route('],
  [browser, 'await combo.press(\'Escape\')'],
  [browser, 'await slider.press(\'Home\')'],
  [browser, "forcedColors: 'active'"],
  [browser, "name: 'phone-rtl'"],
  [browser, "name: 'fold-cover'"],
  [browser, "await audit('resting')"],
  [browser, "await audit('open dialog')"],
  [browser, "scenario.rtl ? 'ArrowLeft' : 'ArrowRight'"],
  [browser, "const manifest = { revision, environment, scenarios: evidence }"],
  [browser, "if (mode === 'check') manifest.workspaceEvidence = ['workspace-navigation.json', 'workspace-controls.json', 'workspace-data-region.json', 'workspace-data-presentation.json', 'workspace-dialogs.json']"],
  [browser, 'await verifyWorkspacePageShell({ browser, root, output, AxeBuilder })'],
  [browser, 'await verifyWorkspaceControls({ browser, root, output, AxeBuilder })'],
  [browser, 'await verifyWorkspaceDataPresentation({ browser, root, output, AxeBuilder })'],
  [browser, 'await verifyWorkspaceDialogs({ browser, root, output, AxeBuilder })'],
  [browser, "'src/lib/dialogKeyboard.ts'"],
  [read('scripts/public_qa_origin.mjs'), 'export async function verifyQaRevision'],
  [read('scripts/verify_public_browser.mjs'), 'Deployment changed during public browser QA'],
  [read('scripts/verify_public_button_theme.mjs'), 'Deployment changed during button QA'],
  [read('scripts/verify_checkout_fixture.mjs'), 'Checkout export revision changed'],
  [browser, "mode === 'record'"],
  [browser, "mode === 'compare'"],
  [browser, 'expected.equals(actual)'],
  [browser, 'window.__previewSpeechAttempts'],
  [browser, 'await mkdir(baseline, { recursive: false })'],
  [read('scripts/check_release_contracts.py'), '"check_public_design_reference.cjs"'],
  [read('package.json'), '"qa:public-design": "node scripts/verify_public_design_reference.mjs"'],
];
for (const [source, needle] of assertions) assert.ok(has(source, needle), 'Missing gallery contract: ' + needle);
assert.ok(!gallery.includes('data-public-auth-button-theme'), 'The gallery must not activate the root public theme in Workspace');
assert.ok(!/\b(?:fetch|axios|navigator\.mediaDevices|SpeechRecognition)\s*\(/.test(gallery), 'Gallery examples must remain provider-free');
assert.ok(!/#[0-9a-f]{3,8}\b/i.test(gallery), 'Use production tokens, not copied color values');
console.log('Public design reference source contract passed (' + (assertions.length + 3) + ' assertions).');
