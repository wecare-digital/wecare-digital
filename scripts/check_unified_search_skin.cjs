const { has } = require('./lib/source_match.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const tokens = read('src/styles/tokens.css');
const css = read('src/styles/public-interactions.css');
const block = selector => {
  const start = ('\n' + css).lastIndexOf('\n' + selector + ' {');
  assert.ok(start !== -1, 'Missing shared selector: ' + selector);
  return css.slice(start, css.indexOf('}', start));
};
assert.match(tokens, /--public-search-field-radius:\s*10px\s*;/, 'Search-only corner radius');
assert.match(tokens, /--public-search-field-surface:\s*#f3f9e0\s*;/i, 'Pale lime resting surface');
for (const selector of ['[data-public-search-field]', '[data-public-picker-search]']) {
  const idle = block(selector);
  assert.match(idle, /border-radius:\s*var\(--public-search-field-radius\)/, selector + ' radius');
  assert.match(idle, /background:\s*var\(--public-search-field-surface\)/, selector + ' idle color');
  assert.match(idle, /border:\s*2px solid transparent/, selector + ' stable border geometry');
  assert.match(idle, /box-shadow:\s*none/, selector + ' flat resting state');
  const active = block(selector + ':focus-within');
  assert.match(active, /border-color:\s*var\(--public-brand-lime\)/, selector + ' active lime border');
  assert.match(active, /background:\s*var\(--public-search-active-surface\)/, selector + ' active tonal surface');
  assert.match(active, /outline:0 none/, selector + ' no redundant outer focus outline');
}
assert.match(tokens, /--public-search-active-surface:\s*#ebf5d2\s*;/i, 'Active tonal search surface');
const mic = block('[data-public-search-field] > button.voice-search-mic');
assert.match(tokens, /--public-search-mic-radius:\s*13px\s*;/, 'Approved microphone corners');
assert.match(mic, /border-radius:\s*var\(--public-search-mic-radius\)/, 'Rounded microphone');
assert.match(mic, /color:var\(--public-forest-ink\)/, 'Homepage forest icon');
assert.match(css, /:has\(> \.voice-search-status\.is-active\)[^\n]*\{display:none\}/, 'Listening replaces input without a second row');
assert.match(mic, /background-color:\s*var\(--public-brand-lime\)/, 'Lime microphone fill');
// Pin the effective late-loaded V6 rule, not just the earlier search CSS.
const voice = read('src/components/VoiceSearchMic.tsx');
const actionTheme = read('src/styles/public-button-theme.css');
const voiceSelector = 'button.voice-search-mic[data-voice-search-mic="true"][data-wc-action="icon"]';
assert.ok(has(voice, '<IconButton data-wcs="components-voicesearchmic" variant="default" size="sm"') && has(voice, 'data-voice-search-mic="true"'), 'Microphone keeps the shared branded IconButton instead of quiet white tone');
assert.ok(has(actionTheme, voiceSelector+':not(:disabled):not(.is-unavailable) { --wc-action-hover:var(--public-brand-lime); background-color:var(--public-brand-lime)!important; color:var(--public-forest-ink)!important; }'), 'Effective V6 microphone keeps lime and forest in all enabled states');
assert.ok(has(actionTheme, voiceSelector+':is(:disabled,.is-unavailable) { background-color:var(--public-brand-lime)!important; color:var(--public-forest-ink)!important; opacity:.55!important; }'), 'Unavailable microphone retains the visible muted branded surface');
assert.ok(has(actionTheme, voiceSelector+':not(:disabled)[aria-pressed="true"] { background-color:Highlight!important; color:HighlightText!important; }') && has(actionTheme, voiceSelector+':focus-visible { outline:2px solid Highlight!important;'), 'Forced-colours voice state and keyboard focus remain visible');
assert.ok(has(actionTheme, ':is([data-public-search-field],[data-public-picker-search]) > '+voiceSelector+':focus-visible { background-image:linear-gradient(var(--public-forest-ink),var(--public-forest-ink))!important;'), 'Integrated voice keyboard indicator remains visible on hover');
assert.ok(has(actionTheme, voiceSelector+':not(.is-listening) > [data-wc-action-glyph] svg { inline-size:24px; block-size:24px; }'), 'Restore original microphone SVG viewport without changing the Stop glyph');
const sharedAccessory = ':is([data-public-search-field],[data-public-picker-search]) > :is(button.public-search-clear,button.voice-search-mic)[data-wc-action="icon"]';
assert.ok(has(actionTheme, sharedAccessory+'[data-wc-action-size="sm"] { padding:6px!important; }'), 'Approved 32px inset disc inside unchanged 44px tap target');
assert.ok(has(actionTheme, sharedAccessory+':not(:disabled):not([aria-disabled="true"]) { --wc-action-hover:var(--public-brand-lime); background-color:var(--public-brand-lime)!important; background-clip:content-box!important; color:var(--public-forest-ink)!important; }'), 'Both shared clear and voice buttons retain their lime disc on hover and focus');
assert.ok(has(actionTheme, sharedAccessory+':is(:disabled,[aria-disabled="true"]) { background-clip:content-box!important; }'), 'Unavailable voice retains inset disc geometry');
assert.ok(has(actionTheme, sharedAccessory+':focus-visible { background-image:linear-gradient(var(--public-forest-ink),var(--public-forest-ink))!important;'), 'Shared accessories retain the contrasting focus mark');
const sharedLabelRow = ':is([data-public-search-field],[data-public-picker-search]) > [data-public-field-label-row]';
assert.ok(has(css, '--public-search-inset-inline:4px; --public-search-inset-block:1px;') && has(css, '--public-search-inset-inline:6px; --public-search-inset-block:0px;'), 'Preserve standard and picker input/accessory insets');
assert.ok(has(css, sharedLabelRow+' { flex-basis:calc(100% + 2 * var(--public-search-inset-inline)); margin-inline:calc(-1 * var(--public-search-inset-inline)); margin-block-start:calc(-1 * var(--public-search-inset-block)); display:flex;align-items:flex-start; }'), 'Approved integrated label flush to search frame, no baseline gap, direction aware');
assert.ok(has(css, sharedLabelRow+' > [data-public-field-label] { border-start-start-radius:calc(var(--public-search-shell-radius) - 2px); }'), 'Tab follows inner rounded corner, preserving its end radius');
assert.ok(has(css, 'box-sizing:border-box;padding:var(--public-field-label-padding);border-end-end-radius:var(--public-field-label-end-radius);'), 'Compact label chrome without smaller text');
assert.ok(has(css, ':is([data-public-search-field],[data-public-picker-search]):has(> [data-public-field-label-row]) > input { box-sizing:border-box; block-size:auto!important; min-block-size:44px!important; padding-block:0!important; padding-inline-start:max(0px,calc(10px - var(--public-search-inset-inline)))!important; }'), 'Shared input is compact, readable, grows with text and aligns with label');
assert.ok(has(css, ':is([data-public-search-field],[data-public-picker-search]) > .voice-search-status.is-active { min-block-size:44px; padding-inline-start:max(0px,calc(10px - var(--public-search-inset-inline))); }'), 'Listening maintains the same minimum content row');
assert.ok(has(css, ':is([data-public-picker-panel]:has(> [data-public-picker-search]) [data-public-picker-option], [data-ui-popover]:has(> [data-public-picker-search]) .ui-select-option):is([data-active="true"],.is-active,:focus-visible):not([aria-selected="true"]):not([aria-disabled="true"]):not(:disabled) { outline:0!important; background-color:var(--public-search-active-surface)!important; background-image:linear-gradient(var(--public-forest-ink),var(--public-forest-ink))!important; background-size:24px 2px!important; background-position:10px calc(100% - 3px)!important; background-repeat:no-repeat!important; }'), 'Searched choice candidates are tonal, not selected lime, including portalled Select');
assert.ok(has(css, ':is([data-public-picker-panel]:has(> [data-public-picker-search]) [data-public-picker-option], [data-ui-popover]:has(> [data-public-picker-search]) .ui-select-option):is([data-active="true"],.is-active,:focus-visible):not([aria-selected="true"]):not([aria-disabled="true"]):not(:disabled):dir(rtl) {background-position:calc(100% - 10px) calc(100% - 3px)!important}') && has(css, ':is([data-public-picker-panel]:has(> [data-public-picker-search]) [data-public-picker-option], [data-ui-popover]:has(> [data-public-picker-search]) .ui-select-option):hover:not([aria-selected="true"]):not([aria-disabled="true"]):not(:disabled){background-color:var(--public-search-active-surface)!important}'), 'Search choice highlight mirrors RTL and pointer hover');
const fieldFoundation=read('src/styles/public-commerce-foundation.css');
for(const token of ['--public-field-label-padding: 2px 10px;', '--public-field-label-surface: #e3efc6;', '--public-field-label-end-radius: 7px;', '--public-field-placeholder-ink: #52635a;', '--public-field-accessory-disc: 32px;', '--public-field-accessory-target: 44px;']) assert.ok(has(tokens,token),'Shared field token '+token);
assert.ok(has(fieldFoundation,'padding:var(--public-field-label-padding)!important;background:var(--public-field-label-surface)!important'), 'Native fields and shared pickers consume the same connected-label tokens');
assert.ok(has(fieldFoundation,'[data-public-integrated-field] :is(input,textarea)[data-public-neutral-placeholder]::placeholder{opacity:1!important;color:var(--public-field-placeholder-ink)!important}'),'Show only explicitly reviewed neutral hints');
assert.ok(has(fieldFoundation,'[data-shared-field][data-shared-label="true"] .ui-select-placeholder{color:var(--public-field-placeholder-ink)}'),'Neutral empty picker text');
assert.ok(has(read('src/components/ui/DateField.tsx'),'placeholder="DD/MM/YYYY"') && has(read('src/components/ui/DateField.tsx'),"labelId + '-format'"),'Date format remains accessible and visible in the empty input');
assert.ok(has(read('src/components/ui/ColorField.tsx'),'className="ui-color-hex" data-public-integrated-field=""'),'Colour hex input uses the same foundation');

assert.ok(has(css, ':is([data-public-search-field],[data-public-picker-search]):has(> [data-public-field-label-row]):has(> button[data-voice-search-mic="true"]) > input:not([data-public-selected-placeholder])::placeholder {opacity:1!important;color:var(--public-field-placeholder-ink)!important;font-weight:var(--public-body-weight)}'), 'Approved voice search prompt visible at rest and when focused; selected city excluded');
assert.match(css, /public-voice-wave/, 'Decorative listening movement');
assert.ok(has(css, '.voice-search-waves i {display:block; inline-size:4px; block-size:16px; border-radius:4px; background:#b2d94c; animation:public-voice-wave 1.2s ease-in-out infinite}'), 'Approved Option B listening waveform colour, original size, shape and motion');
assert.ok(has(css, '.voice-search-waves i:nth-child(2) {block-size:22px; animation-delay:-.25s}') && has(css, '.voice-search-waves i:nth-child(3) {animation-delay:-.5s}') && has(css, '@media(prefers-reduced-motion:reduce){.voice-search-waves i{animation:none}}'), 'Keep waveform geometry, staggered movement and reduced-motion behavior');

assert.match(read("src/components/PublicSearchDropdown.tsx"), /PublicSearchLabel/, "picker integrated label");
assert.match(read("src/components/Header.tsx"), /className="nav-result-family"/, "aligned result context");
assert.match(read("src/components/Header.tsx"), /className="nav-result-arrow"/, "circular navigation glyph");
assert.match(read("src/styles/public-interactions.css"), /border:2px solid transparent;/, "transparent idle perimeter");
assert.match(read("src/components/PublicSearchControls.tsx"), /showUnsupportedState/, "visible unavailable microphone");

assert.match(read("src/components/BlogSearch.tsx"), /PublicSearchLabel/, "Blog and Shop search label");
assert.match(read("src/components/LegalDocument.tsx"), /PublicSearchLabel/, "Legal contents search label");
assert.match(read("src/pages/auth.tsx"), /data-public-integrated-field/, "Sign-in integrated field");
assert.match(read("src/components/workspace/platform/PublicDesignReference.tsx"), /data-public-integrated-field/, "Master form specimen");
assert.match(read("src/styles/public-commerce-foundation.css"), /\[data-public-integrated-field\]\[data-public-integrated-field\]/, "Shared integrated form styling");
assert.match(read("src/components/ui/Select.tsx"), /PublicSearchLabel/, "Public select search label");
assert.match(read("src/components/CheckoutProfile.tsx"), /data-public-integrated-field/, "Checkout integrated fields");
assert.match(read("src/components/AddressFields.tsx"), /data-public-integrated-field/, "Address integrated fields");

assert.match(read("src/pages/auth.tsx"), /FieldFeedbackFrame/, 'Shared real field feedback');
assert.match(read("src/components/CheckoutProfile.tsx"), /FieldFeedbackFrame/, 'Shared real field feedback');
assert.match(read("src/components/AddressFields.tsx"), /FieldFeedbackFrame/, 'Shared real field feedback');
assert.match(read("src/components/greenLedger/FormFields.tsx"), /FieldFeedbackFrame/, 'Shared real field feedback');
assert.match(read("src/components/orders/SubmitRequestForm.tsx"), /FieldFeedbackFrame/, 'Shared real field feedback');
assert.match(read("src/components/workspace/platform/PublicDesignReference.tsx"), /FieldFeedbackFrame/, 'Shared real field feedback');
assert.match(read("src/styles/public-interactions.css"), /\[data-field-feedback-frame\]/, 'Shared real field feedback');

assert.match(read('src/components/orders/OrdersPage.tsx'), /<WorkspaceSearchField id="ord-search-input"/, 'Orders uses shared search');
assert.ok((read('src/components/TemplateSender.tsx').match(/<WorkspaceSearchField\b/g) || []).length >= 3, 'Template sender filters, media and place use shared search');

// Keep the remaining staff callers on the same native search control. Behaviour,
// prop forwarding and protected values are exercised by the shared browser fixture.
for (const [file, count] of [
  ['src/components/SettingsGear.tsx', 1],
  ['src/components/workspace/pay/PaymentCustomerPicker.tsx', 1],
  ['src/components/workspace/pay/InvoiceRecords.tsx', 1],
  ['src/components/workspace/pay/VaultWorkbench.tsx', 1],
  ['src/components/workspace/seo/PagesManager.tsx', 4],
  ['src/components/workspace/service/ShipmentTrackingPanel.tsx', 1],
  ['src/components/workspace/service/VaultLogs.tsx', 1],
  ['src/components/workspace/whatsapp/subscribe-settings.tsx', 1],
  ['src/components/workspace/platform/DesignReference.tsx', 3],
]) {
  assert.ok((read(file).match(/<WorkspaceSearchField\b/g) || []).length >= count, file + ': reviewed searches retain the shared control');
}
for (const file of ['src/components/SearchModal.tsx', 'src/components/ws/WsShell.tsx']) {
  const source = read(file);
  for (const marker of ['data-public-search-field="standard"', 'type="search"', '<PublicSearchLabel>', '<SearchClearButton']) {
    assert.ok(has(source, marker), file + ': integrated search keeps ' + marker);
  }
}

const climateWorld = read('src/components/VayuLokLive.tsx');
for (const [side, label] of [['from', 'From'], ['to', 'To']]) {
  const field = climateWorld.match(new RegExp('<SearchableLocationField\\s*className="vl-live-search-field vl-live-world-search"\\s*label="' + label + '"\\s*id="vl-live-world-' + side + '"[\\s\\S]*?/>'));
  assert.ok(field, 'World time ' + side + ' uses the permanent integrated ' + label + ' label');
  assert.ok(/\bselectedPlaceholder\b/.test(field[0]), 'Selected city remains visible at rest');
  assert.ok(field[0].includes("placeholder={ world" + label + ".name || '' }"), 'Display the actual selected city, not a duplicate search prompt');
  assert.ok(field[0].includes("value={ utilityQueries[ '" + 'world-' + side + "' ] }"), 'Editable query remains separate from the selected city');
}
const locationField = read('src/components/ui/SearchableLocationField.tsx');
assert.ok(has(locationField, 'data-public-search-field={ size }') && has(locationField, '<PublicSearchLabel>{ label }</PublicSearchLabel>'), 'Shared location field keeps the integrated label');
assert.ok(has(locationField, "data-public-selected-placeholder={ selectedPlaceholder ? '' : undefined }"), 'Shared location field marks the selected city placeholder');
assert.match(css, /input\[data-public-selected-placeholder\]:not\(:focus\)::placeholder\s*\{opacity:1!important/, 'Selected-location hints remain visible only while idle');
console.log('Unified search and connected field skin source contract passed.');
