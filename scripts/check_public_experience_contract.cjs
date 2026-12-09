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
  [read('src/pages/_app.tsx'), 'focusedCheckout && <span hidden aria-hidden="true" data-public-auth-button-theme="active" />'],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'border-bottom:2px solid var(--public-hairline)'],
  [forms, 'border:var(--public-outlined-stroke) solid var(--public-outlined-border);'],
  [forms, '--public-outlined-stroke:2px;'],
  [forms, 'background-size:24px 2px;'],
  [forms, 'border-color:var(--public-brand-lime);background-color:var(--public-form-active-surface);'],
  [read('src/styles/tokens.css'), '--public-outlined-field-height: 54px;'],
  [read('src/styles/tokens.css'), '--public-outlined-radius: 13px;'],
  [read('src/pages/auth.tsx'), 'className="public-outlined-field"'],
  [theme, '.wc-policy summary'],
  [read('src/components/CheckoutProfile.tsx'), 'placeholder="John"'],
  [read('src/components/CheckoutProfile.tsx'), 'placeholder="Doe"'],
  [forms, 'background-color:var(--public-form-rest-surface);'],
  [forms, '--control-border-w:var(--public-outlined-stroke);'],
  [read('src/components/orders/SubmitRequestForm.tsx'), 'unified-checkout-container public-auth-task-container'],
  [read('src/components/orders/OrderServiceFrame.tsx'), 'unified-checkout-container public-auth-task-container'],
  [forms, 'background: var(--public-task-field-surface);'],
  [forms, 'padding:0;\n  border:0; border-radius:0;\n  background:transparent; box-shadow:none;'],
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
assert.ok(!theme.split('/* Stay Connected dock')[0].includes('background: var(--public-brand-lime); }'), 'Retired bright browse button override; explicit dock role is independent');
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
assert.ok(menuAccess.includes("return href === '/orders' || href === '/orders/';"), 'Only bare order history skips profile completion');
assert.ok(menuAccess.includes('isOrderHistoryDestination( destination ) && getSession()?.accessToken === session.accessToken') && menuAccess.includes('checkoutDetailsComplete( profile )'), 'History still requires a restored matching session; transaction destinations still require complete profile');
assert.ok(read('src/components/public/AuthCustomerProfileReview.tsx').includes('isOrderHistoryDestination( destination ) && getSession()?.accessToken === session.accessToken'), 'Post-auth read-only history does not require address');
assert.ok(read('src/components/ShopListingView.tsx').includes('className="shop-card-action" data-wc-action="primary"'), 'Shop uses shared V6 actions');
assert.ok(read('src/components/CheckoutProfile.tsx').includes('checkout-profile-primary" data-wc-action="primary"'), 'Profile uses shared V6 actions');
assert.ok(menuAccess.includes('if ( !destination || !requiresCustomerMenuAuth( destination ) ) return null;') && menuAccess.includes("path === '/orders' || path === '/orders/request' || path === '/checkout'"), 'Gate only owned order/request and checkout menu navigation; public pages remain reachable');
assert.ok(menuAccess.includes("[ '/terms/', '/privacy/' ]") && menuAccess.includes('!link.external'), 'Retain original legal and external exemptions');
assert.ok(menuAccess.includes("query.getAll( 'menu' ).length !== 1") && menuAccess.includes("query.getAll( 'return' ).length !== 1") && menuAccess.includes("query.get( 'return' ) !== backendReturn"), 'Only the exact canonical menu return is accepted');
const authPage = read('src/pages/auth.tsx');
assert.ok(!authPage.includes('legacyPublicMenuReturn') && authPage.includes('await restoreSession()') && authPage.includes('verifiedMenuReturn'), 'No pre-login menu bypass');
assert.ok(authPage.includes("!step || step.phase === 'phone'") && authPage.includes('disabled={ busy || !step }') && authPage.includes('if ( !step || busy ) return;'), 'First-paint sign-in fields cannot submit without a server challenge');
assert.ok(authPage.includes('setStartupAttempt( n => n + 1 )') && authPage.includes('controller.abort()') && !authPage.includes('window.location.reload()'), 'Auth retries in place and cancels obsolete requests');
const homePage = read('src/pages/index.tsx');
assert.ok(homePage.includes('<RotatingPill words={ CYCLE_WORDS } />'), 'Home uses the common animated pill');
const sharedHero = read('src/components/RotatingHero.tsx');
const sharedPill = read('src/components/RotatingPill.tsx');
const sharedBadge = read('src/components/BrandBadge.tsx');
assert.ok(sharedBadge.includes('.brand-badge > :global(.brand-mark)') && sharedBadge.includes('animation:brand-mark-reveal .48s cubic-bezier(.16,1,.3,1) both') && sharedBadge.includes('from{opacity:.35;transform:scale(.7)}to{opacity:1;transform:none}') && sharedBadge.includes('@media(prefers-reduced-motion:no-preference) and (forced-colors:none)'), 'Variation 04: one finite logo-only reveal, respecting reduced motion and forced colors');
assert.ok(sharedBadge.includes('background:var(--public-brand-lime,#d1f470)') && sharedBadge.includes('color:var(--public-brand-green,#1a1a1a)'), 'Unchanged lime pill and forest ink');
assert.doesNotMatch(sharedBadge, /HOME_HERO_PALETTE|brand-badge-colour-enter|\.brand-badge\s*\{[^}]*\banimation:/, 'Do not animate the eyebrow surface or introduce a second hero palette');
assert.doesNotMatch(sharedHero, /rh-eyebrow-enter|\.rh-eyebrow\s*\{[^}]*\banimation:/, 'No second wrapper entrance');
assert.ok(read('src/styles/tokens.css').includes('--public-task-measure: 720px;') && read('src/components/LegalDocument.tsx').includes('grid-template-columns:minmax(0,var(--public-task-measure))') && forms.includes('width:min(100%,var(--public-task-measure))'), 'Terms, Privacy and customer task forms share the same reading measure');
for (const file of ['src/pages/auth.tsx','src/components/cart/CartPage.tsx','src/components/cart/CheckoutActive.tsx','src/pages/checkout/index.tsx','src/components/get/GetPage.tsx','src/components/public/AppointmentPlanner.tsx','src/components/LegalAcceptanceStep.tsx']) assert.ok(read(file).includes('public-auth-task-container'), file + ': shared unboxed layout');
assert.ok((sharedHero.match(/<RotatingPill key=/g) || []).length === 3 && sharedHero.includes('<BrandBadge label={ badgeLabel } />') && !sharedHero.includes('setPhase'), 'All shared hero layouts retain the common rotating pill and canonical brand badge');
assert.ok(sharedPill.includes('animation:rp-shutter-enter .78s cubic-bezier(.16,1,.3,1) .18s backwards') && sharedPill.includes('animation:rp-dot-enter .5s cubic-bezier(.34,1.56,.64,1) .72s backwards') && sharedPill.includes('createHeroRotationClock'), 'Original shutter and dot timings; continuous rotation preserved');
assert.ok(sharedPill.includes('@media(prefers-reduced-motion:no-preference)') && !sharedPill.includes('setPhase'), 'Finite entrance respects reduced motion and has no hydration reset');
const closing = read('src/components/public/ClosingBand.tsx');
const closingMotion = read('src/lib/closingBandMotion.ts');
const closingCss = read('src/styles/public-interactions.css');
assert.ok(closing.includes('observeClosingBandMotion( el, window') && closingMotion.includes('entry.intersectionRatio >= threshold') && closingMotion.includes('observer.observe( target )') && closingMotion.includes('includeHeading ? [ root ]') && closingMotion.includes('Math.min( .18, env.innerHeight / height / 2 )'), 'Coordinated Home arrival and individual arrivals elsewhere');
assert.ok(closing.includes('prefers-reduced-motion:reduce') && closingMotion.includes("addEventListener( 'focusin', finish )") && closingMotion.includes('media?.matches') && closingMotion.includes("target.removeAttribute( 'data-closing-motion' )") && !closing.includes('is-armed'), 'Static content, focus and reduced-motion settlement; no early parent reveal');
assert.ok(authPage.includes('window.setTimeout( () => controller.abort(), 15000 )') && authPage.includes('window.clearTimeout( deadline )'), 'A stalled challenge bootstrap returns to the same retryable phone form');

