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
const tokens=read('src/styles/tokens.css');
require('./check_unified_search_skin.cjs');
assert.match(tokens,/--public-search-shell-radius:\s*13px\s*;/,'Surrounding picker panel geometry unchanged');
assert.match(tokens,/--public-search-field-radius:\s*10px\s*;/,'Shared search corners');
assert.match(tokens,/--public-search-shell-top:\s*3px\s*;/,'Surrounding picker panel top edge unchanged');
assert.match(css,/\[data-public-search-field\] > input\[type="search"\]:focus-visible,\s*\[data-public-picker-search\] > input:focus-visible\s*\{[^}]*outline:0 none!important;[^}]*box-shadow:none!important;[^}]*background-size:var\(--public-search-focus-length\) 2px/,'Short contrasting inner keyboard focus without dark perimeter');
// Both approved declarations reset style and width. Keep this source contract
// strict about zero width and no visible outline, not one CSS spelling.
const zeroOutline=block=>{
 const declarations=block.replace(/\/\*[\s\S]*?\*\//g,'').split(';').map(s=>s.trim()).filter(Boolean);
 let style=null,width=null;
 for(const declaration of declarations){
  const m=declaration.match(/^(outline|outline-style|outline-width)\s*:\s*(.*)$/);
  if(!m)continue;
  const [,property,value]=m;
  if(property==='outline'){
   const tokens=value.split(/\s+/);
   style=tokens.includes('none')?'none':null;
   width=tokens.some(t=>/^(?:0|0px)$/.test(t))?'0':null;
  }else if(property==='outline-style')style=value==='none'?'none':null;
  else width=/^(?:0|0px)$/.test(value)?'0':null;
 }
 return style==='none'&&width==='0';
};
for(const [selector,label] of [
 [/\[data-public-search-field\]:focus-within\s*\{([^{}]*)\}/,'No dark perimeter while typing'],
 [/\[data-public-picker-search\]:focus-within\s*\{([^{}]*)\}/,'No dark picker perimeter while typing'],
]){
 const block=css.match(selector)?.[1];
 assert.ok(block&&zeroOutline(block),label+' (explicit zero width and no outline style)');
}
for(const valid of ['outline:none; outline-width:0;', 'outline:0 none;', 'outline: none 0px;', 'outline-style: none; outline-width:0px;']){
 assert.ok(zeroOutline(valid),'Accept equivalent explicit zero outline: '+valid);
}
for(const invalid of ['outline:none;', 'outline-width:0;', 'outline:2px solid Highlight;', 'outline:0 none; outline-width:3px;', 'outline:0 none; outline-style:solid;']){
 assert.ok(!zeroOutline(invalid),'Reject an incomplete or nonzero reset: '+invalid);
}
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
assert.match(menu,/\.nav-products-more\{[^}]*background:var\(--public-search-field-surface\)/,'Continuation uses the approved pale-lime surface');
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
assert.ok(climate.includes('className="vl-live-utility-search" data-public-search-field="standard"'),'Optional route uses shared search');
assert.ok(publicSelect.includes('No matching items') && publicSelect.includes('public-select-count') && publicSelect.includes('aria-activedescendant'),'Preserve real result, empty and keyboard states');
assert.ok(!climate.includes('.vl-live-world-search input::placeholder{color:var(--public-muted);font-weight:var(--public-body-weight);opacity:1}'),'World time must not override focused placeholder');
console.log('Shared public controls contract passed.');

// Legal search retains the actual clause index, not a second outer toggle or curved focus shadow.
const legalSearch=read('src/components/LegalDocument.tsx');
assert.doesNotMatch(legalSearch,/<summary[^>]*className="lgd-toc-summary"/,"No top-level Contents/Show/Hide toggle");
assert.doesNotMatch(legalSearch,/<details className="lgd-contents"|tocRef\.current\.open/,"Legal index never depends on an outer disclosure");
assert.match(legalSearch,/\.lgd-search-field\s*>\s*input\[type="search"\]:focus-visible\s*\{[^}]*box-shadow:none!important;[^}]*background-size:24px 2px/,"Short straight legal search keyboard indicator");
assert.match(legalSearch,/@media\s*\(max-width:1099px\)\s*\{[^{}]*\.lgd-toc-list\s*\{[^}]*max-height:[^;]+;[^}]*overflow-y:auto/,"Legal list remains independently scrollable on narrow screens");

assert.ok(legalSearch.includes('aria-controls={ indexId }') && legalSearch.includes('onClick={ openIndex }'),'Floating shortcut opens the one real index');
assert.match(legalSearch,/\.lgd-return-to-contents\s*\{[^}]*position:fixed;[^}]*background:var\(--public-brand-lime\);color:#484c50/,'Floating contents control uses lime background and contrasting neutral glyph on all widths');
assert.match(legalSearch,/\.lgd-toc-link,\.lgd-toc-group-summary\s*\{[^}]*min-height:var\(--public-picker-option-height\)/,'Index uses the language-picker row height');

assert.doesNotMatch(legalSearch, /<h2>Index<\/h2>|\{ sections\.length \} clauses|aria-label="(?:Find a legal clause|Legal clause index|Matching clauses|Open legal section search)"/, 'No internal terminology in contents controls');
assert.ok(legalSearch.includes('aria-label="Search this page"') && legalSearch.includes('aria-label="Open page contents"'), 'Plain-language accessible controls');

assert.ok(legalSearch.includes('createPortal( contents, dialogRef.current )') && legalSearch.includes('dialog.showModal()') && legalSearch.includes('onCancel='), 'One contents list in a native modal with dismissal');
assert.match(legalSearch,/\.lgd-contents-dialog\[open\][^}]*position:fixed/, 'Floating contents dialog');
assert.ok(legalSearch.includes('SearchMatchText') && legalSearch.includes('closePanel( false )'), 'Search emphasis and direct navigation');
