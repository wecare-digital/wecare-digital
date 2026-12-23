'use strict';
const { has } = require('./lib/source_match.cjs');
// Source contract: Orders viewing needs a verified session only; checkout needs recorded,
// versioned Terms/Privacy acceptance; identity never comes from the request body.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = file => fs.readFileSync(file, 'utf8');

const menu = read('src/lib/customerMenuDestination.ts');
const viewOnlyAt = menu.indexOf('if ( ordersViewOnly( destination ) )');
assert.ok(viewOnlyAt > 0, 'Orders viewing bypasses profile completeness');
assert.ok(viewOnlyAt < menu.indexOf('checkoutDetailsComplete( profile )'), 'View-only branch precedes the completeness check');
assert.ok(menu.indexOf("if ( !session || controller.signal.aborted ) return signIn;") < viewOnlyAt, 'Verified session is still required');
assert.match(menu, /!parseRequestSelection\( url\.hash \)/, 'Request actions (appointment, Vault) keep the completeness gate');
assert.match(menu, /path === '\/orders' \|\| path === '\/orders\/request' \|\| path === '\/checkout'/, 'Auth stays required for Orders, Request and Checkout');

const checkout = read('amplify/functions/ecommerce/checkout/handler.py');
const prepare = checkout.slice(checkout.indexOf('def _website_prepare'));
assert.ok(prepare.indexOf('PROFILE_REQUIRED') < prepare.indexOf('_legal_accepted('), 'Legal gate follows customer information');
assert.ok(prepare.indexOf('_legal_accepted(') < prepare.indexOf('ATTRIBUTION, read once'), 'Legal gate precedes pricing and writes');
assert.match(checkout, /def _legal_accepted[\s\S]*?ConsistentRead=True/, 'Gate re-reads the contact consistently');
const gated = (checkout.match(/_legal_accepted\(identity, /g) || []).length;
assert.doesNotMatch(checkout, /website-nonpayment-submit":\s*\n?\s*if not _legal_accepted\(identity/, 'Post-order non-payment services are not legally gated');
assert.ok(gated >= 5, 'Prepare, F003 payment, F004 prepare/start and generic create all apply the gate');

const profile = read('amplify/functions/auth/customer-profile/handler.py');
assert.ok(/def _legal_acceptance/.test(profile) && /customer_id=identity_session\.customer_id/.test(profile), 'Identity comes from the verified session');
assert.ok(!/body\.get\("customerId"\)/.test(profile), 'No identity read from the body');

const cart = read('src/components/cart/CartPage.tsx');
assert.ok(has(cart, "'LEGAL_ACCEPTANCE_REQUIRED'") && has(cart, "const recorded = await recordLegalAcceptance( session.accessToken, 'pay-click' );"), 'Cart records acceptance through the shared action on refusal');
assert.ok(has(cart, "if ( recorded.kind === 'ok' && recorded.accepted )\n          outcome = await postPrepare( session, lineItems, expectedTotalPaise, quoteFor );"), 'Cart re-posts prepare once only after a recorded acceptance');
assert.ok(has(cart, 'By paying, you agree to the <a href={ LEGAL_DOCUMENTS.terms.href }>') && has(cart, '<a href={ LEGAL_DOCUMENTS.privacy.href }>'), 'Checkout states Terms and Privacy beside the pay action');
// Every other gated payment entry (Drop Docs, paid request services) states the same line and
// records acceptance only after the server's refusal on the customer's explicit Checkout click.
const legalLine = read('src/components/cart/CheckoutLegalLine.tsx');
assert.ok(has(legalLine, 'By paying, you agree to the <a href={ LEGAL_DOCUMENTS.terms.href }>') && has(legalLine, '<a href={ LEGAL_DOCUMENTS.privacy.href }>'), 'Shared pay line names both documents');
const dropDocs = read('src/components/orders/DropDocsUploadJourney.tsx');
const requestForm = read('src/components/orders/SubmitRequestForm.tsx');
const requestJourney = read('src/components/orders/SubmitRequestJourney.tsx');
assert.ok(has(dropDocs, '<CheckoutLegalLine') && has(requestForm, '<CheckoutLegalLine'), 'Drop Docs and paid request services show the line beside Checkout');
for (const [name, source] of [['Drop Docs', dropDocs], ['Paid requests', requestJourney]])
  assert.ok(has(source, "'LEGAL_ACCEPTANCE_REQUIRED'") && has(source, 'recordLegalAcceptance('), name + ' records acceptance only after the server refusal');
assert.doesNotMatch(dropDocs + requestJourney, /readLegalAcceptance|recordLegalAcceptance\( [a-zA-Z.]+ \);\s*\n\s*useEffect/, 'No acceptance is recorded on load');
// There is no standalone Terms step: acceptance is recorded only by the pay click, after the
// server's refusal, on every paid journey. The unreachable LegalAcceptanceStep is gone.
assert.ok(!fs.existsSync('src/components/LegalAcceptanceStep.tsx'), 'Standalone LegalAcceptanceStep is removed');
const application = read('src/components/orders/RequestApplication.tsx');
assert.ok(has(requestForm, '<CheckoutLegalLine') && has(application, '<CheckoutLegalLine'), 'Paid requests and Request application show the line beside pay');
assert.ok(has(cart, 'By paying, you agree to the'), 'Cart states the line beside Checkout');
const payJourneys = [['Cart', cart, /recordLegalAcceptance\( session\.accessToken, 'pay-click' \)/], ['Drop Docs', dropDocs, /recordLegalAcceptance\( token, 'pay-click' \)/],
  ['Paid requests', requestJourney, /recordLegalAcceptance\( accessToken, 'pay-click' \)/], ['Request application', application, /recordLegalAcceptance\(token, 'pay-click'\)/]];
for (const [name, source, call] of payJourneys) {
  assert.ok(has(source, 'LEGAL_ACCEPTANCE_REQUIRED'), name + ' handles the legal refusal');
  assert.equal((source.match(/recordLegalAcceptance\(/g) || []).length, 1, name + ' has exactly one record call site (no loop)');
  assert.match(source, call, name + ' records with acceptanceMethod pay-click');
  // Page load is never acceptance: the only record call sits directly under the server's
  // LEGAL_ACCEPTANCE_REQUIRED refusal of a pay action, and no journey reads status on load.
  assert.match(source, /if \(.*LEGAL_ACCEPTANCE_REQUIRED.*\)\s*\{?\s*\n\s*\{?\s*\n?\s*const recorded = await recordLegalAcceptance\(/, name + ' records only inside the server refusal branch');
  assert.doesNotMatch(source, /readLegalAcceptance/, name + ' never reads or records acceptance on load');
}
assert.match(application, /recordLegalAcceptance\(token, 'pay-click'\);[\s\S]*?recorded\.kind === 'ok' && recorded\.accepted\) result = await send\(\);[\s\S]*?Nothing was charged/, 'Request application re-posts once after a recorded acceptance and otherwise says nothing was charged');
assert.doesNotMatch(application, /while \(|for \(.*recordLegalAcceptance/, 'Request application never loops the record call');
assert.match(read('src/lib/legalAcceptance.ts'), /SEND_ACCEPTANCE_METHOD = (false|true);/, 'acceptanceMethod is behind one flippable constant');
// Nothing preselects consent.
for (const file of ['src/components/cart/CheckoutLegalLine.tsx', 'src/components/cart/CartPage.tsx', 'src/components/orders/DropDocsUploadJourney.tsx', 'src/components/orders/SubmitRequestJourney.tsx', 'src/components/orders/SubmitRequestForm.tsx', 'src/components/orders/RequestApplication.tsx'])
  assert.doesNotMatch(read(file), /defaultChecked|checked=\{ ?true ?\}|termsAccepted|privacyAcknowledged/, file + ': no preselected legal consent');
assert.doesNotMatch(read('src/pages/contact.tsx'), /For questions, changes, documents, and follow-ups\./, 'No unsolicited Contact subtitle');
assert.ok(has(cart, "else if ( recorded.kind === 'profile-required' ) outcome = { kind: 'PROFILE_REQUIRED' };"), 'Profile refusal returns to the existing owned profile editor');
for (const surface of ['src/pages/auth.tsx', 'src/components/public/AuthCustomerProfileReview.tsx', 'src/components/cart/CartPage.tsx']) {
  assert.doesNotMatch(read(surface), /PrivacyNotice|data-legal-privacy-notice|We use these details/, 'No added privacy-notice paragraph: ' + surface);
}
// OpenAI Pixel re-enabled on owner decision (overrides #3443). It must stay on tracked routes only,
// with debug off, and no Conversions API key may reach browser code.
const documentSource = read('src/pages/_document.tsx');
// The pixels now load from lib/consent.ts only after the visitor accepts (scripts/check_consent_gated_pixels.mjs).
const consentSource = read('src/lib/consent.ts');
assert.match(consentSource, /UNTRACKED_ROUTE_PREFIXES = \[ '\/workspace', '\/ws', '\/auth', '\/vault' \]/, 'Untracked route list keeps workspace, ws, auth, vault');
assert.match(documentSource, /isUntrackedRoute\( __NEXT_DATA__\.page \)/, 'Document still decides tracking per route');
assert.match(consentSource, /isUntrackedRoute\( window\.location\.pathname[^\n]*\) \) return;/, 'Pixels never load on untracked routes');
assert.match(consentSource, /oaiq\( 'init', \{ pixelId: OPENAI_PIXEL_ID, debug: false \} \)/, 'OpenAI Pixel debug is false');
assert.doesNotMatch(consentSource, /\bsk-[A-Za-z0-9_-]{8,}/, 'No Conversions API key in browser code');
assert.doesNotMatch(documentSource, /\bsk-[A-Za-z0-9_-]{8,}/, 'No Conversions API key in browser code');
console.log('Legal acceptance, Orders view gate and Pixel privacy contracts passed.');