assert.ok(!read('src/pages/_document.tsx').includes('legacyPublicMenuRedirectScript'), 'Legacy menu links never bypass Auth in the static document');

// Scoped refinement: preserve Home's badge-free hero and the contribution dropdown.
assert.ok(!homePage.includes('<BrandBadge') && !homePage.includes('className="rh-eyebrow"'), 'Home remains without a hero eyebrow');
const approvedShare = read('src/components/PublicShare.tsx');
assert.ok(approvedShare.includes("document.addEventListener( 'click', onOutsideClick, true )") && approvedShare.includes("document.removeEventListener( 'click', onOutsideClick, true )") && approvedShare.includes('panel?.contains( target )') && approvedShare.includes('contributeTriggerRef.current?.contains( target )') && approvedShare.includes('shareTriggerRef.current?.contains( target )') && !approvedShare.includes('!root.contains( event.target as Node )'), 'Dock dismissal checks active menu and triggers, not entire dock; touch and click supported');
assert.ok(read('src/components/public/HomeMobilePilotStyles.tsx').includes('footer.ft-footer .brand-lockup.public-footer.compact img{height:52px}'), 'Approved 52px Home mobile footer mark');
assert.ok(!approvedShare.includes('CONTRIBUTION_AMOUNT_LABEL') && approvedShare.includes('aria-label="Contribute"') && /className="ps-menu-title contribute-label">\s*Contribute\s*<\/div>/.test(approvedShare), 'Contribute label omits the price only');
assert.ok(approvedShare.includes('aria-controls="ps-contribute-menu"') && approvedShare.includes("toggleMenu( 'contribute' )") && approvedShare.includes('id="ps-contribute-menu"') && approvedShare.includes('href={ CUSTOMER_MENU_HREFS.contribute }') && approvedShare.includes('Give back') && approvedShare.includes('A gesture of appreciation'), 'Preserve original dropdown and checkout flow');

