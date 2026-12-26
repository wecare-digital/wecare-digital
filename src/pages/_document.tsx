import { Html, Head, Main, NextScript, type DocumentProps } from 'next/document';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { googleConsentRestoreSnippet, isUntrackedRoute } from '../lib/consent';
import { MATERIAL_SYMBOLS_STYLESHEET, USE_PINNED_MATERIAL_SYMBOLS } from '../config/materialSymbols';

/**
 * Custom Document — Security meta tags + Google Tag Manager.
 *
 * NOTE: Content-Security-Policy should be configured at the hosting layer
 * (CloudFront response headers policy) rather than as a meta tag, since
 * this app uses output: 'export' (static site) and has many external
 * dependencies (Cognito, Razorpay, GA, Facebook SDK, etc.).
 *
 * GOOGLE TAGS — single-layer policy.
 * Google tracking on this property is delivered EXCLUSIVELY through the GTM
 * container below. Do not add a direct gtag.js / GA4 / Google Ads snippet
 * here or in any page: the container already fires GA4 (authoritative
 * Measurement ID G-6GW8JXKKT7) and Google Ads (AW-18396505964). Adding a
 * direct tag alongside the container double-counts every pageview and
 * conversion — which is the exact defect the old wecare.digital property had.
 * Which GA4 id the container fires is configured in Tag Manager (out of repo),
 * so updating it is a GTM-side action, not a code change here.
 *
 * Set NEXT_PUBLIC_GTM_ID to '' to disable all Google tracking at build time.
 */
const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID ?? 'GTM-TXZ8JT78';

// Reuse the pinned stylesheet's exact face declaration in the static HTML.
// Avoid an extra render-blocking request without changing the font or fallback.
const INTER_FACE = readFileSync( join( process.cwd(), 'public/fonts/inter-4.1.css' ), 'utf8' )
  .replace( "url('./InterVariable-4.1.woff2')", "url('/fonts/InterVariable-4.1.woff2')" );

// Exact provider WOFF2 and face/class rules, served without a cross-origin CSS round trip.
const MATERIAL_SYMBOLS_FACE = USE_PINNED_MATERIAL_SYMBOLS
  ? readFileSync( join( process.cwd(), 'public/fonts/material-symbols-rounded-v392.css' ), 'utf8' )
  : '';

/**
 * Routes that get no Google Tag Manager and no Meta Pixel, with their sub-paths. The staff apps
 * keep Cognito tokens and customer data in the page, and /auth and /vault are customer sign-in
 * and file hand-off screens. The export renders this document once per route, so the decision
 * is made here from the route pattern. A link from a tracked page into one of these routes must
 * be a full page load (a plain <a>), or the already-loaded trackers stay in the document.
 */
// isUntrackedRoute lives in lib/consent.ts, shared with the consent banner.

/**
 * GOOGLE TAG GATEWAY (first-party serving), ON by default at /xnsn.
 *
 * The container's gtm.js is requested from the SAME-ORIGIN measurement path (https://wecare.digital/xnsn/?id=GTM-...)
 * instead of www.googletagmanager.com. CloudFront distribution E3S985W8REDBY8 (stack wecare-gen3-front-door-prod,
 * tools/gen3-front-door/generate.py) proxies /xnsn and /xnsn/* to GTM-TXZ8JT78.fps.goog and forwards the viewer geo
 * headers. Google answers `/xnsn/?id=` and `/xnsn/gtm.js?id=`; it 404s the bare `/xnsn?id=` (the edge adds the slash).
 *
 * There is still exactly ONE loader. If the gateway request fails (edge not deployed yet, Google outage), the same
 * loader asks googletagmanager.com for the same container. That fallback runs only after a failed load, so the
 * container has not started and the single 'gtm.js' dataLayer event is not pushed twice.
 *
 * The noscript iframe stays on googletagmanager.com: the gateway has no ns.html (Google answers 404 there).
 * Set NEXT_PUBLIC_GTM_GATEWAY_PATH to '' to switch the gateway off, or to another path if the Google setting changes.
 * The path must equal GTM_GATEWAY_PATH in tools/gen3-front-door/generate.py.
 *
 * Same-origin means no CSP change is needed: script-src/connect-src/img-src 'self' in customHttp.yml cover it, and
 * script-src already lists www.googletagmanager.com for the fallback.
 */
const GTM_GATEWAY_PATH = ( process.env.NEXT_PUBLIC_GTM_GATEWAY_PATH ?? '/xnsn' ).replace( /\/+$/, '' );

