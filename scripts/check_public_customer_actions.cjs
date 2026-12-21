const { has } = require('./lib/source_match.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const file = path.join(root,'src/lib/orderActionRoute.ts');
const code = require('esbuild').buildSync({entryPoints:[file],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'}).outputFiles[0].text;
const mod = new Module(file,module);
mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(code,file);
const {requestHref,parseRequestSelection,requestSignInHref,needsOrder}=mod.exports;
for (const action of ['subscribe','customer-information','leave-review']) {
  const href=requestHref({action});
  assert.equal(href,'/orders/request/#action='+action);
  assert.deepEqual(parseRequestSelection(new URL(href,'https://wecare.digital').hash),{action});
  assert.equal(needsOrder(action),false);
  assert.equal(requestSignInHref({action}),'/auth?return=/orders/#action='+action);
  assert.deepEqual(parseRequestSelection('#action='+action+'&order=WD-ORD-ABC23456'),{action,order:'WD-ORD-ABC23456'});
  for(const extra of ['&order=../other','&invoice=abc','&ref=abc','&action=subscribe','&phone=123','&return=https://example.com'])assert.equal(parseRequestSelection('#action='+action+extra),null);
}
const share=read('src/components/PublicShare.tsx');
assert.ok(has(share, "href={ whatsappServiceLink( 'subscribe' ) || whatsappKeywordLink( 'Subscribe' ) }")&&!share.includes('quickSend')&&!share.includes('stashCustomerMenuAction'),'Stay connected Subscribe opens the approved WhatsApp chat without sending');
assert.ok(has(share, "href={ requestHref( { action: 'leave-review' } ) }") && has(share, 'aria-label="Review"') && share.indexOf('data-public-dock-action="subscribe"') < share.indexOf('data-public-dock-action="review"') && share.indexOf('data-public-dock-action="review"') < share.indexOf('data-public-dock-action="share"') && has(share, 'm354-287 126-76 126 77-33-144 111-96-146-13-58-136-58 135-146 13 111 97-33 143ZM233-120l65-281L80-590l288-25 112-265 112 265 288 25-218 189 65 281-247-149-247 149Zm247-350Z'), 'Review uses the existing form, correct order and exact Material Symbols star SVG');
assert.ok(has(share, 'border:0;border-radius:8px;background:var(--public-form-active-surface);color:var(--public-forest-ink)')&&has(share, 'className="ps-tip-slot"')&&has(share, ".ps-tip[data-visible='true']{visibility:visible}")&&has(share, 'openMenu ? null : hoveredAction || focusedAction')&&has(share, 'hidden={ Boolean( openMenu ) }'),'Pale lime bottom tooltip suppressed when a menu opens');
const actions=read('src/components/orders/CustomerAccountActions.tsx');
assert.ok(!has(actions, "requestHref( { action: 'subscribe' } )")&&has(actions, "requestHref( { action: 'customer-information' } )")&&has(actions, "active === 'customer-information'")&&!actions.includes('fetch(')&&!actions.includes('onClick='),'Customer actions select only');
assert.ok(has(actions, 'min-height:44px')&&has(actions, 'outline:2px solid var(--public-control-focus)')&&has(actions, 'forced-colors:active'),'Accessible account navigation');
const orders=read('src/components/orders/OrdersPage.tsx');
const request=read('src/pages/orders/request.tsx');
assert.ok(has(orders, '<CustomerAccountActions />')&&has(request, '<CustomerAccountActions active={ selection?.action } />'),'Both authenticated pages expose account actions');
assert.ok(request.indexOf('if ( !resolved ) return')<request.indexOf('<CustomerAccountActions active='),'No private actions before session resolution');
assert.ok(has(request, 'requestSignInHref( selection )')&&has(request, "if ( !session )"),'Existing session and return gates retained');
const form=read('src/components/orders/OrderServiceForm.tsx');
assert.ok(has(form, "action === 'customer-information'")&&has(form, "<CustomerInformationForm token={ token }")&&has(form, "Authorization: 'Bearer ' + token")&&has(form, "body: '{}'")&&has(form, "onReady={ () => setState( 'saved' ) }"),'Reuse authenticated profile form and explicit server-confirmed save');
// The website profile remains editable and never starts a subscription payment.
assert.ok(has(form,'<CheckoutProfile accessToken={ token } mode="create" initial={ profile }') &&
  !form.includes('/checkout/?subscribe=1') && !form.includes('paidSubscribe') &&
  has(form,'Verified WhatsApp number (read-only)'),
  'Customer information retains read-only identity and explicit save without Subscribe payment');
for (const p of ['src/lib/publicNavigation.ts','src/components/orders/OrderActionsMenu.tsx','src/components/orders/CustomerAccountActions.tsx']) {
  const source=read(p);
  assert.ok(!/label:\s*['"]Subscribe['"]|aria-label="Subscribe"|action:\s*['"]subscribe['"]/.test(source),p+': Subscribe only belongs in Stay connected');
}
assert.ok(!read('src/lib/navigationSearch.ts').includes('Subscribe:'));
assert.ok(!read('src/content/shopCardCopy.ts').includes('/orders/#service=subscribe'));
assert.equal((share.match(/aria-label="Subscribe"/g)||[]).length,1, 'Exactly one accessible Subscribe control');
assert.ok(!read('src/lib/catalogueDisplaySku.ts').includes('/orders/#service=subscribe'));
assert.ok(!form.includes('sendProfileUpdate'),'Opening profile does not initiate WhatsApp message');
console.log('Public customer account navigation, tooltip and auth contracts passed.');
