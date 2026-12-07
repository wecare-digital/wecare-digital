// Provider-free source contract. Run with the existing release checks.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const read=path=>readFileSync(path,'utf8');
const source=read('src/components/PublicSearchControls.tsx');
assert.ok(source.includes('<SearchClearButton') && source.includes('<VoiceSearchMic'));
assert.ok(!source.includes('PublicSearchIcon'), 'Do not render a leading magnifier');
for(const name of ['Header','BlogSearch','BlogIndexView','ProductBlogPanel','VayuLokLive','VayuLokCompare','LegalDocument','orders/OrderActionsMenu']){
 const text=read('src/components/'+name+'.tsx');
 assert.ok(text.includes('<PublicSearchAccessories'),name);
 assert.ok(!/PublicSearchIcon|data-public-search-icon/.test(text),name+' is icon-free');
 assert.ok(!text.includes('<VoiceSearchMic') && !text.includes('<SearchClearButton'),name+' uses common controls');
}
const post=read('src/pages/post/[slug].tsx');
assert.ok(post.includes('<PublicSearchAccessories') && post.includes('action="/blog/" method="get"'));
assert.ok(!/PublicSearchIcon|data-public-search-icon/.test(post));
const picker=read('src/components/PublicSearchDropdown.tsx');
assert.ok(picker.includes('data-public-picker-panel') && picker.includes('data-public-picker-search') && picker.includes('data-public-picker-option'));
assert.ok(picker.includes('aria-activedescendant') && picker.includes('role="listbox"'));
assert.ok(picker.includes('data-currency-layout') && picker.includes('data-quiet'));
const language=read('src/components/SupportWidget.tsx');
assert.ok(language.includes('data-public-picker-panel') && language.includes('data-public-picker-search') && language.includes('data-public-picker-option'));
const gallery=read('src/components/workspace/platform/PublicDesignReference.tsx');
for(const text of [picker,language,gallery]) {
 assert.ok(text.includes('<PublicSearchAccessories'));
 assert.ok(!/PublicSearchIcon|data-public-search-icon/.test(text));
}
const choice=read('src/components/PublicSelectionControls.tsx');
assert.ok(choice.includes('role="switch"') && choice.includes('aria-checked={ checked }') && choice.includes('aria-pressed={ option.key === value }'));
assert.ok(read('src/components/VayuLokMapLayerControl.tsx').includes('<PublicSwitch checked={ active }'));
assert.ok(read('src/components/VayuLokReferenceTimeline.tsx').includes('<PublicSegmentedControl'));
const blog=read('src/components/BlogIndexView.tsx');
assert.ok(blog.includes('href={ href } prefetch={ false } data-public-choice="pill"') && blog.includes('aria-current="page"'));
const css=read('src/styles/public-interactions.css');
assert.match(read('src/styles/tokens.css'),/--public-search-field-radius:\s*0px\s*;/,'Shared search inputs have square corners');
assert.ok(css.includes('--public-hover-radius: var(--public-search-field-radius)'),'Search focus and hover share input-specific radius');
assert.match(css,/\[data-public-search-field\]\s*\{[^}]*background-color: var\(--public-search-field-surface\);[^}]*border-block-end: 2px solid var\(--public-search-underline\)/,'Unified container owns the single surface and underline');
assert.match(read('src/styles/tokens.css'),/--public-search-focus-underline:\s*var\(--color-grey-500\)\s*;/,'Focus aliases existing neutral grey');
assert.match(css,/\[data-public-search-field\]:focus-within\s*\{[^}]*border-block-end-color: var\(--public-search-focus-underline\)/,'Shared focus uses neutral grey');
assert.match(css,/\[data-public-search-field\] > input\[type="search"\]:focus::placeholder,\s*\[data-public-picker-search\] > input:focus::placeholder\s*\{\s*opacity: 0;\s*\}/,'Only the focused visual placeholder is hidden');
assert.match(css,/\[data-public-picker-search\]:focus-within\s*\{border-bottom-color:var\(--public-search-focus-underline\)\}/,'Picker focus shares neutral grey');
for(const path of ['src/components/PublicSearchDropdown.tsx','src/components/SupportWidget.tsx','src/pages/auth.tsx'])assert.ok(read(path).includes('border-bottom-color:var(--public-search-focus-underline)'),path+' shares neutral focus');
assert.ok(css.includes('--public-search-underline: transparent;') && css.includes('--public-search-focus-shadow: none;'),'Input does not draw a second underline');
assert.ok(css.includes('button.voice-search-mic[aria-pressed="true"]') && css.includes('.voice-search-status.is-active'),'Actual voice state remains visible');
assert.match(read('src/styles/tokens.css'),/--public-search-field-surface:\s*#f2f9de\s*;/,'Selected December 4 light-lime surface');
assert.match(css,/\[data-public-search-field\] > button\.voice-search-mic\s*\{\s*border-inline-start: 0;\s*\}/,'No accessory divider in the selected search design');
assert.ok(!css.includes('border-inline-start: 1px solid var(--public-hairline)'),'Keep the light-lime search surface continuous');
const mic=read('src/components/VoiceSearchMic.tsx');
assert.ok(mic.includes('listening || starting') && mic.includes('<rect className="voice-search-mic-glyph"') && mic.includes("' is-active'"),'Actual voice lifecycle owns the stop icon and status');
assert.ok(read('src/styles/public-button-theme.css').includes(':not(:where([data-public-search-field] > *))'),'Legacy accessory radius does not override unified controls');
assert.ok(!/public-search-icon|public-field-icon-top/.test(css),'Remove the magnifier and its reserved padding');
assert.ok(css.includes('-webkit-appearance: none;') && css.includes('appearance: none;'),'Suppress browser-native pill search styling');
assert.match(css,/\[data-public-picker-search\]\s*\{[^}]*border-radius:var\(--public-search-field-radius\)/,'Picker search stays square without changing panel corners');
assert.match(css,/\[data-public-picker-search\] > button\.public-search-clear\s*\{[^}]*border-radius: var\(--public-search-field-radius\)/,'Picker clear action stays square');
assert.ok(read('src/styles/public-button-theme.css').includes('--public-search-radius: var(--public-search-field-radius);'),'No separate legacy search radius');
assert.ok(!/search[^\n]*radius[^\n]*'999px'|geometry\.radius, '999px'/.test(read('scripts/verify_public_browser.mjs')+'\n'+read('scripts/verify_public_button_theme.mjs')),'Browser acceptance must not require the retired pill radius');
for(const token of ['--public-picker-radius','--public-picker-option-height','--public-picker-panel-shadow','--public-choice-radius','--public-control-surface']) assert.ok(css.includes(token),token);
assert.ok(css.includes('forced-colors:active') && css.includes('.public-switch:focus-visible'));
// Protect the base layout (not just responsive column overrides) and the
// shared logical padding from higher-specificity component-local rules.
const timeline=read('src/components/VayuLokReferenceTimeline.tsx');
assert.match(timeline,/\.nc-v13-forecast-layout\{display:grid;grid-template-columns:minmax\(0,\.82fr\) minmax\(0,2\.55fr\);align-items:stretch;gap:12px;min-width:0\}/);
assert.match(timeline,/@media\(max-width:640px\)\{[^{}]*\.nc-v13-forecast-layout[^{}]*\{grid-template-columns:minmax\(0,1fr\)/);
const climate=read('src/components/VayuLokLive.tsx');
assert.match(climate,/\.vl-live-search-field input\{[^}]*padding-inline:10px var\(--public-search-end-padding,44px\)/);
assert.match(climate,/\.vl-live-connected-workspace\[data-v13-mode\] \.vl-live-search-field input\[type=search\]\{[^}]*padding-inline:10px 10px/);
assert.match(read('src/components/VayuLokCompare.tsx'),/\.nc-compare-search-field input\[type=search\]\{[^}]*padding-inline:10px 10px/);
assert.match(css,/\[data-public-picker-search\]\s*\{[^}]*background:var\(--public-search-field-surface\)/,'All public picker searches share the approved tint');
const publicSelect=read('src/components/ui/Select.tsx');
assert.ok(publicSelect.includes('className="public-select-search" data-public-picker-search=""'),'Checkout selector opts into shared search');
assert.ok(!/className="public-select-search"[^>]*>\s*<svg/.test(publicSelect),'No leading magnifier in public Select');
assert.ok(read('src/pages/auth.tsx').includes('className="country-search" data-public-picker-search=""'),'Country search shares picker shell');
assert.ok(climate.includes('className="vl-live-utility-search" data-public-search-field="standard"'),'Optional route uses shared search');
assert.ok(publicSelect.includes('No matching items') && publicSelect.includes('public-select-count') && publicSelect.includes('aria-activedescendant'),'Preserve real result, empty and keyboard states');
assert.ok(!climate.includes('.vl-live-world-search input::placeholder{color:var(--public-muted);font-weight:var(--public-body-weight);opacity:1}'),'World time must not override focused placeholder');
console.log('Shared public controls contract passed.');