/**
 * Google Consent Mode v2 defaults, denied for every signal.
 *
 * MEASURED 2026-10-27: while all four signals are denied, the container's Google
 * tag (AW-18396505964, which also carries GA4 G-6GW8JXKKT7) sends NOTHING, not
 * even cookieless pings. Granting any one signal makes it send. The consent banner
 * (components/ConsentBanner.tsx, lib/consent.ts) sends the update on Accept and Reject, and the
 * snippet appended below re-applies a stored grant before the container loads:
 *
 *   gtag('consent', 'update', { analytics_storage: 'granted', ... })
 *
 * Override the default with NEXT_PUBLIC_ANALYTICS_CONSENT_DEFAULT=granted
 * only if you have established a lawful basis for doing so.
 */
const CONSENT_DEFAULT =
  process.env.NEXT_PUBLIC_ANALYTICS_CONSENT_DEFAULT === 'granted' ? 'granted' : 'denied';

const consentBootstrap = `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', {
  ad_storage: '${CONSENT_DEFAULT}',
  ad_user_data: '${CONSENT_DEFAULT}',
  ad_personalization: '${CONSENT_DEFAULT}',
  analytics_storage: '${CONSENT_DEFAULT}',
  wait_for_update: 500
});
${googleConsentRestoreSnippet}
`.trim();

// Gateway on: '<path>/?id=<container>&l=<layer>' on this origin. Off: 'https://www.googletagmanager.com/gtm.js?id=...'.
// The same canonical URL is the one-shot fallback when the gateway request fails to load.
const GTM_CANONICAL_SRC = 'https://www.googletagmanager.com/gtm.js?id=';
const GTM_SRC_BASE = GTM_GATEWAY_PATH ? `${GTM_GATEWAY_PATH}/?id=` : GTM_CANONICAL_SRC;
// FIRST INTERACTION, OR 5 s AFTER `load` (Phase 10, 11 Dec 2026). Both third-party loaders below wait for
// the visitor's first pointerdown/keydown/touchstart/scroll after `load`, falling back to 5 s, then
// still yield to idle time. Mobile lab (DevTools throttling, median of 3): TBT 434 -> 30 ms, TTI
// 9.75 -> 3.64 s, Lighthouse 88 -> 99. Nothing is dropped: dataLayer pushes and fbq calls queue until
// the scripts arrive; only a visitor who leaves within 5 s of load without interacting is not counted.
const TAG_FALLBACK_MS = 5000;
// DEFERRED UNTIL THE PAGE HAS LOADED (2026-10-27 audit). The container and the tags it pulls in
// are about 590 KB of third-party script that competed with the LCP on every public page. It now
// starts after the window `load` event, in idle time (at most 3 s later). Consent Mode still runs
// first: consentBootstrap stays synchronous, and anything pushed to dataLayer before the container
// arrives is queued and processed when it does.
const gtmLoader = `
(function(w,d){function go(){(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});
var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';
j.async=true;j.src='${GTM_SRC_BASE}'+i+dl;
${ GTM_GATEWAY_PATH ? `j.onerror=function(){j.onerror=null;var k=d.createElement(s);k.async=true;k.src='${GTM_CANONICAL_SRC}'+i+dl;f.parentNode.insertBefore(k,f);};` : '' }
f.parentNode.insertBefore(j,f);
})(w,d,'script','dataLayer','${GTM_ID}');}
function idle(){'requestIdleCallback' in w?w.requestIdleCallback(go,{timeout:3000}):setTimeout(go,1);}
function arm(){var done=0,ev=['pointerdown','keydown','touchstart','scroll'];function fire(){if(done)return;done=1;
ev.forEach(function(e){w.removeEventListener(e,fire,true)});idle();}
ev.forEach(function(e){w.addEventListener(e,fire,{capture:true,passive:true})});setTimeout(fire,${ TAG_FALLBACK_MS });}
d.readyState==='complete'?arm():w.addEventListener('load',arm,{once:true});})(window,document);
`.trim();

/**
 * META PIXEL and OPENAI PIXEL: NOT LOADED HERE, on purpose.
 *
 * Both load from src/lib/consent.ts (loadAdPixels), only after the visitor accepts in the consent
 * banner, with one init each. Nothing in this document may call fbq() or oaiq(), or add an
 * fbevents.js / oaiq.min.js loader or the Meta noscript image, because those would run before any
 * choice exists. scripts/check_consent_gated_pixels.mjs enforces this. Do not re-add a loader
 * to a page or component either: a second loader double-counts every PageView.
 */
