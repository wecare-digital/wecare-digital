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
assert.ok(has(cart, "'LEGAL_ACCEPTANCE_REQUIRED'") && has(cart, 'const recorded = await recordLegalAcceptance( session.accessToken );'), 'Cart records acceptance through the shared action on refusal');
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
const acceptance = read('src/components/LegalAcceptanceStep.tsx');
assert.doesNotMatch(acceptance, /PrivacyNotice|data-legal-privacy-notice/, 'Do not render a standalone privacy notice');
assert.ok(has(acceptance, 'LEGAL_DOCUMENTS.terms.href') && has(acceptance, 'LEGAL_DOCUMENTS.privacy.href'), 'Retain both document links in the actual acceptance step');
assert.doesNotMatch(acceptance, /Agreeing to the Terms is your consent to the contract/, 'No duplicate legal explanation');
assert.doesNotMatch(read('src/pages/contact.tsx'), /For questions, changes, documents, and follow-ups\./, 'No unsolicited Contact subtitle');
assert.match(acceptance, /const checked = termsAccepted && privacyAcknowledged;/, 'Separate Terms agreement and Privacy acknowledgement must both be selected');
assert.match(acceptance, /if \( !checked \|\| busy \|\| stale \) return;/, 'Acceptance request must follow both current-version confirmations');
assert.match(acceptance, /result.kind === 'stale'[\s\S]*?setTermsAccepted\( false \); setPrivacyAcknowledged\( false \);[\s\S]*?setStale\( true \)/, 'Stale document versions clear both confirmations');
assert.match(acceptance, /onClick=\{ stale \? \(\) => window.location.reload\(\) : submit \}/, 'Stale acceptance can only refresh after an explicit action');
assert.ok(has(cart, "else if ( recorded.kind === 'profile-required' ) outcome = { kind: 'PROFILE_REQUIRED' };"), 'Profile refusal returns to the existing owned profile editor');
assert.match(acceptance, /I agree to the </, 'Terms agreement is explicit');
assert.match(acceptance, /I acknowledge the </, 'Privacy acknowledgement is distinct from consent');
assert.doesNotMatch(acceptance, /not consent to optional|PrivacyNotice|CHECKOUT_LEGAL_STEPS/, 'No added legal explanatory wording');
assert.doesNotMatch(acceptance, /Review Terms and Privacy|then confirm to continue|I agree to the Terms\.|I acknowledge the Privacy Policy\./, 'No removed acceptance wording returns');
for (const surface of ['src/pages/auth.tsx', 'src/components/public/AuthCustomerProfileReview.tsx', 'src/components/public/AppointmentPlanner.tsx', 'src/components/cart/CartPage.tsx', 'src/components/orders/WebsiteNonpaymentJourney.tsx']) {
  assert.doesNotMatch(read(surface), /PrivacyNotice|data-legal-privacy-notice|We use these details/, 'No added privacy-notice paragraph: ' + surface);
}
// OpenAI Pixel re-enabled on owner decision (overrides #3443). It must stay on tracked routes only,
// with debug off, and no Conversions API key may reach browser code.
const documentSource = read('src/pages/_document.tsx');
assert.match(documentSource, /UNTRACKED_ROUTE_PREFIXES = \[ '\/workspace', '\/ws', '\/auth', '\/vault' \]/, 'Untracked route list keeps workspace, ws, auth, vault');
assert.match(documentSource, /const openaiPixelId = tracked \? OPENAI_PIXEL_ID : ''/, 'OpenAI Pixel id resolves only on tracked routes');
assert.match(documentSource, /\{ openaiPixelId \? \(\s*<script dangerouslySetInnerHTML=\{ \{ __html: openaiPixelBootstrap \} \} \/>/, 'OpenAI Pixel renders only when the route is tracked');
assert.match(documentSource, /oaiq\("init",\{pixelId:"\$\{OPENAI_PIXEL_ID\}",debug:false\}\)/, 'OpenAI Pixel debug is false');
assert.doesNotMatch(documentSource, /\bsk-[A-Za-z0-9_-]{8,}/, 'No Conversions API key in browser code');
console.log('Legal acceptance, Orders view gate and Pixel privacy contracts passed.');
