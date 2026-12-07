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
  [theme, 'text-decoration: underline;'],
  [theme, 'min-height: var(--public-form-control-height)'],
  [theme, '.osf-action, .gl-btn, .eta-action, [data-public-action], [data-public-state] > button'],
  [theme, 'box-shadow: none; transform: none;'],
  [forms, scope + ' [data-public-form-field]'],
  [forms, 'select[data-public-form-field]'],
  [forms, '--control-border-w: 0px;'],
  [forms, 'textarea[data-public-form-field]'],
  [forms, 'var(--public-form-textarea-height)'],
  [forms, 'var(--public-form-focus-width)'],
  [read('src/styles/tokens.css'), '--public-form-control-height: 52px;'],
  [read('src/styles/tokens.css'), '--public-form-textarea-height: 116px;'],
  [read('src/styles/tokens.css'), '--public-form-focus-width: 2px;'],
  [read('src/styles/tokens.css'), '--public-form-focus-color: var(--public-brand-lime);'],
  [read('src/styles/tokens.css'), '--public-form-focus-offset: calc(-1 * var(--public-form-focus-width));'],
  [forms, 'outline: var(--public-form-focus-width) solid var(--public-form-focus-color);'],
  [forms, 'outline-offset: var(--public-form-focus-offset);'],
  [read('src/pages/_app.tsx'), "data-public-auth-button-theme={ router.pathname === '/' ? undefined : 'active' }"],
  [read('src/pages/_app.tsx'), 'focusedCheckout && <span hidden aria-hidden="true" data-public-auth-button-theme="active" />'],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'border-bottom:2px solid var(--public-hairline)'],
  [forms, 'border:var(--public-outlined-stroke) solid var(--public-outlined-border);'],
  [forms, '--public-outlined-stroke:2px;'],
  [forms, ':placeholder-shown:not(:focus)'],
  [forms, 'background:var(--public-brand-lime);color:var(--public-text);'],
  [read('src/styles/tokens.css'), '--public-outlined-field-height: 56px;'],
  [read('src/styles/tokens.css'), '--public-outlined-radius: 4px;'],
  [read('src/pages/auth.tsx'), 'className="public-outlined-field"'],
  [theme, '.wc-policy summary'],
  [read('src/components/CheckoutProfile.tsx'), 'placeholder="John"'],
  [read('src/components/CheckoutProfile.tsx'), 'placeholder="Doe"'],
  [forms, 'background-color:transparent;'],
  [forms, '--control-border-w:var(--public-outlined-stroke);'],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'unified-checkout-container public-auth-task-container'],
  [read('src/components/orders/OrderServiceFrame.tsx'), 'unified-checkout-container public-auth-task-container'],
  [forms, 'background: var(--public-task-field-surface);'],
  [forms, 'border:0; border-radius:var(--public-home-surface-radius);'],
  [read('src/components/cart/CartPage.tsx'), 'className="cart-sku"'],
  [read('src/components/RotatingHero.tsx'), 'font-size:var(--public-hero-size)'],
  [read('src/pages/index.tsx'), 'font-size:var(--public-hero-size)'],
  [read('src/components/greenLedger/FormFields.tsx'), 'data-public-form-field=""'],
  [read('src/components/greenLedger/GreenLedgerStyles.tsx'), 'var(--public-content-max)'],
  [read('src/components/greenLedger/GreenLedgerStyles.tsx'), '@media print'],
  [read('src/components/greenLedger/GreenLedgerStyles.tsx'), 'var(--public-body-size)'],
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
for (const [source, needle] of required) assert.ok(source.includes(needle), 'Public experience contract: ' + needle);
assert.ok(!read('src/components/cart/CartPage.tsx').includes('<p className="cart-price"'), 'Cart rows must not repeat the price breakdown');
for (const name of ['EnergyCalculator','CbamPack','PermitTracker','Scope12Inventory']) {
  const source = read('src/components/greenLedger/' + name + '.tsx');
  assert.ok(source.includes('<GreenLedgerStyles />') && !source.includes('<style jsx global>'), name + ' duplicated calculator stylesheet');
}
assert.ok(!forms.includes('Customer task forms share an opaque tint') && !forms.includes('Continuous checkout detail editor:'), 'No legacy per-route boxed field override');
assert.ok(!theme.includes('background: var(--public-brand-lime); }'), 'Retired bright browse button override');
assert.ok(!read('src/components/ElsewhereTravelAssistant.tsx').includes('var(--public-accent-amber)'), 'Travel checkout must use the approved action theme');
// The static route shell must remain presentation-only: all actual customer
// journeys mount after the existing URL/storage ownership and recovery logic.
const checkoutRoute = read('src/pages/checkout/index.tsx');
const checkoutReview = read('src/components/cart/CartPage.tsx');
const checkoutHero = read('src/content/checkoutHero.ts');
assert.ok(checkoutReview.includes('{ ...CHECKOUT_REVIEW_HERO }') && checkoutRoute.includes('{ ...CHECKOUT_REVIEW_HERO }'), 'Checkout review and its initial shell must share the rotating hero');
assert.ok(checkoutHero.includes("homeHeroWords( ['review', 'confirm', 'pay', 'continue'] )") && checkoutHero.includes("frame: 'Your order, ready to'") && checkoutHero.includes('homeRhythm: true') && !checkoutHero.includes('badgeLabel:'), 'Checkout uses a four-word frame, four Home-palette words and no eyebrow');
assert.ok(read('src/components/RotatingHero.tsx').includes('.rh-shell.is-compact:not(.uses-home-rhythm) .rh-layout') && forms.includes('.rh-shell:not(.uses-home-rhythm) .rh-layout:has(> .public-auth-task-container)'), 'Home rhythm must not be overridden by compact task spacing');
const pending = checkoutRoute.slice(checkoutRoute.indexOf('  if ( screen === null ) return'), checkoutRoute.indexOf("  if ( screen.kind === 'active' ) return"));
assert.ok(pending.includes('<RotatingHero') && pending.includes('mobileFoundation') && pending.includes('compact'), 'Pending checkout needs shared compact hero geometry');
assert.ok(pending.includes('data-checkout-route-loading="" aria-busy="true"') && pending.includes('role="status"'), 'Pending checkout must remain an identifiable busy state');
assert.ok(pending.includes('noindex,nofollow') && !/<(?:CartPage|CheckoutActive|CheckoutStatus|CheckoutDue|CheckoutRequest|button|a|input|form)\b/.test(pending) && !/\b(?:fetch|localStorage|sessionStorage)\s*\(/.test(pending), 'Pending checkout cannot mount customer/payment operations or actions');
assert.ok(pending.includes('min-block-size:calc(2 * var(--public-form-control-height) + 4 * var(--public-body-size))'), 'Pending checkout reserves token-based space without clipping');
assert.ok(read('scripts/audit_public_acceptance.mjs').includes("page.locator('[data-checkout-route-loading]').waitFor({state: 'detached'"), 'Acceptance must wait for real checkout, not the SSR shell');
console.log('Public experience source contract passed (' + (required.length + 11) + ' assertions).');

assert.ok(read('src/pages/orders/request.tsx').includes('<RotatingHero { ...CHECKOUT_REQUEST_HERO } compact mobileFoundation'), 'Paid request checkout must share the fold-aware Home hero');
assert.ok(read('src/content/checkoutHero.ts').includes('...CHECKOUT_REVIEW_HERO') && read('src/content/checkoutHero.ts').includes("frame: 'Your request, ready to'"), 'Request hero inherits the four Checkout words and Home rhythm');
assert.ok(read('src/components/orders/SubmitRequestForm.tsx').includes('>Checkout</button>') && read('src/components/orders/DropDocsUploadJourney.tsx').includes('>Checkout</button>'), 'Paid requests use a single Checkout payment action');

assert.ok(!theme.includes('.wc-policy > summary[data-public-disclosure="action"]') && read('src/components/public/PolicyDetails.tsx').includes('--public-action-fill:var(--public-policy-surface);'), 'Policy Details uses shared borderless action geometry with secondary fill');
assert.ok(!read('src/components/CheckoutProfile.tsx').includes('checkout-required-note'), 'No extra customer details instruction');

// Customer identity review is the same owned editor and read contract in Auth/Checkout.
assert.ok(read('src/pages/auth.tsx').includes('AuthCustomerProfileReview') && read('src/pages/auth.tsx').includes('restoreSession()'), 'Auth must review after OTP / restore');
assert.ok(read('src/components/public/AuthCustomerProfileReview.tsx').includes('requireAllDetails patchOptionalDetails') && read('src/components/public/AuthCustomerProfileReview.tsx').includes('checkoutDetailsComplete( next )'), 'Do not continue with incomplete details');
assert.ok(read('src/components/Header.tsx').includes('menuAuthHref( orderRequestMenuHref('), 'Protected primary menu click checks the customer session');
assert.ok(read('src/lib/customerMenuDestination.ts').includes('PUBLIC_NAV_COLUMNS') && read('src/lib/customerMenuDestination.ts').includes('safeLocalReturnPath'), 'Menu return must not widen the backend allowlist');
assert.ok(read('src/components/cart/CartPage.tsx').includes('profileArrivalChecked') && read('src/components/cart/CartPage.tsx').includes('setShowProfile( true )'), 'Checkout preloads the shared editor');

const menuAccess = read('src/lib/customerMenuDestination.ts');
assert.ok(menuAccess.includes('!destination || !requiresCustomerMenuAuth( destination )'), 'Public menu destinations do not enter Auth');
assert.ok(menuAccess.includes('legacyPublicMenuReturn') && menuAccess.includes('verifiedMenuReturn( query, backendReturn )'), 'Legacy bypass remains exact-menu allowlisted');
const authPage = read('src/pages/auth.tsx');
assert.ok(authPage.indexOf('legacyPublicMenuReturn( incoming )') < authPage.indexOf('await restoreSession()'), 'Legacy public links navigate before the session read');
assert.ok(authPage.includes("!step || step.phase === 'phone'") && authPage.includes('disabled={ busy || !step }') && authPage.includes('if ( !step || busy ) return;'), 'First-paint sign-in fields cannot submit without a server challenge');
assert.ok(authPage.includes('setStartupAttempt( n => n + 1 )') && authPage.includes('controller.abort()') && !authPage.includes('window.location.reload()'), 'Auth retries in place and cancels obsolete requests');
const homePage = read('src/pages/index.tsx');
assert.ok(homePage.includes('<RotatingPill words={ CYCLE_WORDS } phase="final" />') && !homePage.includes("setPhase( 'armed' )"), 'Home never replays an intro shutter after first paint');

const sharedHero = read('src/components/RotatingHero.tsx');
const sharedPill = read('src/components/RotatingPill.tsx');
assert.ok(sharedHero.includes('<div className="rh-layout">') && (sharedHero.match(/phase="final"/g) || []).length === 3 && !/setPhase|animateEntrance|is-armed|rh-eyebrow-enter/.test(sharedHero), 'Every shared public hero stays settled after hydration');
assert.ok(sharedPill.includes("phase?: 'final'") && !/is-armed|is-shown|rp-mark::before/.test(sharedPill) && sharedPill.includes('createHeroRotationClock'), 'The shared pill cannot reintroduce a white shutter; continuous rotation is retained');
assert.doesNotMatch(read('src/components/public/ClosingBand.tsx'), /IntersectionObserver|is-armed|opacity:0|pointer-events:none/, 'Public closing text and actions cannot wait for a scroll reveal');
assert.ok(authPage.includes('window.setTimeout( () => controller.abort(), 15000 )') && authPage.includes('window.clearTimeout( deadline )'), 'A stalled challenge bootstrap returns to the same retryable phone form');

assert.ok(menuAccess.includes('legacyPublicMenuRedirectScript') && read('src/pages/_document.tsx').includes("__NEXT_DATA__.page === '/auth'"), 'Exact legacy public menu links redirect before Auth hydration');
