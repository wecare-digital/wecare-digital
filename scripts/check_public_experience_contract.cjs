const { has } = require('./lib/source_match.cjs');
// Source contracts for the two approved public masters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p, 'utf8');
const theme = read('src/styles/public-button-theme.css');
const forms = read('src/styles/public-commerce-foundation.css');
const scope = ':is(:root:has([data-public-auth-button-theme="active"]), [data-public-design-scope])';
const required = [
  [theme, scope],
  [theme, 'background: var(--public-action-fill); color: var(--public-brand-green);'],
  [theme, 'text-decoration: none;'],
  [theme, 'min-height: var(--public-form-control-height)'],
  [theme, '.osf-action, .gl-btn, .eta-action, [data-public-action], [data-public-state] > button'],
  [theme, 'box-shadow: none; transform: none;'],
  [forms, scope + ' [data-public-form-field]'],
  [forms, 'select[data-public-form-field]'],
  [forms, '--control-border-w: 0px;'],
  [forms, 'textarea[data-public-form-field]'],
  [forms, 'var(--public-form-textarea-height)'],
  [forms, 'var(--public-form-focus-width)'],
  [read('src/styles/tokens.css'), '--public-form-control-height: 54px;'],
  [read('src/styles/tokens.css'), '--public-form-textarea-height: 116px;'],
  [read('src/styles/tokens.css'), '--public-form-focus-width: 2px;'],
  [read('src/styles/tokens.css'), '--public-form-focus-color: var(--public-brand-lime);'],
  [read('src/styles/tokens.css'), '--public-form-focus-offset: calc(-1 * var(--public-form-focus-width));'],
  [forms, 'outline: var(--public-form-focus-width) solid var(--public-form-focus-color);'],
  [forms, 'outline-offset: var(--public-form-focus-offset);'],
  [read('src/pages/_app.tsx'), "data-public-auth-button-theme={ router.pathname === '/' ? undefined : 'active' }"],
  [read('src/pages/_app.tsx'), '<div className="public-action-tail" data-public-auth-button-theme='],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'border-bottom:2px solid var(--public-hairline)'],
  [forms, 'border:var(--public-outlined-stroke) solid var(--public-outlined-border);'],
  [forms, '--public-outlined-stroke:2px;'],
  [forms, 'background-size:24px 2px;'],
  [forms, 'border-color:var(--public-brand-lime);background-color:var(--public-form-active-surface);'],
  [read('src/styles/tokens.css'), '--public-outlined-field-height: 54px;'],
  [read('src/styles/tokens.css'), '--public-outlined-radius: 13px;'],
  [read('src/pages/auth.tsx'), 'className="public-outlined-field"'],
  [theme, '.wc-policy summary'],
  [read('src/components/CheckoutProfile.tsx'), 'placeholder="First name"'],
  [read('src/components/CheckoutProfile.tsx'), 'placeholder="Last name"'],
  [forms, 'background-color:var(--public-form-rest-surface);'],
  [forms, '--control-border-w:var(--public-outlined-stroke);'],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'unified-checkout-container public-auth-task-container'],
  [read('src/components/orders/OrderServiceFrame.tsx'), 'unified-checkout-container public-auth-task-container'],
  [forms, 'background: var(--public-task-field-surface);'],
  [forms, 'padding:0;\n  border:0; border-radius:0;\n  background:transparent; box-shadow:none;'],
  [read('src/components/cart/CartPage.tsx'), 'className="cart-sku"'],
  [read('src/components/RotatingHero.tsx'), 'font-size:var(--public-hero-size)'],
  [read('src/pages/index.tsx'), 'font-size:var(--public-hero-size)'],
  [read('src/components/mattercount/FormFields.tsx'), 'data-public-form-field=""'],
  [read('src/components/mattercount/MatterCountStyles.tsx'), 'var(--public-content-max)'],
  [read('src/components/mattercount/MatterCountStyles.tsx'), '@media print'],
  [read('src/components/mattercount/MatterCountStyles.tsx'), 'var(--public-body-size)'],
  [read('src/components/ElsewhereTravelAssistant.tsx'), '<textarea data-public-form-field=""'],
  [read('src/components/public/AppointmentPlanner.tsx'), 'data-public-action=""'],
  [read('src/components/workspace/platform/PublicDesignReference.tsx'), 'Submit Request form foundation'],
  [read('scripts/verify_public_design_reference.mjs'), "assert.equal(buttonStyle.background, 'rgb(209, 244, 112)')"],
  [read('scripts/verify_public_browser.mjs'), "protected Home action fill"],
  [read('scripts/verify_public_browser.mjs'), "protected Home action radius"],
  [read('src/components/public/ClosingBand.tsx'), 'border-radius:var(--public-cta-radius)'],
  [read('src/components/public/ClosingBand.tsx'), 'background:var(--public-brand-lime)'],
  [forms, '.sr-form select, .sr-form input[type="date"]'],
];
for (const [source, needle] of required) assert.ok(has(source, needle), 'Public experience contract: ' + needle);
assert.ok(!read('src/components/cart/CartPage.tsx').includes('<p className="cart-price"'), 'Cart rows must not repeat the price breakdown');
for (const name of ['EnergyCalculator','CbamPack','PermitTracker','Scope12Inventory']) {
  const source = read('src/components/mattercount/' + name + '.tsx');
  assert.ok(has(source, '<MatterCountStyles />') && !source.includes('<style jsx global>'), name + ' duplicated calculator stylesheet');
}
assert.ok(!forms.includes('Customer task forms share an opaque tint') && !forms.includes('Continuous checkout detail editor:'), 'No legacy per-route boxed field override');
assert.ok(!theme.split('/* Stay Connected dock')[0].includes('background: var(--public-brand-lime); }'), 'Retired bright browse button override; explicit dock role is independent');
assert.ok(!read('src/components/ElsewhereTravelAssistant.tsx').includes('var(--public-accent-amber)'), 'Travel checkout must use the approved action theme');
// The static route shell must remain presentation-only: all actual customer
// journeys mount after the existing URL/storage ownership and recovery logic.
const checkoutRoute = read('src/pages/checkout/index.tsx');
const checkoutReview = read('src/components/cart/CartPage.tsx');
const checkoutHero = read('src/content/checkoutHero.ts');
assert.ok(has(checkoutReview, '{ ...CHECKOUT_REVIEW_HERO }') && has(checkoutRoute, '{ ...CHECKOUT_REVIEW_HERO }'), 'Checkout review and its initial shell must share the rotating hero');
assert.ok(has(checkoutHero, "homeHeroWords( ['review', 'confirm', 'pay', 'continue'] )") && has(checkoutHero, "frame: 'Your order, ready to'") && has(checkoutHero, 'homeRhythm: true') && has(checkoutHero, "badgeLabel: 'Checkout'"), 'Checkout uses a four-word frame, four Home-palette words and the approved eyebrow');
assert.ok(has(read('src/components/RotatingHero.tsx'), '.rh-shell.is-compact:not(.uses-home-rhythm) .rh-layout') && has(forms, '.rh-shell:not(.uses-home-rhythm) .rh-layout:has(> .public-auth-task-container)'), 'Home rhythm must not be overridden by compact task spacing');
const pending = checkoutRoute.slice(checkoutRoute.indexOf('  if ( screen === null ) return'), checkoutRoute.indexOf("  if ( screen.kind === 'active' ) return"));
assert.ok(has(pending, '<RotatingHero') && has(pending, 'mobileFoundation') && has(pending, 'compact'), 'Pending checkout needs shared compact hero geometry');
assert.ok(has(pending, 'data-checkout-route-loading="" aria-busy="true"') && has(pending, 'role="status"'), 'Pending checkout must remain an identifiable busy state');
assert.ok(has(pending, 'noindex,nofollow') && !/<(?:CartPage|CheckoutActive|CheckoutStatus|CheckoutDue|CheckoutRequest|button|a|input|form)\b/.test(pending) && !/\b(?:fetch|localStorage|sessionStorage)\s*\(/.test(pending), 'Pending checkout cannot mount customer/payment operations or actions');
assert.ok(has(pending, 'min-block-size:calc(2 * var(--public-form-control-height) + 4 * var(--public-body-size))'), 'Pending checkout reserves token-based space without clipping');
assert.ok(has(read('scripts/audit_public_acceptance.mjs'), "page.locator('[data-checkout-route-loading]').waitFor({state: 'detached'"), 'Acceptance must wait for real checkout, not the SSR shell');
console.log('Public experience source contract passed (' + (required.length + 11) + ' assertions).');

assert.ok(has(read('src/pages/orders/request.tsx'), '<RotatingHero { ...CHECKOUT_REQUEST_HERO } compact mobileFoundation'), 'Paid request checkout must share the fold-aware Home hero');
assert.ok(has(read('src/content/checkoutHero.ts'), '...CHECKOUT_REVIEW_HERO') && has(read('src/content/checkoutHero.ts'), "frame: 'Your request, ready to'"), 'Request hero inherits the four Checkout words and Home rhythm');
assert.ok((read('src/components/orders/SubmitRequestForm.tsx').match(/>Checkout<\/Button>/g) || []).length === 1 && has(read('src/components/orders/SubmitRequestForm.tsx'), 'onClick={ pay } disabled={ !price || !noteValid || !canPay }') && />Checkout<\/Button>/.test(read('src/components/orders/DropDocsUploadJourney.tsx')), 'Paid requests use a single Checkout payment action');

assert.ok(!theme.includes('.wc-policy > summary[data-public-disclosure="action"]') && has(read('src/components/public/PolicyDetails.tsx'), '.wc-policy > summary{\n          --wc-action-fill:var(--public-policy-surface);\n          --wc-action-glyph-fill:var(--public-brand-lime);') && has(read('src/styles/tokens.css'), '--public-policy-surface: var(--public-action-primary-glyph-fill);'), 'Policy Details uses shared borderless V6 geometry and the reversed Checkout pair');
assert.ok(!read('src/components/CheckoutProfile.tsx').includes('checkout-required-note'), 'No extra customer details instruction');

// Customer identity review is the same owned editor and read contract in Auth/Checkout.
assert.ok(has(read('src/pages/auth.tsx'), 'AuthCustomerProfileReview') && has(read('src/pages/auth.tsx'), 'restoreSession()'), 'Auth must review after OTP / restore');
assert.ok(has(read('src/components/public/AuthCustomerProfileReview.tsx'), 'requireAllDetails patchOptionalDetails') && has(read('src/components/public/AuthCustomerProfileReview.tsx'), 'checkoutDetailsComplete( next )'), 'Do not continue with incomplete details');
assert.ok(has(read('src/components/Header.tsx'), 'menuAuthHref( orderRequestMenuHref('), 'Protected primary menu click checks the customer session');
assert.ok(has(read('src/lib/customerMenuDestination.ts'), 'PUBLIC_NAV_COLUMNS') && has(read('src/lib/customerMenuDestination.ts'), 'safeLocalReturnPath'), 'Menu return must not widen the backend allowlist');
assert.ok(has(read('src/components/cart/CartPage.tsx'), 'profileArrivalChecked') && has(read('src/components/cart/CartPage.tsx'), 'setShowProfile( true )'), 'Checkout preloads the shared editor');

const menuAccess = read('src/lib/customerMenuDestination.ts');
assert.ok(has(menuAccess, "return href === '/orders' || href === '/orders/';"), 'Only bare order history skips profile completion');
assert.ok(has(menuAccess, 'isOrderHistoryDestination( destination ) && getSession()?.accessToken === session.accessToken') && has(menuAccess, 'checkoutDetailsComplete( profile )'), 'History still requires a restored matching session; transaction destinations still require complete profile');
assert.ok(has(read('src/components/public/AuthCustomerProfileReview.tsx'), 'isOrderHistoryDestination( destination ) && getSession()?.accessToken === session.accessToken'), 'Post-auth read-only history does not require address');
assert.ok(has(read('src/components/ShopListingView.tsx'), 'className="shop-card-action" data-wc-action="primary"'), 'Shop uses shared V6 actions');
assert.ok(has(read('src/components/CheckoutProfile.tsx'), 'checkout-profile-primary" variant="primary"'), 'Profile uses shared V6 actions');
assert.ok(has(menuAccess, 'if ( !destination || !requiresCustomerMenuAuth( destination ) ) return null;') && has(menuAccess, "path === '/orders' || path === '/orders/request' || path === '/checkout'"), 'Gate only owned order/request and checkout menu navigation; public pages remain reachable');
assert.ok(has(menuAccess, "[ '/terms/', '/privacy/' ]") && has(menuAccess, '!link.external'), 'Retain original legal and external exemptions');
assert.ok(has(menuAccess, "query.getAll( 'menu' ).length !== 1") && has(menuAccess, "query.getAll( 'return' ).length !== 1") && has(menuAccess, "query.get( 'return' ) !== backendReturn"), 'Only the exact canonical menu return is accepted');
const authPage = read('src/pages/auth.tsx');
assert.ok(!authPage.includes('legacyPublicMenuReturn') && has(authPage, 'await restoreSession()') && has(authPage, 'verifiedMenuReturn'), 'No pre-login menu bypass');
assert.ok(has(authPage, "!step || step.phase === 'phone'") && has(authPage, 'disabled={ busy || !step }') && has(authPage, 'if ( !step || busy ) return;'), 'First-paint sign-in fields cannot submit without a server challenge');
assert.ok(has(authPage, 'setStartupAttempt( n => n + 1 )') && has(authPage, 'controller.abort()') && !authPage.includes('window.location.reload()'), 'Auth retries in place and cancels obsolete requests');
const homePage = read('src/pages/index.tsx');
assert.ok(has(homePage, '<RotatingPill words={ CYCLE_WORDS } />'), 'Home uses the common animated pill');
const sharedHero = read('src/components/RotatingHero.tsx');
const sharedPill = read('src/components/RotatingPill.tsx');
const sharedBadge = read('src/components/BrandBadge.tsx');
assert.ok(has(sharedBadge, '.brand-badge > :global(.brand-mark)') && has(sharedBadge, 'animation:brand-mark-reveal .48s cubic-bezier(.16,1,.3,1) both') && has(sharedBadge, 'from{opacity:.35;transform:scale(.7)}to{opacity:1;transform:none}') && has(sharedBadge, '@media(prefers-reduced-motion:no-preference) and (forced-colors:none)'), 'Variation 04: one finite logo-only reveal, respecting reduced motion and forced colors');
assert.ok(has(sharedBadge, 'background:var(--public-brand-lime,#d1f470)') && has(sharedBadge, 'color:var(--public-brand-green,#1a1a1a)'), 'Unchanged lime pill and forest ink');
assert.doesNotMatch(sharedBadge, /HOME_HERO_PALETTE|brand-badge-colour-enter|\.brand-badge\s*\{[^}]*\banimation:/, 'Do not animate the eyebrow surface or introduce a second hero palette');
assert.doesNotMatch(sharedHero, /rh-eyebrow-enter|\.rh-eyebrow\s*\{[^}]*\banimation:/, 'No second wrapper entrance');
assert.ok(has(read('src/styles/tokens.css'), '--public-task-measure: 720px;') && has(read('src/components/LegalDocument.tsx'), 'grid-template-columns:minmax(0,var(--public-task-measure))') && has(forms, 'width:min(100%,var(--public-task-measure))'), 'Terms, Privacy and customer task forms share the same reading measure');
for (const file of ['src/pages/auth.tsx','src/components/cart/CartPage.tsx','src/components/cart/CheckoutActive.tsx','src/components/cart/CheckoutDue.tsx','src/components/cart/CheckoutRequest.tsx','src/pages/checkout/index.tsx','src/pages/checkout/status.tsx','src/components/get/GetPage.tsx','src/components/public/AppointmentPlanner.tsx','src/components/orders/OrderServiceFrame.tsx','src/components/orders/OrderInvoiceChooser.tsx','src/components/orders/SubmitRequestForm.tsx','src/components/orders/SubmitRequestJourney.tsx']) assert.ok(has(read(file), 'public-auth-task-container'), file + ': shared unboxed layout');
assert.ok(has(read('src/styles/tokens.css'), '--public-compact-task-measure: var(--public-copy-max)') && has(forms, '--public-task-measure: var(--public-compact-task-measure)'), 'Compact tasks reuse the shared measure');
assert.ok(has(read('src/pages/auth.tsx'), "data-public-task-size={ review ? undefined : 'single-field' }"), 'Single-field sign-in/OTP uses 400px geometry; profile review retains 720px');
assert.ok(has(read('src/components/get/GetPage.tsx'), 'data-public-task-size="compact"'), 'Exact-file Vault shares compact geometry');
assert.ok(has(read('src/styles/tokens.css'),'--public-single-field-task-measure: 400px;') && has(forms,'--public-task-measure: var(--public-single-field-task-measure)'), 'Single-field task measure uses shared token');
assert.doesNotMatch(authPage,/placeholder="WhatsApp (?:number|code)"/,'Connected fields must not repeat their visible labels');
assert.ok(has(read('src/components/ui/FieldFeedback.tsx'),'data-field-state={ state }') && has(read('src/styles/public-interactions.css'),'field-glyph-spin'), 'Shared checking state retains its glyph');
assert.doesNotMatch(read('src/styles/public-interactions.css').replace(/\/\*[\s\S]*?\*\//g,''),/\[data-field-state="checking"\]|wc-connected-field-checking/,'Checking must not paint a connected field perimeter');
assert.ok(has(forms,'[data-public-integrated-field][data-public-integrated-field]:focus-within'), 'Normal connected-field focus must remain visible');
const frameCss=read('src/styles/public-interactions.css');
assert.ok(has(authPage,'data-public-task-frame={ !review && ( busy || ( !step && !startupError ) )') && has(read('src/components/get/GetPage.tsx'),"data-public-task-frame={ taskChecking ? 'checking' : 'idle' }"),'Auth and owner-verified Vault opt into the same task frame');
assert.ok(has(frameCss,'[data-public-task-frame]::before')&&has(frameCss,'[data-public-task-frame]:has([data-public-task-frame="checking"]))::after')&&has(frameCss,'animation:wc-task-frame-trace 2.4s linear 2 both')&&has(frameCss,'prefers-reduced-motion:no-preference'),'Shared resting frame and bounded pending accent');
assert.ok(has(frameCss,'[data-public-task-frame] [data-public-task-frame]::after{content:none;animation:none}'),'Nested sections cannot draw a second frame');
assert.ok(has(frameCss,'[data-public-task-frame][data-public-task-frame-inset="inside"]'),'Tight and scroll-contained panels use the shared inset edge');
assert.ok(has(frameCss,'--wc-task-frame-inset:0px')&&has(forms,'padding:var(--public-task-frame-padding)'),'Shared frames reserve space within the task measure');
assert.ok(has(frameCss,'[data-public-task-frame="checking"]::before{border:2px solid var(--public-brand-lime)}'),'Direct static pending border is independent of :has');
assert.ok(has(read('src/components/SearchModal.tsx'),'aria-busy={ retrieving }'),'Workspace search exposes real retrieval without a task frame');
for(const file of ['src/components/workspace/service/RequestWorkspace.tsx','src/components/workspace/service/WebsiteDropDocsOrders.tsx','src/components/workspace/whatsapp/subscribe-settings.tsx']) assert.ok(has(read(file),'data-public-task-frame='),file+': shared transactional form coverage');
require('./check_foundation_section_inventory.cjs').check();
for(const file of ['src/components/cart/CartPage.tsx','src/components/cart/CheckoutActive.tsx','src/components/cart/CheckoutDue.tsx','src/components/cart/CheckoutRequest.tsx','src/pages/checkout/index.tsx','src/pages/checkout/status.tsx','src/components/CheckoutProfile.tsx','src/components/orders/OrderServiceFrame.tsx','src/components/orders/SubmitRequestForm.tsx','src/components/orders/SubmitRequestJourney.tsx','src/components/orders/OrderInvoiceChooser.tsx','src/components/orders/WebsiteNonpaymentJourney.tsx','src/components/orders/RequestApplication.tsx','src/components/orders/DropDocsUploadJourney.tsx','src/components/public/AppointmentPlanner.tsx','src/components/ElsewhereTravelAssistant.tsx','src/components/ws/customers/CustomerEditor.tsx','src/components/workspace/pay/PaymentCustomerEditor.tsx','src/components/workspace/pay/VaultWorkbench.tsx','src/components/ws/collect/VaultPanel.tsx','src/components/ws/inbox/InboxView.tsx',...['EnergyCalculator','Scope12Inventory','PermitTracker','CbamPack'].map(name=>'src/components/mattercount/'+name+'.tsx')]) assert.ok(has(read(file),'data-public-task-frame='),file+': approved section perimeter adoption');
for(const file of ['src/components/Header.tsx','src/components/SearchModal.tsx','src/components/public/PublicControlShelf.tsx','src/pages/post/[slug].tsx']){
 const search=read(file);for(const role of ['data-public-search-results','data-public-search-result-title','data-public-search-result-detail','data-public-search-result-row','data-public-search-result-status','data-public-search-result-layout','SearchResultCopy'])assert.ok(search.includes(role),file+': shared search role '+role);
}
assert.ok(has(frameCss,'font:var(--public-card-weight) var(--public-body-size)/var(--public-body-leading) var(--font-sans)')&&has(frameCss,'font:var(--public-body-weight) var(--public-supporting-size)/var(--public-body-leading) var(--font-sans)'),'Result titles and details use Home typography roles');
const searchTokens=read('src/styles/tokens.css');
assert.ok(has(searchTokens,'--public-search-result-surface: var(--public-bg)')&&has(searchTokens,'--public-search-result-active-surface: var(--public-field-label-surface)')&&has(searchTokens,'--public-search-result-divider: var(--public-card-hairline)'),'Result surfaces reuse distinct existing tokens, not the input background');
assert.ok(has(frameCss,'border-block-end:1px solid var(--public-search-result-divider)'),'Result rows have quiet neutral separation');
for(const file of ["src/components/SearchModal.tsx","src/components/BlogSearch.tsx","src/pages/post/[slug].tsx","src/components/ws/customers/CustomerList.tsx","src/components/public/PublicControlShelf.tsx","src/components/public/PublicDataResults.tsx","src/components/service/ServiceDataState.tsx","src/components/workspace/service/RequestDropDocsIndex.tsx","src/components/workspace/service/CustomerDropDocs.tsx","src/components/workspace/pay/PaymentFramework.tsx"])assert.ok(!read(file).includes('data-public-task-frame='),file+': no transactional frame on search/read-only surface');
assert.ok(has(read('src/components/get/GetPage.tsx'),"if ( stage === 'loading' && !error ) return null;"),'Vault initial identity restore remains silent');
const appointmentPage = read('src/pages/elsewhere/arogya-yatra.tsx');
assert.match(appointmentPage, /grid-template-columns:minmax\(0,var\(--public-task-measure\)\) minmax\(0,340px\)/, 'Appointment parent cannot cap the shared task column at 560px');
assert.match(appointmentPage, /\.ay-policies\{width:min\(100%,var\(--public-task-measure\)\)/);
assert.doesNotMatch(read('src/pages/checkout/status.tsx'), /\.co-card\s*\{[^}]*(?:padding:|background:|border-radius:|border:|width:)/, 'No duplicate checkout-status card skin');
assert.match(forms, /:is\(\.public-auth-task-container,\.public-unboxed-layout\)/, 'Wide and ordinary tasks share one outer surface');
const travelLayout = read('src/components/ElsewhereTravelAssistant.tsx');
assert.match(travelLayout, /className="eta-shell public-unboxed-layout"/);
assert.match(travelLayout, /width:min\(var\(--public-travel-measure\),100%\)/);
assert.doesNotMatch(travelLayout, /\.eta-shell\s*\{[^}]*(?:box-shadow:|background:|border-radius:|border:|padding:)/, 'No travel outer card skin');
for (const name of ['EnergyCalculator','CbamPack','PermitTracker','Scope12Inventory']) assert.ok(read('src/components/mattercount/'+name+'.tsx').includes('gl-form gl-no-print public-unboxed-layout'), name + ': wide form uses common unboxed surface');
assert.match(forms, /\.cart-auth-action,\.co-auth-action,\.sr-action\) \{[^}]*min-height:var\(--public-cta-height\)/);
assert.match(forms, /\.cart-pay-website,\.cart-profile-payment-actions \.checkout-profile-primary\)\{[^}]*min-block-size:var\(--public-cta-height\)/);
assert.ok((sharedHero.match(/<RotatingPill key=/g) || []).length === 2 && has(sharedHero, '<BrandBadge label={ eyebrowLabel } publisher />') && !sharedHero.includes('setPhase'), 'All shared hero layouts retain the common rotating pill and canonical brand badge');
assert.ok(has(sharedPill, 'animation:rp-shutter-enter .78s cubic-bezier(.16,1,.3,1) .18s backwards') && has(sharedPill, 'animation:rp-dot-enter .5s cubic-bezier(.34,1.56,.64,1) .72s backwards') && has(sharedPill, 'createHeroRotationClock'), 'Original shutter and dot timings; continuous rotation preserved');
assert.ok(has(sharedPill, '@media(prefers-reduced-motion:no-preference)') && !sharedPill.includes('setPhase'), 'Finite entrance respects reduced motion and has no hydration reset');
const closing = read('src/components/public/ClosingBand.tsx');
const closingMotion = read('src/lib/closingBandMotion.ts');
const closingCss = read('src/styles/public-interactions.css');
assert.ok(has(closing, 'observeClosingBandMotion( el, window') && has(closingMotion, 'entry.intersectionRatio >= threshold') && has(closingMotion, 'observer.observe( target )') && has(closingMotion, 'includeHeading ? [ root ]') && has(closingMotion, 'Math.min( .18, env.innerHeight / height / 2 )'), 'Coordinated Home arrival and individual arrivals elsewhere');
assert.ok(has(closing, 'prefers-reduced-motion:reduce') && has(closingMotion, "addEventListener( 'focusin', finish )") && has(closingMotion, 'media?.matches') && has(closingMotion, "target.removeAttribute( 'data-closing-motion' )") && !closing.includes('is-armed'), 'Static content, focus and reduced-motion settlement; no early parent reveal');
const browserDeadline = read('src/lib/browserDeadline.ts');
assert.ok(has(authPage, 'withBrowserDeadline( async signal =>') && has(authPage, '15000, controller?.signal') && has(browserDeadline, 'Promise.race') && has(browserDeadline, 'clearTimeout( timer )'), 'A stalled challenge bootstrap returns to the same retryable phone form via the shared deadline');

assert.ok(!read('src/pages/_document.tsx').includes('legacyPublicMenuRedirectScript'), 'Legacy menu links never bypass Auth in the static document');

// Scoped refinement: preserve Home's badge-free hero and the contribution dropdown.
assert.ok(!homePage.includes('<BrandBadge') && !homePage.includes('className="rh-eyebrow"'), 'Home remains without a hero eyebrow');
const approvedShare = read('src/components/PublicShare.tsx');
assert.ok(has(approvedShare, "document.addEventListener( 'click', onOutsideClick, true )") && has(approvedShare, "document.removeEventListener( 'click', onOutsideClick, true )") && has(approvedShare, 'panel?.contains( target )') && has(approvedShare, 'contributeTriggerRef.current?.contains( target )') && has(approvedShare, 'shareTriggerRef.current?.contains( target )') && !approvedShare.includes('!root.contains( event.target as Node )'), 'Dock dismissal checks active menu and triggers, not entire dock; touch and click supported');
assert.ok(has(read('src/components/public/HomeMobilePilotStyles.tsx'), 'footer.ft-footer .brand-lockup.public-footer.compact img{height:52px}'), 'Approved 52px Home mobile footer mark');
assert.ok(!approvedShare.includes('CONTRIBUTION_AMOUNT_LABEL') && has(approvedShare, 'aria-label="Contribute"') && /className="ps-menu-title contribute-label">\s*Contribute\s*<\/div>/.test(approvedShare), 'Contribute label omits the price only');
assert.ok(has(approvedShare, 'aria-controls="ps-contribute-menu"') && has(approvedShare, "toggleMenu( 'contribute' )") && has(approvedShare, 'id="ps-contribute-menu"') && has(approvedShare, 'href={ CUSTOMER_MENU_HREFS.contribute }') && has(approvedShare, 'Give back') && has(approvedShare, 'A gesture of appreciation'), 'Preserve original dropdown and checkout flow');

// Approved 01–13: motion stays finite and content remains present in the static export.
const heroFoundation = read('src/components/public/PublicPageFoundation.tsx');
assert.ok(has(heroFoundation, 'animation:var(--hero-rise,home-readable-rise) .48s') && has(heroFoundation, 'animation:var(--hero-rise,home-readable-rise) .45s cubic-bezier(.16,1,.3,1) .12s') && has(heroFoundation, 'from{opacity:.75;transform:translateY(10px)}to{opacity:1;transform:none}') && has(heroFoundation, 'home-readable-rise-replay') && has(heroFoundation,'.home-sub,.rh-sub'), 'Shared readable headline and description entrances');
const heroReturn = read('src/hooks/observeHeroReturn.ts');
const homeReplay = read('src/hooks/useHomeMotionReplay.ts');
assert.ok(has(homePage, 'useHomeMotionReplay( homeRef )') && has(homePage, 'managedMotion eyebrow="Everyday Bharat"') && has(homeReplay, "target.setAttribute( 'data-home-motion-in', '' )") && has(homeReplay, "'.public-action-tail .public-share'") && has(homeReplay, "'footer.ft-footer'") && has(homeReplay, 'if ( movingUp || target.contains( document.activeElement ) )') && has(homeReplay, 'played.has( target )') && has(homeReplay, 'observeHeroReturn( root,') && has(heroReturn, 'if ( !descended || y > 4 ) return;') && has(heroReturn, "root.setAttribute( 'data-home-motion-static', '' )") && has(homePage, 'li:nth-child(2){animation-delay:.12s}') && has(homePage, 'li:nth-child(3){animation-delay:.24s}'), 'Home-only viewport entrances, full-pass replay and preserved stagger');
assert.ok(has(closingCss, '.cb.home-close[data-closing-motion] .cb-eyebrow { animation: cb-eyebrow-enter .48s') && has(closingCss, 'animation: cb-home-rule-enter .62s') && has(closingCss, 'animation: cb-home-point-enter .5s ease .34s backwards') && has(closingCss, 'animation-delay: .43s') && has(closingCss, 'animation-delay: .52s') && has(closingCss, 'animation: cb-home-action-rise .24s var(--ease-out) .62s backwards') && !/\.cb\.home-close[^\n]*\.cb-(?:title|lead)[^\n]*animation:/.test(closingCss), 'Restore original Home choreography; heading and lead remain static');
assert.ok((approvedShare.match(/\sdata-public-dock-action="/g)||[]).length===4 && has(theme, '.public-share .ps-row [data-public-dock-action]:is(:hover,:active,[aria-expanded="true"])') && has(theme, 'border: 2px solid var(--public-brand-green); box-shadow: none; background: var(--public-brand-lime)') && has(theme, '[data-public-dock-action]:focus-visible') && has(theme, 'border: 2px solid var(--public-brand-green) !important; outline: 0 none !important; box-shadow: none !important') && has(theme, '[data-public-dock-action]:focus-visible::after') && has(theme, 'block-size: 3px; border-radius: 2px; background: var(--public-control-focus)'), 'Owner-approved forest dock border only; no redundant focus ring; visible olive keyboard focus');
assert.ok(has(approvedShare, 'className="ps-tip-slot"') && has(approvedShare, '.ps-tip-slot{display:flex;') && has(approvedShare, ".ps-tip[data-visible='true']{visibility:visible}") && has(approvedShare, 'openMenu ? null : hoveredAction || focusedAction') && approvedShare.indexOf('className="ps-row"') < approvedShare.indexOf('className="ps-tip-slot"') && has(approvedShare, 'hidden={ Boolean( openMenu ) }') && !approvedShare.includes('bottom:calc(100% + 9px)'), 'In-flow tooltip line cannot overlap the Stay Connected label or dock controls');
assert.ok(has(closing, 'mask:var(--public-direction-arrow)') && has(closing, ':global(.cb-cta[data-wc-action]:dir(rtl)::after){scale:-1 1}') && has(closing, '<ActionLink className={ `cb-cta ${id}-cta` }') && has(closing, 'prefers-reduced-motion:no-preference'),'Shared direction arrow, RTL and motion guard');
assert.ok(has(approvedShare, 'usePublicMotionReveal( rootRef, true, !managedMotion )') && has(approvedShare, 'data-home-motion-in') && has(read('src/pages/_app.tsx'), "managedMotion={ router.pathname === '/' }") && has(approvedShare, 'animation:ps-eyebrow-enter .48s') && has(approvedShare, 'animation:ps-icon-enter .45s cubic-bezier(.16,1,.3,1) .12s') && has(approvedShare, '.ps-subscribe{animation-delay:.24s}') && has(approvedShare, '.ps-review{animation-delay:.36s}') && has(approvedShare, '.ps-share-trigger{animation-delay:.48s}') && has(approvedShare, '@media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference) and (forced-colors:none)') && has(approvedShare, "translate:0 -3px") && has(approvedShare, 'scale:.94;translate:none') && has(approvedShare, 'animation:ps-bell-swing .5s ease') && has(approvedShare, 'transform:rotate(12deg) scale(1.14)') && has(approvedShare, 'transform:scale(1.12)'), 'Approved shared dock and fine-pointer lift');
assert.ok((approvedShare.match(/\sdata-dock-pressed=\{/g)||[]).length===4 && has(approvedShare, 'onPointerDown={ startDockPress }') && has(approvedShare, "document.addEventListener( 'pointerup', end, true )") && has(approvedShare, "document.addEventListener( 'pointercancel', end, true )") && has(approvedShare, "window.addEventListener( 'blur', clear )") && has(approvedShare, 'onLostPointerCapture') && has(approvedShare, '[data-dock-pressed="true"]{scale:.94;translate:none}'), 'Primary touch/pen press feedback clears on release, cancellation, capture loss or blur');
const approvedReveal = read('src/hooks/usePublicMotionReveal.ts');
assert.ok(has(approvedReveal, 'rect.top < window.innerHeight') && has(approvedReveal, 'observer.disconnect()') && has(approvedReveal, "addEventListener( 'focusin', settle )") && has(approvedReveal, 'prefers-reduced-motion: reduce'), 'Progressive motion settles without hiding first paint');
const approvedDocument = read('src/pages/_document.tsx');
assert.ok(has(approvedDocument, 'id="wc-inter-font-face"') && has(approvedDocument, 'public/fonts/inter-4.1.css') && has(approvedDocument, 'rel="preload" href="/fonts/InterVariable-4.1.woff2"'), 'Reuse exact pinned Inter face and preload');
assert.ok(has(homePage, 'rel="preload" as="image" href={ PUBLIC_BRAND_LOGO_URL }'), 'Prioritize only the existing Home brand artwork');
const optimizedAuth = read('src/lib/customerAuth.ts');
assert.ok(has(optimizedAuth, 'refreshRevision === revision') && has(optimizedAuth, 'currentMemorySession()'), 'Only current session revision may share refresh');
const optimizedProfile = read('src/lib/customerProfile.ts');
assert.ok(has(optimizedProfile, 'profileReads.get( accessToken )') && has(optimizedProfile, 'profileReads.delete( accessToken )') && has(optimizedProfile, "cache: 'no-store'") && has(optimizedProfile, "if ( signal || typeof window === 'undefined'"), 'Only in-flight same-token read sharing; independently cancellable calls unchanged');
const optimizedHeaders = read('customHttp.yml');
assert.ok(has(optimizedHeaders, 'pattern: "/fonts/InterVariable-4.1.woff2"') && has(optimizedHeaders, 'pattern: "/vendor/global-public.*.css"'), 'Immutable static assets only');
assert.ok(has(optimizedHeaders, 'pattern: "/.well-known/apple-app-site-association"') && /pattern: "\/\.well-known\/apple-app-site-association"\s+headers:\s+- key: Content-Type\s+value: application\/json/.test(optimizedHeaders), 'AASA is served as application/json');

assert.ok(has(forms, 'background-size:24px 2px;')&&has(forms, 'border-style:dashed;background-color:var(--public-form-active-surface)')&&has(forms, 'border-color:var(--public-brand-lime);border-style:solid;outline:0;')&&has(forms, 'box-shadow:inset 0 -3px 0 var(--public-control-focus)!important;'),'Stable focus and non-colour validation');
assert.ok(has(theme, 'public-form-spin')&&has(theme, 'transform: scale(.98)')&&has(theme, 'background:var(--public-form-disabled-surface)'),'Motion and distinct disabled action state');
assert.ok(has(read('src/pages/auth.tsx'), "'Verify' : 'Send code'")&&has(read('src/pages/auth.tsx'), 'loading={ busy }') && has(read('src/components/ui/Button.tsx'), 'aria-busy='),'Clear auth action and genuine busy indication');

// All-project inventory completeness, not runtime certification.
{
 const registry=JSON.parse(read('docs/continuity/PRODUCT-STATUS.json'));
 const ids=[...read('docs/design/foundation/route-compliance-inventory.md').matchAll(/^\| (WEC-\d\d) \|/gm)].map(m=>m[1]);
 assert.equal(registry.projects.length,33);
 assert.deepEqual(ids,registry.projects.map(p=>p.id),'Project acceptance inventory drift');
}

// V15 compact discovery surfaces use a single palette and motion owner.
for(const file of ['src/components/Header.tsx','src/components/SearchModal.tsx','src/components/public/PublicControlShelf.tsx','src/pages/post/[slug].tsx','src/components/workspace/messaging/Search.tsx','src/components/LegalDocument.tsx','src/components/BlogIndexView.tsx','src/components/ws/WsShell.tsx']){
 const source=read(file);
 for(const marker of ['searchResultPaint','SearchResultCopy','SearchResultArrow','data-public-search-result-layout'])assert.ok(source.includes(marker),file+': missing V15 '+marker);
}
const v15=read('src/components/SearchResultPresentation.tsx');
assert.ok(v15.includes('PUBLIC_SHELF_CARD_PALETTE')&&v15.includes('Math.min(Math.max(index,0),4)*30'),'Reuse Shop palette; bounded delay');
for(const marker of ['grid-template-columns:minmax(0,1fr) 44px','inline-size:36px','block-size:3px','inline-size:44px;block-size:44px','translateX(-3px) scaleX(-1)','wc-search-accent-reveal 220ms','prefers-reduced-motion:reduce','forced-colors:active'])assert.ok(has(frameCss,marker),'V15 shared geometry and motion: '+marker);
assert.ok(!v15.includes('setInterval')&&!v15.includes('setTimeout'),'No animated result timers');
