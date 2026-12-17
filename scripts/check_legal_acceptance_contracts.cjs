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
assert.ok(has(cart, "'LEGAL_ACCEPTANCE_REQUIRED'") && has(cart, '<LegalAcceptanceStep'), 'Cart opens the acceptance step on refusal');
const acceptance = read('src/components/LegalAcceptanceStep.tsx');
assert.doesNotMatch(acceptance, /PrivacyNotice|data-legal-privacy-notice/, 'Do not render a standalone privacy notice');
assert.ok(has(acceptance, 'LEGAL_DOCUMENTS.terms.href') && has(acceptance, 'LEGAL_DOCUMENTS.privacy.href'), 'Retain both document links in the actual acceptance step');
assert.doesNotMatch(acceptance, /Agreeing to the Terms is your consent to the contract/, 'No duplicate legal explanation');
assert.doesNotMatch(read('src/pages/contact.tsx'), /For questions, changes, documents, and follow-ups\./, 'No unsolicited Contact subtitle');
assert.match(acceptance, /const checked = termsAccepted && privacyAcknowledged;/, 'Separate Terms agreement and Privacy acknowledgement must both be selected');
assert.match(acceptance, /if \( !checked \|\| busy \|\| stale \) return;/, 'Acceptance request must follow both current-version confirmations');
assert.match(acceptance, /result.kind === 'stale'[\s\S]*?setTermsAccepted\( false \); setPrivacyAcknowledged\( false \);[\s\S]*?setStale\( true \)/, 'Stale document versions clear both confirmations');
assert.match(acceptance, /onClick=\{ stale \? \(\) => window.location.reload\(\) : submit \}/, 'Stale acceptance can only refresh after an explicit action');
assert.match(cart, /onProfileRequired=\{ \(\) => \{[\s\S]*?setShowProfile\( true \)/, 'Profile refusal returns to the existing owned profile editor');
assert.match(acceptance, /I agree to the </, 'Terms agreement is explicit');
assert.match(acceptance, /I acknowledge the </, 'Privacy acknowledgement is distinct from consent');
assert.doesNotMatch(acceptance, /not consent to optional|PrivacyNotice|CHECKOUT_LEGAL_STEPS/, 'No added legal explanatory wording');
assert.doesNotMatch(acceptance, /Review Terms and Privacy|then confirm to continue|I agree to the Terms\.|I acknowledge the Privacy Policy\./, 'No removed acceptance wording returns');
for (const surface of ['src/pages/auth.tsx', 'src/components/public/AuthCustomerProfileReview.tsx', 'src/components/public/AppointmentPlanner.tsx', 'src/components/cart/CartPage.tsx', 'src/components/orders/WebsiteNonpaymentJourney.tsx']) {
  assert.doesNotMatch(read(surface), /PrivacyNotice|data-legal-privacy-notice|We use these details/, 'No added privacy-notice paragraph: ' + surface);
}
// Until independent advertising consent and route-isolation acceptance exist, the
// OpenAI Pixel must not appear in any exported document, even when a Pixel ID is configured.
// The prior Pixel-only report-only CSP allowances must also remain absent.
const documentSource = read('src/pages/_document.tsx');
assert.doesNotMatch(documentSource, /\boaiq\b|bzrcdn\.openai\.com|NEXT_PUBLIC_OPENAI_PIXEL_ID/, 'OpenAI Pixel must fail closed pending verified consent');
assert.doesNotMatch(read('customHttp.yml'), /bzrcdn\.openai\.com|https:\/\/\*\.openai\.com/, 'Remove the Pixel-only CSP allowances while disabled');
console.log('Legal acceptance, Orders view gate and Pixel privacy contracts passed.');