/**
 * dir IS DECLARED, not left to the user agent. SupportWidget rewrites it to "rtl" when a
 * visitor picks Arabic, Persian, Hebrew, Urdu, Pashto or Sindhi, and back to "ltr"
 * otherwise. Stating the default in the served HTML means the document says which direction
 * it is in rather than depending on a browser default - the same argument as declaring
 * color-scheme instead of letting a browser infer one.
 */
/**
 * DEPLOY-SKEW GUARD: one reload when the page's own build files fail to load.
 *
 * Every Amplify deploy replaces the whole export, so the previous build's /_next/static/ files
 * stop existing the moment it lands. A visitor whose HTML arrived just before that then asks
 * for files that are gone, the scripts fail, and the page stays un-hydrated: no menu, no
 * language panel, no checkout. This was caught live on 2026-10-26, when a deploy landed
 * mid-audit and both Chromium and WebKit refused the old _buildManifest.js. This branch
 * deploys many times an hour, so the window keeps reopening.
 *
 * Reloading fetches fresh HTML (HTML revalidates on every request and each deploy clears the
 * CDN cache, see customHttp.yml) that names the new files. That is the
 * fix rather than Amplify's skew protection, which pins a browser to the deployment it first
 * loaded - the stale-after-deploy behaviour PR #1467 removed the cache layer to get rid of.
 *
 * BOUNDED FOUR WAYS, so it can never loop or cost anyone their work:
 *   - only files under this origin's /_next/static/ count; a third-party failure never reloads
 *   - only before the visitor's first interaction (pointer, key, touch, input or change, which
 *     also covers autofill): once anyone has started using the page, nothing reloads it, so no
 *     typed input can be thrown away
 *   - only until the window load event, which ends it even with no interaction at all
 *   - once per tab session (sessionStorage); a clean load clears the flag, and if storage is
 *     unavailable it does nothing at all
 * DOES THE RELOAD DOUBLE-COUNT A PAGE VIEW? Measured, not assumed, on 2026-10-26 and -27:
 * simulated mid-deploy loads of the live home page in Chromium, WebKit and Firefox, cold and warm
 * cache, plus 12 in a Chromium with an ordinary user agent and no automation flags (default
 * headless Chromium never fired the Pixel at all). The first build file failed 290-610ms in, every
 * time before either tracker had sent anything: the Meta Pixel's PageView went out at 647-905ms,
 * after its library loaded. GA4 sent nothing at all: Google's tag server answers 404 for the
 * container's GA4 measurement ID (docs/execution/change-authority-matrix.md, 2026-10-27).
 * With this guard active no tab sent two page views. A duplicate would need a page view to beat a
 * same-origin 404, which never happened, so no suppression code is warranted. When GA4 is
 * reconnected, re-measure: its timing has never been observed on this site.
 * Resource errors do not bubble, so the listener is on the capture phase. This is the first
 * script in the head. Next's three stylesheet preload hints are emitted above it, but a fetch
 * fails asynchronously, after this inline script has run, and the stylesheet and script tags
 * those hints point at all come after it in the document anyway.
 */
const deploySkewGuard = `
(function(){
  var KEY='wc-build-reload',failed=false,used=false,base=location.origin+'/_next/static/';
  var INTERACT=['pointerdown','keydown','touchstart','input','change'];
  function onUse(){used=true;}
  function onError(e){
    var t=e.target,u=t&&(t.tagName==='SCRIPT'?t.src:(t.tagName==='LINK'?t.href:''));
    if(!u||u.indexOf(base)!==0)return;
    failed=true;
    if(used)return;
    try{if(sessionStorage.getItem(KEY))return;sessionStorage.setItem(KEY,'1');}catch(x){return;}
    location.reload();
  }
  window.addEventListener('error',onError,true);
  for(var i=0;i<INTERACT.length;i++)window.addEventListener(INTERACT[i],onUse,true);
  window.addEventListener('load',function(){
    window.removeEventListener('error',onError,true);
    for(var j=0;j<INTERACT.length;j++)window.removeEventListener(INTERACT[j],onUse,true);
    if(!failed){try{sessionStorage.removeItem(KEY);}catch(x){}}
  });
})();
`.trim();

/**
 * MAIN STYLESHEET FALLBACK. /vendor/global-public.<hash>.css is renamed by every build that
 * changes it, so HTML from the previous release asks for a file that no longer exists and the
 * page renders unstyled (seen in the access logs on 26 Dec 2026). The guard above only watches
 * /_next/static/. This loads the stable, never-cached alias right where the failed link sits, so
 * the cascade order is kept and nothing reloads. The link precedes this script and blocks it, so
 * it has already loaded or failed here; the load listener is the second look.
 */
