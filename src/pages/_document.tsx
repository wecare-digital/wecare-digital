import { Html, Head, Main, NextScript, type DocumentProps } from 'next/document';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { META } from '../config/analytics';
import { CONSENT_STORAGE_KEY, CONSENT_VERSION, isUntrackedRoute } from '../lib/consent';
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
 * Routes that get no Google Tag Manager, Meta Pixel or OpenAI pixel (list: UNTRACKED_ROUTE_PREFIXES in lib/consent.ts), with their sub-paths. The staff apps
 * keep Cognito tokens and customer data in the page, and /auth and /vault are customer sign-in
 * and file hand-off screens. The export renders this document once per route, so the decision
 * is made here from the route pattern. A link from a tracked page into one of these routes must
 * be a full page load (a plain <a>), or the already-loaded trackers stay in the document.
 */
/**
 * GOOGLE TAG GATEWAY (first-party serving) — OPT-IN, OFF BY DEFAULT.
 *
 * When NEXT_PUBLIC_GTM_GATEWAY_PATH is set to a measurement path (e.g. '/y9dq'),
 * the container, the gtm.js loader, and the noscript iframe are served from that
 * SAME-ORIGIN path instead of www.googletagmanager.com. The hosting edge must
 * reverse-proxy that path to <container>.fps.goog, forwarding viewer geo headers
 * (set up outside this repo: an Amplify Console rewrite of /<path>/<*> ->
 * https://GTM-TXZ8JT78.fps.goog/<*>, or an owner-managed CloudFront behavior).
 *
 * UNSET (the default) keeps the proven third-party loader below byte-for-byte, so
 * a missing or broken gateway can never take tracking down. Flip it on only after
 * the path answers `ok` at https://wecare.digital/<path>/?validate_geo=healthy.
 *
 * Same-origin means no CSP change is needed: script-src/img-src/frame-src 'self'
 * in customHttp.yml already permits it.
 */
const GTM_GATEWAY_PATH = ( process.env.NEXT_PUBLIC_GTM_GATEWAY_PATH ?? '' ).replace( /\/+$/, '' );

/**
 * Google Consent Mode v2 defaults, denied for every signal.
 *
 * MEASURED 2026-10-27: while all four signals are denied, the container's Google
 * tag (AW-18396505964, which also carries GA4 G-6GW8JXKKT7) sends NOTHING, not
 * even cookieless pings. Granting any one signal makes it send.
 * The consent banner (components/CookieConsent.tsx, state in lib/consent.ts) calls
 * gtag('consent', 'update', ...) on a visitor's choice; for a returning visitor the
 * stored choice is applied right after the defaults below, before the container loads.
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
(function(c){if(!c)return;var a=c.analytics?'granted':'denied',d=c.advertising?'granted':'denied';
gtag('consent','update',{analytics_storage:a,ad_storage:d,ad_user_data:d,ad_personalization:d});})(window.__wcConsent);
`.trim();
/**
 * CONSENT CORE: runs first in <head> on every tracked route, before any tracker.
 * Reads the stored choice (lib/consent.ts documents the record) into window.__wcConsent, and
 * exposes window.wcAds(fn): the Meta and OpenAI loaders below register through it, so they run
 * only once ADVERTISING consent is granted: immediately for a returning visitor who granted it,
 * otherwise when the banner calls window.wcGrantAds(). Until then neither pixel is initialised,
 * downloaded or fired. Blocked events are not replayed after a later grant.
 */
const consentCore = `
(function(w){var s=null;
try{var r=JSON.parse(w.localStorage.getItem('${CONSENT_STORAGE_KEY}'));
if(r&&r.v===${CONSENT_VERSION}&&typeof r.t==='string'&&typeof r.analytics==='boolean'&&typeof r.advertising==='boolean')s=r}catch(e){}
w.__wcConsent=s;var on=!!(s&&s.advertising),q=[];
w.wcAds=function(f){on?f():q.push(f)};
w.wcGrantAds=function(){if(on)return;on=true;var f=q.splice(0);for(var i=0;i<f.length;i++){try{f[i]()}catch(e){}}};
})(window);
`.trim();

