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
const sharedSwitch=read('src/components/ui/Switch.tsx');
assert.ok(sharedSwitch.includes('role="switch"') && sharedSwitch.includes('aria-checked={ checked }') && choice.includes('aria-pressed={ option.key === value }'));
assert.ok(!/role="switch"/.test(choice),'One switch implementation, in ui/Switch');
assert.ok(read('src/components/VayuLokMapLayerControl.tsx').includes('<Switch checked={ active }'));
assert.ok(read('src/components/VayuLokReferenceTimeline.tsx').includes('<PublicSegmentedControl'));
const blog=read('src/components/BlogIndexView.tsx');
assert.ok(blog.includes('href={ href } prefetch={ false } data-public-choice="segment"') && blog.includes('aria-current="page"'));
const css=read('src/styles/public-interactions.css');
const tokens=read('src/styles/tokens.css');
require('./check_unified_search_skin.cjs');
assert.match(tokens,/--public-search-shell-radius:\s*13px\s*;/,'Surrounding picker panel geometry unchanged');
assert.match(tokens,/--public-search-field-radius:\s*10px\s*;/,'Shared search corners');
assert.match(tokens,/--public-search-shell-top:\s*3px\s*;/,'Surrounding picker panel top edge unchanged');
assert.match(css,/\[data-public-search-field\] > input\[type="search"\]:focus-visible,\s*\[data-public-picker-search\] > input:focus-visible\s*\{[^}]*outline:0 none!important;[^}]*box-shadow:none!important;[^}]*background-size:var\(--public-search-focus-length\) 2px/,'Short contrasting inner keyboard focus');
// Keep the existing idle perimeter, active lime and contrasting inner focus.
// Do not add a second dark ring around the active shell.
for(const selector of [/\[data-public-search-field\]:focus-within\s*\{([^{}]*)\}/,/\[data-public-picker-search\]:focus-within\s*\{([^{}]*)\}/]){
 const block=css.match(selector)?.[1];
 assert.ok(block&&/outline:0 none/.test(block)&&/border-color:var\(--public-brand-lime\)/.test(block),'Lime active perimeter without dark outer ring');
}
assert.match(tokens,/--public-control-boundary:\s*#6f8440\s*;/);
assert.match(tokens,/--public-control-focus:\s*#637b39\s*;/);
// Preserve measurable non-text contrast on all approved public control surfaces.
const luminance = hex => { const rgb = hex.match(/../g).map(c => parseInt(c,16)/255).map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4); return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]; };
for (const ink of ['6f8440','637b39']) for (const surface of ['ffffff','f3f9e0','ebf5d2','d1f470']) assert.ok((luminance(surface)+.05)/(luminance(ink)+.05)>=3, 'Control boundary and focus retain 3:1 contrast');
assert.match(css,/\[data-public-search-field\] > input\[type="search"\]:focus\s*\{[^}]*caret-color:var\(--public-brand-green\)/,'Visible forest typing caret');
assert.match(css,/\[data-public-picker-search\] > input:focus\s*\{[^}]*caret-color:var\(--public-brand-green\)/,'Visible picker caret');
assert.match(css,/@media\s*\(forced-colors:active\)\s*\{[\s\S]*?\[data-public-search-field\]:focus-within,\[data-public-picker-search\]:focus-within,[\s\S]*?outline:2px solid Highlight\s*!important;\s*outline-offset:-2px\s*!important/,'System focus wins competing zero-outline resets in forced colours');
assert.match(css,/\[data-public-search-field\] > input\[type="search"\]:focus::placeholder,\s*\[data-public-picker-search\] > input:focus::placeholder\s*\{\s*opacity: 0;\s*\}/,'Only the focused visual placeholder is hidden');
assert.ok(css.includes('--public-search-underline: transparent;') && css.includes('--public-search-focus-shadow: none;'),'No duplicate input underline');
assert.match(tokens,/--public-search-field-surface:\s*#f3f9e0\s*;/,'Approved pale lime resting tint');
assert.match(css,/\[data-public-search-field\] > button\.voice-search-mic\s*\{[^}]*border-inline-start: 0;[^}]*border-radius:var\(--public-search-mic-radius\);[^}]*background-color:var\(--public-brand-lime\)/,'No accessory divider, rounded lime microphone');
assert.ok(css.includes('button.voice-search-mic[aria-pressed="true"]') && css.includes('.voice-search-status.is-active'),'Real voice state remains visible');
const mic=read('src/components/VoiceSearchMic.tsx');
assert.ok(mic.includes('listening || starting') && mic.includes('<rect className="voice-search-mic-glyph"') && mic.includes("' is-active'"),'Actual voice lifecycle owns stop icon and status');
assert.ok(read('src/styles/public-button-theme.css').includes(':not(:where([data-public-search-field] > *))'),'Legacy accessory radius does not override unified controls');
assert.ok(!/public-search-icon|public-field-icon-top/.test(css),'No magnifier or reserved padding');
assert.match(css,/-webkit-appearance:\s*none;/);
assert.match(css,/\[data-public-picker-search\]\s*\{[^}]*border-radius:var\(--public-search-field-radius\)[^}]*box-shadow:none/,'Flat picker search');
const menu=read('src/components/Header.tsx');
assert.ok(menu.includes('data-public-search-results=""') && menu.includes('className="nav-content" ref={ menuContentRef }'),'Navigation results stay within the same menu panel and its native scroll body');
assert.ok(menu.includes('className="nav-search-header"') && menu.includes('className="nav-search-field" data-public-search-field="compact"'),'One shared search skin in the stationary menu header');
assert.match(menu,/\.nav-search-header\{[^}]*flex:0 0 auto/,'Search stays above the scrolling body');
assert.match(menu,/\.nav-content\{[^}]*overflow-y:auto/,'Menu content scrolls independently of the search');
assert.match(menu,/\.nav-search\{[^}]*border:0;[^}]*border-radius:var\(--public-search-field-radius\)/,'No local input underline or alternate search radius');
assert.doesNotMatch(menu,/\.nav-search(?:\:focus-visible)?\{[^}]*border-bottom/,'Menu must not override the unified active perimeter');
assert.ok(menu.includes('className="nav-products-more-label">More products') && menu.includes('className="nav-products-more-glyph"') && menu.includes('viewBox={ ROW_CHEVRON_VIEW_BOX }'),'Approved labelled continuation retains its original SVG');
assert.ok(menu.includes('className="nav-products-more"\n                                        data-wc-action="secondary"')&&menu.includes('className="nav-products-more-glyph" data-wc-action-glyph=""'),'More products uses V6 secondary action and shared circular glyph');
assert.match(menu,/\.nav-products-more\{width:100%\}/,'Continuation keeps full rail width; shared action owns the rest');
assert.match(menu,/\.nav-products-cue-row\.is-hidden\{display:none\}/,'No empty continuation row on any device');
assert.ok(read('src/styles/public-button-theme.css').includes('--public-search-radius: var(--public-search-field-radius);'),'Shared accessory radius');
for(const token of ['--public-search-shell-radius','--public-picker-option-height','--public-picker-panel-shadow','--public-choice-radius','--public-control-surface']) assert.ok(css.includes(token),token);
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
assert.ok(/<SearchableLocationField\s*className="vl-live-utility-search"\s*size="standard"/.test(climate) && read('src/components/ui/SearchableLocationField.tsx').includes('data-public-search-field={ size }'),'Optional route uses shared search');
assert.ok(publicSelect.includes('No matching items') && publicSelect.includes('public-select-count') && publicSelect.includes('aria-activedescendant'),'Preserve real result, empty and keyboard states');
assert.ok(!climate.includes('.vl-live-world-search input::placeholder{color:var(--public-muted);font-weight:var(--public-body-weight);opacity:1}'),'World time must not override focused placeholder');
console.log('Shared public controls contract passed.');

