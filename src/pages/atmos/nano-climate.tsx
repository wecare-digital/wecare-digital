/**
- Nano Climate public product page
- Bharat Air + Weather Insights, by WECARE.DIGITAL
 *
- DELIBERATELY CLEAR. The page is the hero - the tag, the rotating line beneath it and
- the Climate Clock beside them - followed by the live Nano Climate section. That is the
- owner's call, and it is still the honest one: no MARKETING copy is invented here.
- Nothing in this repository describes what Nano Climate does beyond the capabilities the
- rotating words name, so the section below the hero adds no new claims of its own -
- it shows real fetched air and weather data, or nothing at all when it has none.
 *
- The hero names the live capabilities surfaced by this page: Air, Weather, Forecast,
- Conditions, History and Daylight. Its eyebrow and pill use the shared public hero styles.
 *
- The hero is the shared RotatingHero, as on Relay OS, so the two pages animate identically:
- measured width so the pill resizes instead of snapping, a pale tint with a
- saturated dot of the same hue swapping with the word, and the same easing and
- 2400ms interval. The four tint/dot pairs are reused verbatim from that page - no
- new colours were introduced for this page, and the hues map cleanly onto the
- subjects (green air, blue weather, purple forecast, amber solar).
 *
- ROUTING: _app.tsx keeps an EXACT-MATCH public route allowlist. '/atmos/nano-climate' is
- registered there. Without that entry this page would render an empty body with
- HTTP 200 - a 404 that does not look like one. next.config.js also sets
- trailingSlash, so the URL is /atmos/nano-climate/ with the slash.
 *
- The Climate Clock wrapper passed as RotatingHero's `visual` MUST stay inline in this return
- tree. styled-jsx only attaches its scoping class to elements it can statically see
- there, which is what lets .vl-hero-visual below style it; lifting it into a variable
- or a child component silently drops those rules.
 *
- Every class is vl- prefixed, following pp- on the Relay OS page and ft- in the
- Footer. The globally imported src/styles/*.css declares unscoped rules for generic
- names, and styled-jsx does not shield a page from those.
 */

import React from 'react';
import PageMeta from '../../components/PageMeta';
import Breadcrumbs from '../../components/Breadcrumbs';
import RotatingHero from '../../components/RotatingHero';
import VayuLokClimateClock from '../../components/VayuLokClimateClock';
import type { ClimateClockSnapshot } from '../../components/VayuLokLive.types';
import VayuLokLive from '../../components/VayuLokLive';
import MetaCatalogView from '../../components/MetaCatalogView';

/*
- SOCIAL CARD. This page uses the sitewide square brand card from _app.tsx
- (o/stream/media/m/wecare-digital.png, 1080x1080, twitter:card 'summary'). A Nano Climate-specific
- 1200x630 card at o/stream/media/m/vayulok-social.png was wired here but never uploaded, so
- every share of /atmos/nano-climate/ advertised an og:image that redirected to the home page (checked
- 2026-10-25). Pass PageMeta an `image` again once that object exists in the bucket.
 */

/*
- STRUCTURED DATA. Only a WebApplication node that accurately describes the live Nano Climate app.
- There is deliberately NO FAQPage here: the visible "About Nano Climate" FAQ was removed from the
- page, and FAQ structured data must only mark up content that is actually present (the sitewide
- FAQ schema was removed earlier for exactly that reason).
 *
- The Offer stays at price 0 although the catalog lists Nano Climate Standard at ₹99.00 (#1449): it
- describes the web app on this page, which is free to use and takes no payment. Putting ₹99
- here would mark up a price this page neither shows nor charges.
 */
function vayulokJsonLd(): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      '@id': 'https://wecare.digital/atmos/nano-climate/#webapp',
      name: 'Nano Climate',
      alternateName: 'Nano Climate by WECARE.DIGITAL',
      url: 'https://wecare.digital/atmos/nano-climate/',
      applicationCategory: 'HealthApplication',
      operatingSystem: 'Web Browser',
      description: 'Air and weather insights for Bharat: live air quality, weather, a 96-hour forecast and recent history for a chosen location.',
      inLanguage: 'en-IN',
      isAccessibleForFree: true,
      provider: { '@id': 'https://wecare.digital/#organization' },
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    },
  ];
}