// Approved 01–13: motion stays finite and content remains present in the static export.
assert.ok(homePage.includes('animation:home-readable-rise .48s') && homePage.includes('animation:home-readable-rise .45s cubic-bezier(.16,1,.3,1) .12s') && homePage.includes('from{opacity:.75;transform:translateY(10px)}to{opacity:1;transform:none}') && homePage.includes('home-readable-rise-replay'), 'Readable headline and description entrances');
const homeReplay = read('src/hooks/useHomeMotionReplay.ts');
assert.ok(homePage.includes('useHomeMotionReplay( homeRef )') && homePage.includes('managedMotion eyebrow="Everyday Bharat"') && homeReplay.includes("target.setAttribute( 'data-home-motion-in', '' )") && homeReplay.includes("'.public-action-tail .public-share'") && homeReplay.includes("'footer.ft-footer'") && homeReplay.includes('if ( movingUp || target.contains( document.activeElement ) )') && homeReplay.includes('played.has( target )') && homeReplay.includes('if ( !descended || y > 4 ) return;') && homeReplay.includes("root.setAttribute( 'data-home-motion-static', '' )") && homePage.includes('li:nth-child(2){animation-delay:.12s}') && homePage.includes('li:nth-child(3){animation-delay:.24s}'), 'Home-only viewport entrances, full-pass replay and preserved stagger');
assert.ok(closingCss.includes('.cb.home-close[data-closing-motion] .cb-eyebrow { animation: cb-eyebrow-enter .48s') && closingCss.includes('animation: cb-home-rule-enter .62s') && closingCss.includes('animation: cb-home-point-enter .5s ease .34s backwards') && closingCss.includes('animation-delay: .43s') && closingCss.includes('animation-delay: .52s') && closingCss.includes('animation: cb-home-action-rise .24s var(--ease-out) .62s backwards') && !/\.cb\.home-close[^\n]*\.cb-(?:title|lead)[^\n]*animation:/.test(closingCss), 'Restore original Home choreography; heading and lead remain static');
assert.ok((approvedShare.match(/data-public-dock-action=/g)||[]).length===3 && theme.includes('.public-share .ps-row [data-public-dock-action]:is(:hover,:active,[aria-expanded="true"])') && theme.includes('border: 2px solid var(--public-brand-green); box-shadow: none; background: var(--public-brand-lime)') && theme.includes('[data-public-dock-action]:focus-visible') && theme.includes('border: 2px solid var(--public-brand-green) !important; outline: 0 none !important; box-shadow: none !important') && theme.includes('[data-public-dock-action]:focus-visible::after') && theme.includes('block-size: 3px; border-radius: 2px; background: var(--public-control-focus)'), 'Owner-approved forest dock border only; no redundant focus ring; visible olive keyboard focus');
assert.ok(approvedShare.includes('className="ps-tip-slot"') && approvedShare.includes('.ps-tip-slot{display:flex;') && approvedShare.includes(".ps-tip[data-visible='true']{visibility:visible}") && approvedShare.includes('openMenu ? null : hoveredAction || focusedAction') && approvedShare.indexOf('className="ps-row"') < approvedShare.indexOf('className="ps-tip-slot"') && approvedShare.includes('hidden={ Boolean( openMenu ) }') && !approvedShare.includes('bottom:calc(100% + 9px)'), 'In-flow tooltip line cannot overlap the Stay Connected label or dock controls');
assert.ok(closing.includes('mask:var(--public-direction-arrow)') && closing.includes(':global(.cb-cta[data-wc-action]:dir(rtl)::after){scale:-1 1}') && closing.includes('<ActionLink className={ `cb-cta ${id}-cta` }') && closing.includes('prefers-reduced-motion:no-preference'),'Shared direction arrow, RTL and motion guard');
assert.ok(approvedShare.includes('usePublicMotionReveal( rootRef, true, !managedMotion )') && approvedShare.includes('data-home-motion-in') && read('src/pages/_app.tsx').includes("managedMotion={ router.pathname === '/' }") && approvedShare.includes('animation:ps-eyebrow-enter .48s') && approvedShare.includes('animation:ps-icon-enter .45s cubic-bezier(.16,1,.3,1) .12s') && approvedShare.includes('.ps-subscribe{animation-delay:.24s}') && approvedShare.includes('.ps-share-trigger{animation-delay:.36s}') && approvedShare.includes('@media(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){.ps-action:hover{translate:0 -2px}}'), 'Approved shared dock and fine-pointer lift');
const approvedReveal = read('src/hooks/usePublicMotionReveal.ts');
assert.ok(approvedReveal.includes('rect.top < window.innerHeight') && approvedReveal.includes('observer.disconnect()') && approvedReveal.includes("addEventListener( 'focusin', settle )") && approvedReveal.includes('prefers-reduced-motion: reduce'), 'Progressive motion settles without hiding first paint');
const approvedDocument = read('src/pages/_document.tsx');
assert.ok(approvedDocument.includes('id="wc-inter-font-face"') && approvedDocument.includes('public/fonts/inter-4.1.css') && approvedDocument.includes('rel="preload" href="/fonts/InterVariable-4.1.woff2"'), 'Reuse exact pinned Inter face and preload');
assert.ok(homePage.includes('rel="preload" as="image" href={ PUBLIC_BRAND_LOGO_URL }'), 'Prioritize only the existing Home brand artwork');
const optimizedAuth = read('src/lib/customerAuth.ts');
assert.ok(optimizedAuth.includes('refreshRevision === revision') && optimizedAuth.includes('currentMemorySession()'), 'Only current session revision may share refresh');
const optimizedProfile = read('src/lib/customerProfile.ts');
assert.ok(optimizedProfile.includes('profileReads.get( accessToken )') && optimizedProfile.includes('profileReads.delete( accessToken )') && optimizedProfile.includes("cache: 'no-store'") && optimizedProfile.includes("if ( signal || typeof window === 'undefined'"), 'Only in-flight same-token read sharing; independently cancellable calls unchanged');
const optimizedHeaders = read('customHttp.yml');
assert.ok(optimizedHeaders.includes('pattern: "/fonts/InterVariable-4.1.woff2"') && optimizedHeaders.includes('pattern: "/vendor/global-public.*.css"'), 'Immutable static assets only');