const stylesheetFallback = `
(function(){
  function check(){
    var links=document.querySelectorAll('link[rel="stylesheet"][href^="/vendor/global-"]');
    for(var i=0;i<links.length;i++){
      var l=links[i],h=l.getAttribute('href'),a=h.replace(/\\.[0-9a-f]{64}\\.css$/,'.css');
      var ok=false;try{ok=l.sheet.cssRules.length>0;}catch(x){}
      if(a===h||ok||l.getAttribute('data-fallback'))continue;
      l.setAttribute('data-fallback','1');
      var n=document.createElement('link');n.rel='stylesheet';n.href=a;
      l.parentNode.insertBefore(n,l.nextSibling);
    }
  }
  check();
  window.addEventListener('load',check);
})();
`.trim();

export default function Document ( { __NEXT_DATA__ }: DocumentProps ) {
  const tracked = !isUntrackedRoute( __NEXT_DATA__.page );
  const gtmId = tracked ? GTM_ID : '';
  return (
    <Html lang="en" dir="ltr">
      <Head>
        {/* Asset guard still listens before deferred build files can fail. */}
        <script dangerouslySetInnerHTML={ { __html: deploySkewGuard } } />
        <script dangerouslySetInnerHTML={ { __html: stylesheetFallback } } />
        <meta httpEquiv="X-Content-Type-Options" content="nosniff" />
        {/* THERE IS DELIBERATELY NO X-Frame-Options META TAG HERE. Browsers honour XFO
            only as an HTTP header and ignore the meta form entirely, so it provided zero
            clickjacking protection while logging "X-Frame-Options may only be set via an
            HTTP header" to the console on EVERY page load of the site. That error was
            measured on /, /hilos/, /atmos/nano-climate/ and /contact/, and it was the single
            known failing assertion in the browser harness - a real error permanently
            occupying the channel that exists to surface real errors.
            The protection itself is not lost: customHttp.yml sets the actual header
            (X-Frame-Options: SAMEORIGIN) under customHeaders for every path, and that is
            what ships, because the app is a static export and Next's own headers() never
            runs. Do not re-add this as a meta tag; to change the policy, edit customHttp.yml.
            Note for future comments here: a JSX comment cannot contain a glob like the
            one in that customHeaders pattern, because the slash-star sequence closes the
            comment and the build fails with "Unterminated string constant". */}
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        {/* Public product is intentionally light-only. Make that explicit so browsers and
            WebViews do not infer a dark control palette against the fixed light UI. */}
        <meta name="color-scheme" content="light" />
        {/* Pinned, same-origin Inter v4.1; keep the established family and fallback chain.
            Local font delivery works in isolated snapshots and native WebViews. */ }
        {/* Preload only on wide viewports. On a throttled mobile link the 352 KB font competed with the
            render-blocking CSS and delayed LCP by about 290 ms (Phase 9 lab, median of 3); the face is
            font-display:swap, so mobile text paints in the fallback either way. On desktop the preload
            lands Inter before first paint, so no swap is visible there. */ }
        <link rel="preload" href="/fonts/InterVariable-4.1.woff2" as="font" type="font/woff2" crossOrigin="anonymous" media="(min-width: 768px)" />
        <style id="wc-inter-font-face">{ INTER_FACE }</style>
        {/* Identical Google subset, now same-origin. Preserve the provider fallback
            if a future icon is added before the pinned subset is updated. */}
        { USE_PINNED_MATERIAL_SYMBOLS ? (
          <style id="wc-material-symbols">{ MATERIAL_SYMBOLS_FACE }</style>
        ) : (
          <>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
            <link href={ MATERIAL_SYMBOLS_STYLESHEET } rel="stylesheet" />
          </>
        ) }
        { gtmId ? (
          <>
            {/* Consent Mode v2 must run BEFORE the container loads. */ }
            <script dangerouslySetInnerHTML={ { __html: consentBootstrap } } />
            {/* Preconnect only helps the third-party host; first-party serving is same-origin. */ }
            { GTM_GATEWAY_PATH ? null : (
              <link rel="preconnect" href="https://www.googletagmanager.com" />
            ) }
            <script dangerouslySetInnerHTML={ { __html: gtmLoader } } />
          </>
        ) : null }
      </Head>
      <body>
        { gtmId ? (
          <noscript
            dangerouslySetInnerHTML={ {
              __html:
                `<iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}"` +
                ` height="0" width="0" style="display:none;visibility:hidden"></iframe>`,
            } }
          />
        ) : null }
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