// Legal search retains the actual clause index, not a second outer toggle or curved focus shadow.
const legalSearch=read('src/components/LegalDocument.tsx');
assert.match(legalSearch,/@media\(max-width:279px\)\s*\{\s*\.lgd-toc-search \.lgd-search-field > input\[type="search"\]\{flex:1 1 0;min-width:0\}/,'Prevent intermediate-width wrapping below the normal 280px fold layout');

assert.match(legalSearch,/@media\(max-width:239px\)\s*\{[\s\S]*?\.lgd-toc\{--lgd-toc-pad-inline:2px\}[\s\S]*?\.lgd-toc-search \.lgd-search-field > input\[type="search"\]\{flex:1 1 0;min-width:0;padding-inline:2px\}/,'Ultra-narrow legal search keeps full-size accessories and shrinks its input without changing regular widths');
assert.match(legalSearch,/margin-left:max\(-8px,calc\(var\(--safe-left,0px\) - var\(--public-safe-gutter-left\)\)\)/,'Legal reflow respects left safe area');
assert.match(legalSearch,/margin-right:max\(-8px,calc\(var\(--safe-right,0px\) - var\(--public-safe-gutter-right\)\)\)/,'Legal reflow respects right safe area');
assert.equal((legalSearch.match(/grid-template-columns:4\.75rem minmax\(0,1fr\)/g)||[]).length,2,'Long legal clause numbers fit desktop and mobile columns');
assert.match(read('src/pages/auth.tsx'),/\.phone-control>input,\.code-control\{[^}]*background-color:transparent/,'Auth input preserves shared focus background image');
assert.doesNotMatch(read('src/pages/auth.tsx'),/\.phone-control>input,\.code-control\{[^}]*\bbackground:transparent/,'Do not reset the shared authentication focus indicator');

assert.doesNotMatch(legalSearch,/<summary[^>]*className="lgd-toc-summary"/,"No top-level Contents/Show/Hide toggle");
assert.doesNotMatch(legalSearch,/<details className="lgd-contents"|tocRef\.current\.open/,"Legal index never depends on an outer disclosure");
assert.match(legalSearch,/\.lgd-search-field\s*>\s*input\[type="search"\]:focus-visible\s*\{[^}]*box-shadow:none!important;[^}]*background-size:24px 2px/,"Short straight legal search keyboard indicator");
assert.match(legalSearch,/@media\s*\(max-width:1099px\)\s*\{[^{}]*\.lgd-toc-list\s*\{[^}]*max-height:[^;]+;[^}]*overflow-y:auto/,"Legal list remains independently scrollable on narrow screens");

assert.ok(legalSearch.includes('aria-controls={ indexId }') && legalSearch.includes('onClick={ openIndex }'),'Floating shortcut opens the one real index');
assert.match(legalSearch,/\.lgd-return-to-contents\s*\{[^}]*position:fixed;/,'Floating contents control stays fixed on all widths');
assert.match(legalSearch,/<IconButton[^>]*className="lgd-return-to-contents"|className="lgd-return-to-contents"[^>]*[\s\S]{0,400}data-wc-action="icon"/,'Floating contents control is a V6 icon action (circular lime surface from the shared theme)');
assert.match(legalSearch,/<IconButton icon="close" appearance="public" className="lgd-close-panel"/,'Contents dialog close is the shared IconButton');
assert.match(legalSearch,/\.lgd-toc-link,\.lgd-toc-group-summary\s*\{[^}]*min-height:var\(--public-picker-option-height\)/,'Index uses the language-picker row height');

assert.doesNotMatch(legalSearch, /<h2>Index<\/h2>|\{ sections\.length \} clauses|aria-label="(?:Find a legal clause|Legal clause index|Matching clauses|Open legal section search)"/, 'No internal terminology in contents controls');
assert.ok(legalSearch.includes('aria-label="Search this page"') && /(?:aria-label|ariaLabel)="Open page contents"/.test(legalSearch), 'Plain-language accessible controls');

assert.ok(legalSearch.includes('createPortal( contents, dialogEl )') && legalSearch.includes('dialog.showModal()') && legalSearch.includes('onCancel='), 'One contents list in a native modal with dismissal');
assert.match(legalSearch,/\.lgd-contents-dialog\[open\][^}]*position:fixed/, 'Floating contents dialog');
assert.ok(legalSearch.includes('SearchMatchText') && legalSearch.includes('closePanel( false )'), 'Search emphasis and direct navigation');

assert.ok(blog.includes('data-public-choice-group="segments"'), 'Blog categories use V8 segments with real links');
assert.ok(read('src/components/ProductBlogPanel.tsx').includes('<PublicSegmentedControl appearance="segments"'), 'Anew uses shared V8 selection');
assert.ok(read('src/components/ElsewhereTravelAssistant.tsx').includes('data-public-choice-group="pills" role="group"'), 'Travel preferences share functional choice styling');

{
  const pushSource=read('src/components/workspace/channels/Push.tsx');
  assert.ok(pushSource.includes('<PublicSegmentedControl appearance="segments" label="Platform" value={ pushPlatform } onChange={ setPushPlatform }') && pushSource.includes('<PublicSegmentedControl appearance="segments" label="Target" value={ pushTarget } onChange={ setPushTarget }'),'Push platform and audience share V8 selection semantics');
  assert.ok(!pushSource.includes('push-plat-btn'),'No local push selection paint');
}