assert.ok(forms.includes('background-size:24px 2px;')&&forms.includes('border-style:dashed;background-color:var(--public-form-active-surface)')&&forms.includes('border-color:var(--public-brand-lime);border-style:solid;outline:0;')&&forms.includes('box-shadow:inset 0 -3px 0 var(--public-control-focus)!important;'),'Stable focus and non-colour validation');
assert.ok(theme.includes('public-form-spin')&&theme.includes('transform: scale(.98)')&&theme.includes('background:var(--public-form-disabled-surface)'),'Motion and distinct disabled action state');
assert.ok(read('src/pages/auth.tsx').includes("'Verify' : 'Send code'")&&read('src/pages/auth.tsx').includes('aria-busy={ busy || undefined }'),'Clear auth action and genuine busy indication');

// Every ordinary public customer task uses the Terms/Privacy measure; specialist
// forms share the unboxed surface without inheriting its narrow width.
for (const file of ['src/pages/auth.tsx','src/pages/checkout/index.tsx','src/pages/checkout/status.tsx','src/components/cart/CartPage.tsx','src/components/cart/CheckoutActive.tsx','src/components/cart/CheckoutDue.tsx','src/components/cart/CheckoutRequest.tsx','src/components/get/GetPage.tsx','src/components/orders/OrderServiceFrame.tsx','src/components/orders/OrderInvoiceChooser.tsx','src/components/orders/SubmitRequestForm.tsx','src/components/orders/SubmitRequestJourney.tsx','src/components/public/AppointmentPlanner.tsx','src/components/LegalAcceptanceStep.tsx']) assert.ok(read(file).includes('public-auth-task-container'), file + ': canonical task surface');
const ay = read('src/pages/elsewhere/arogya-yatra.tsx');
assert.ok(ay.includes('grid-template-columns:minmax(0,var(--public-task-measure))') && ay.includes('.ay-policies{max-width:var(--public-task-measure)'), 'Appointment parent and policy column use the shared measure');
assert.doesNotMatch(ay, /560px/, 'No obsolete narrower appointment column');
assert.doesNotMatch(read('src/pages/checkout/status.tsx'), /\\.co-card\\{[^}]*\\b(?:width|padding|border|border-radius|box-shadow|background)\\s*:/, 'Checkout status does not own an independent card');
assert.ok(forms.includes('.public-unboxed-surface,') && forms.includes('min-height:var(--public-cta-height)') && forms.includes('min-block-size:var(--public-cta-height)'), 'Shared unboxed role and canonical CTA height');
for (const name of ['EnergyCalculator','CbamPack','PermitTracker','Scope12Inventory']) assert.ok(read('src/components/greenLedger/' + name + '.tsx').includes('className="gl-form gl-no-print public-unboxed-surface"'), name + ': wide form adopts unboxed surface');
const travel = read('src/components/ElsewhereTravelAssistant.tsx');
assert.ok(travel.includes('className="eta-shell public-unboxed-surface"') && travel.includes('width:min(940px,100%)'), 'Travel keeps its existing specialist width but no decorative outer card');
assert.doesNotMatch(travel, /\\.eta-shell\\s*\\{[^}]*\\b(?:border|border-radius|box-shadow|background)\\s*:/, 'Travel outer appearance is shared');
