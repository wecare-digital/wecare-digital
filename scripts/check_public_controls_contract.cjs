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
assert.ok(!/public-search-icon|public-field-icon-top/.test(css),'Remove the magnifier and its reserved padding');
for(const token of ['--public-picker-radius','--public-picker-option-height','--public-picker-panel-shadow','--public-choice-radius','--public-control-surface']) assert.ok(css.includes(token),token);
assert.ok(css.includes('forced-colors:active') && css.includes('.public-switch:focus-visible'));
console.log('Shared public controls contract passed.');