// When the gateway is on, src becomes '<path>?id=<container>&l=<layer>' on this origin;
// when off, it stays the canonical 'https://www.googletagmanager.com/gtm.js?id=<container>...'.
// The '?id=' prefix carries the container id to the gateway exactly as GTM's own loader does.
const GTM_SRC_BASE = GTM_GATEWAY_PATH
  ? `${GTM_GATEWAY_PATH}?id=`
  : 'https://www.googletagmanager.com/gtm.js?id=';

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
j.async=true;j.src='${GTM_SRC_BASE}'+i+dl;f.parentNode.insertBefore(j,f);
})(w,d,'script','dataLayer','${GTM_ID}');}
function idle(){'requestIdleCallback' in w?w.requestIdleCallback(go,{timeout:3000}):setTimeout(go,1);}
function arm(){var done=0,ev=['pointerdown','keydown','touchstart','scroll'];function fire(){if(done)return;done=1;
ev.forEach(function(e){w.removeEventListener(e,fire,true)});idle();}
ev.forEach(function(e){w.addEventListener(e,fire,{capture:true,passive:true})});setTimeout(fire,${ TAG_FALLBACK_MS });}
d.readyState==='complete'?arm():w.addEventListener('load',arm,{once:true});})(window,document);
`.trim();

/**
 * META PIXEL — the ONE browser Pixel on this property.
 *
 * Same argument as the GOOGLE TAGS note above: a second loader anywhere would
 * double-count every PageView, so the base code lives here and nowhere else. Do not add
 * an fbq snippet to a page or a component.
 *
 * The Facebook JS SDK (FB.init) that _app.tsx used to load on staff pages is removed; it was a
 * different asset and sent no pixel events.
 *
 * Only META.pixelId is interpolated. META.datasetId is the server-side Conversions API
 * destination and must never appear in browser code or be passed to fbq().
 *
 * Set NEXT_PUBLIC_META_PIXEL_ID to '' to disable the Pixel at build time.
 *
 * Gated behind advertising consent (see consentCore): the whole snippet below runs inside wcAds(),
 * so the stub, init and PageView wait for the grant. There is no <noscript> image fallback: without
 * JavaScript a visitor cannot give consent, so nothing may load for them.
 */
// Deferred like the GTM loader: the fbq stub, init and PageView run now and queue, and only the
// fbevents.js download waits (first interaction or 5 s after `load`), so no queued event is lost.
const pixelBootstrap = `
wcAds(function(){
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];function go(){t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}
function idle(){'requestIdleCallback' in f?f.requestIdleCallback(go,{timeout:3000}):setTimeout(go,1)}
function arm(){var done=0,ev=['pointerdown','keydown','touchstart','scroll'];function fire(){if(done)return;done=1;
ev.forEach(function(e){f.removeEventListener(e,fire,true)});idle()}
ev.forEach(function(e){f.addEventListener(e,fire,{capture:true,passive:true})});setTimeout(fire,${ TAG_FALLBACK_MS })}
b.readyState==='complete'?arm():f.addEventListener('load',arm,{once:!0})}(window,document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${META.pixelId}');
fbq('track', 'PageView');
});
`.trim();

/**
 * OPENAI PIXEL — one browser Pixel, same single-loader rule as the Meta Pixel above.
 *
 * The snippet is OpenAI's own, with debug off, deferred like the Meta Pixel: the oaiq stub and init queue
 * now, and only the oaiq.min.js download waits (first interaction or 5 s after `load`). It loads from bzrcdn.openai.com, so no DNS
 * record is needed. The pixel id is public. The Conversions API key is a server-side secret and
 * must never appear in this repo or in browser code.
 * Set NEXT_PUBLIC_OPENAI_PIXEL_ID to '' to disable it at build time.
 *
 * Re-enabled on owner decision 2026-12-17, overriding #3443. Gated behind advertising consent
 * (see consentCore): until it is granted window.oaiq is a no-op stub, so the GTM tag that needs
 * window.oaiq cannot throw and nothing is queued. The grant swaps the stub for the real loader.
 */
const OPENAI_PIXEL_ID = process.env.NEXT_PUBLIC_OPENAI_PIXEL_ID ?? 'SeJnm9pfoyex1LyNkDzsbM';
const openaiPixelBootstrap = `
window.oaiq=function(){};window.oaiq.__wcStub=1;
wcAds(function(){window.oaiq=void 0;
!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;
function go(){var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f)}
function idle(){'requestIdleCallback' in w?w.requestIdleCallback(go,{timeout:3000}):setTimeout(go,1)}
function arm(){var done=0,ev=['pointerdown','keydown','touchstart','scroll'];function fire(){if(done)return;done=1;
ev.forEach(function(e){w.removeEventListener(e,fire,true)});idle()}
ev.forEach(function(e){w.addEventListener(e,fire,{capture:true,passive:true})});setTimeout(fire,${ TAG_FALLBACK_MS })}
d.readyState==='complete'?arm():w.addEventListener('load',arm,{once:!0})}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");
oaiq("init",{pixelId:"${OPENAI_PIXEL_ID}",debug:false});
});
`.trim();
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

export default function Document ( { __NEXT_DATA__ }: DocumentProps ) {
  const tracked = !isUntrackedRoute( __NEXT_DATA__.page );
  const gtmId = tracked ? GTM_ID : '';
  const pixelId = tracked ? META.pixelId : '';
  const openaiPixelId = tracked ? OPENAI_PIXEL_ID : '';
  return (
    <Html lang="en" dir="ltr">
      <Head>
        {/* Asset guard still listens before deferred build files can fail. */}
        <script dangerouslySetInnerHTML={ { __html: deploySkewGuard } } />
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
        { tracked ? <script dangerouslySetInnerHTML={ { __html: consentCore } } /> : null }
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
        {/* After the GTM block on purpose, so Consent Mode still runs first. */ }
        { pixelId ? (
          <>
            <link rel="preconnect" href="https://connect.facebook.net" />
            <script dangerouslySetInnerHTML={ { __html: pixelBootstrap } } />
          </>
        ) : null }
        { openaiPixelId ? (
          <script dangerouslySetInnerHTML={ { __html: openaiPixelBootstrap } } />
        ) : null }
      </Head>
      <body>
        {/* No <noscript> GTM iframe or Meta image: without JavaScript there is no consent UI and no Consent Mode default. */}
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