// Required provider attribution is not suppressed.
// The development flag enables location-data safeguards only. The shared hero is unconditional.
const atlasEnabled = process.env.NEXT_PUBLIC_NANO_CLIMATE_ATLAS === 'true';

const VayuLokPage: React.FC = () => {
  const [ mode, setMode ] = React.useState<'air' | 'weather'>( 'air' );
  const [ clockData, setClockData ] = React.useState<ClimateClockSnapshot | null>( null );

  const capabilityWords = {
    air: { word: 'Air', tint: '#e0f7c8', dot: '#3da35a' },
    weather: { word: 'Weather', tint: '#dbeafe', dot: '#2563eb' },
    forecast: { word: 'Forecast', tint: '#ede9fe', dot: '#9849e8' },
    conditions: { word: 'Conditions', tint: '#e0f7c8', dot: '#3da35a' },
    history: { word: 'History', tint: '#fef9c3', dot: '#ca8a04' },
    daylight: { word: 'Daylight', tint: '#fef9c3', dot: '#ca8a04' },
  };
  // The selected mode owns the headline; never rotate into the other mode.
  const cycleWords = [ mode === 'weather' ? capabilityWords.weather : capabilityWords.air ];

  return (
    <>
      {/* THIS PAGE'S TITLE AND DESCRIPTION WERE THE THINNEST ON THE SITE, measured against
          the other fourteen public routes. The title was "Nano Climate by WECARE.DIGITAL" - 25
          characters, where the product pages run 52-68 - and the description was "Nano Climate -
          Bharat Air Insights, by WECARE.DIGITAL." at 53 characters, which restates the
          brand name twice and tells a reader nothing. Every other page follows one house
          pattern: "<Name> by WECARE.DIGITAL - <what it does>".
          The wording below is assembled from copy already committed elsewhere in the repo
          rather than invented: "Bharat air and weather insights" is this route's own
          entry in PUBLIC_PAGE_META in _app.tsx.
          DELIBERATELY NOT LISTING Pollen OR Heatmap even though the hero rotates both -
          docs/grahak-os-handoff.md records that neither has an endpoint wired, and a meta
          description is the wrong place to promise an unbuilt feature. Solar is left out on
          the same caution. Add them here when they are real. */}
      <MetaCatalogView
        productId="native:vayulok"
        variantId="e458f22c-bf73-42fe-8b00-9415e3561f59"
        name="Nano Climate"
        value={ 99 }
      />
      <PageMeta
        title="Nano Climate — Bharat air and weather insights | WECARE.DIGITAL"
        description="Nano Climate by WECARE.DIGITAL — live air quality, weather, forecasts, history and daylight for a chosen location."
        path="/atmos/nano-climate/"
        jsonLd={ vayulokJsonLd() }
      />

      <main className="vl-page">
        <RotatingHero
          insideMain
          mobileFoundation
          compact
          ariaLabel="Nano Climate"
          badgeLabel="Nano Climate by WECARE.DIGITAL"
          frame="Intelligence for"
          words={ cycleWords }
          pillKey={ mode }
          sub="Environmental data, real-time observations and predictive insights."
          visual={ (
            <div className="vl-hero-visual">
              <VayuLokClimateClock data={ clockData } />
            </div>
          ) }
        >
          {/* THE VISIBLE BREADCRUMB mirroring _app.tsx's BreadcrumbList for /atmos/nano-climate/:
              Home -> 'Nano Climate' (the exact PUBLIC_PAGE_META name). Rendered as the hero's
              child, directly under the hero copy (RotatingHero owns the single h1). No
              page-level BreadcrumbList is emitted here: _app.tsx owns the single one for this
              PUBLIC_PAGE_META route, and this page's own WebApplication JSON-LD is unchanged. */}
          <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: 'Nano Climate' } ] } />
        </RotatingHero>
        <VayuLokLive mode={ mode } onModeChange={ setMode } onClimateClockChange={ setClockData } atlas={ atlasEnabled } />
      </main>

      <style jsx global>{`
        /* Only Nano Climate; preserve the shared hero and other routes.
           Keep the shell's header clearance; reduce the surplus inner whitespace. */
        main.vl-page > .rh-shell.is-compact > .rh-layout{padding-block-start:40px;padding-block-end:24px;max-width:calc(var(--public-content-max) + var(--public-safe-gutter-left) + var(--public-safe-gutter-right))}
        @media(max-width:1024px){
          main.vl-page > .rh-shell.is-compact > .rh-layout{padding-block-start:32px}
          main.vl-page > .rh-shell.is-compact .rh-split{gap:32px}
        }
        @media(max-width:767px){
          main.vl-page > .rh-shell.is-compact > .rh-layout{padding-block-start:24px;padding-block-end:20px}
          main.vl-page > .rh-shell.is-compact .rh-split{gap:24px}
        }
        html:has(main.vl-page),main.vl-page,main.vl-page *{scrollbar-color:var(--public-brand-lime,#d1f470) #fff!important}
        html:has(main.vl-page)::-webkit-scrollbar-thumb,main.vl-page *::-webkit-scrollbar-thumb{background:var(--public-brand-lime,#d1f470)!important;border-radius:999px}
        @media(min-width:1025px){main.vl-page > .rh-shell.is-compact .rh-split{grid-template-columns:minmax(0,1.2fr) minmax(0,460px);gap:clamp(24px,4vw,68px)}}
        main.vl-page .vl-live-connected-workspace .public-picker-trigger{background:transparent;border-radius:0;border-bottom:2px solid var(--public-search-underline);padding:8px 0;font-size:17px;font-weight:600;min-height:52px}
        main.vl-page .vl-live-connected-workspace .public-picker-count,main.vl-page .vl-live-connected-workspace .public-picker-footer{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
        main.vl-page .vl-live-connected-workspace .public-lime-arrow{width:36px;height:36px;flex-basis:36px}
        main.vl-page .vl-live-connected-workspace .public-picker-search{background:#fff;border-radius:0;border-bottom:1px solid var(--public-hairline)}
        main.vl-page .vl-live-connected-workspace .public-picker-panel{background:#fff;border-radius:8px;box-shadow:0 8px 24px #173c1920;padding:8px}
        main.vl-page .vl-live-connected-workspace .public-picker-list button{background:#fff;min-height:48px;font-size:16px}
        main.vl-page .vl-live-connected-workspace .public-picker-list button:is(:hover,.is-active,[aria-selected=true]){background:var(--public-brand-lime)}
        main.vl-page .vl-live-connected-workspace .public-picker.is-compact-currency .public-picker-label{display:flex;flex-direction:column;align-items:flex-start;gap:4px;white-space:normal;overflow:visible}
        main.vl-page .vl-live-connected-workspace .public-picker-currency-name{white-space:normal;overflow:visible;text-overflow:clip}
        /* Hero spacing is tightened for this route only; the shared hero and Home are untouched. */
        main.vl-page .rh-shell{padding-top:72px}
        main.vl-page .rh-layout{padding-top:32px}
        @media(max-width:767px){main.vl-page .rh-shell{padding-top:96px}main.vl-page .rh-layout{padding-top:16px;gap:32px}}
        @media(forced-colors:active){html:has(main.vl-page),main.vl-page,main.vl-page *{scrollbar-color:auto!important}}
      `}</style>
      <style jsx>{`
        /* Auth uses the same compact shared hero and public content measure.
           No climate application grid or reading tokens constrain this hero. */
        .vl-hero-visual{min-width:0;width:100%;display:flex;justify-content:center;align-items:center}
      `}</style>
    </>
  );
};

export default VayuLokPage;