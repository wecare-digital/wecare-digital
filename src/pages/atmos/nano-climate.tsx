import CatalogueEstimate from '../../components/CatalogueEstimate';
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
- History and Daylight. The page has one search and one tab set (Now, Forecast, History,
- Details) that shows air and weather together; there is no Air/Weather mode. Its eyebrow and pill use the shared public hero styles.
 *
- The hero is the shared RotatingHero, as on Hilos, so the two pages animate identically:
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
- Every class is vl- prefixed, following pp- on the Hilos page and ft- in the
- Footer. The globally imported src/styles/*.css declares unscoped rules for generic
- names, and styled-jsx does not shield a page from those.
 */

import React from 'react';
import PageMeta from '../../components/PageMeta';
import Breadcrumbs from '../../components/Breadcrumbs';
import RotatingHero from '../../components/RotatingHero';
import { nanoClimateHeroWords } from '../../lib/nanoClimateHeroWords';
import NanoClimateClimateClock from '../../components/NanoClimateClimateClock';
import type { ClimateClockSnapshot } from '../../components/NanoClimateLive.types';
import NanoClimateLive from '../../components/NanoClimateLive';
import MetaCatalogView from '../../components/MetaCatalogView';

/*
- SOCIAL CARD. This page uses the sitewide square brand card from _app.tsx
- (o/stream/media/m/wecare-digital.png, 1080x1080, twitter:card 'summary'). A Nano Climate-specific
- 1200x630 card at o/stream/media/m/atmos-nano-climate-social.png was wired here but never uploaded, so
- every share of /atmos/nano-climate/ advertised an og:image that redirected to the home page (checked
- 2026-10-25). Pass PageMeta an `image` again once that object exists in the bucket.
 */

/*
- STRUCTURED DATA. Only a WebApplication node that accurately describes the live Nano Climate app.
- There is deliberately NO FAQPage here: the visible "About Nano Climate" FAQ was removed from the
- page, and FAQ structured data must only mark up content that is actually present (the sitewide
- FAQ schema was removed earlier for exactly that reason).
 *
- The Offer stays at price 0 although the catalog lists Nano Climate Standard at ₹299.00 (historical climate report): it
- describes the web app on this page, which is free to use and takes no payment. Putting ₹299
- here would mark up a price this page neither shows nor charges.
 */
function nanoClimateJsonLd(): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      '@id': 'https://wecare.digital/atmos/nano-climate/#webapp',
      name: 'Nano Climate',
      alternateName: 'Nano Climate by WECARE.DIGITAL',
      url: 'https://wecare.digital/atmos/nano-climate/',
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Web Browser',
      description: 'Air and weather insights for Bharat: live air quality and weather, a forecast, pollen where available, recent history, daylight times and detailed readings for a chosen location.',
      inLanguage: 'en-IN',
      isAccessibleForFree: true,
      provider: { '@id': 'https://wecare.digital/#organization' },
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    },
  ];
}

// Keep provider-required attribution visible beside the relevant data and map.
// The development flag enables location-data safeguards only. The shared hero is unconditional.
const atlasEnabled = process.env.NEXT_PUBLIC_NANO_CLIMATE_ATLAS === 'true';

const NanoClimatePage: React.FC = () => {
  const [ clockData, setClockData ] = React.useState<ClimateClockSnapshot | null>( null );

  // One fixed word list: air and weather appear together, so there is no mode.
  const cycleWords = nanoClimateHeroWords();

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
          Pollen is listed only as "where available": the Forecast tab renders it when the Pollen API
          returns data for the place and a neutral message otherwise. Heatmap is not listed -
          docs/hilos-handoff.md records that neither has an endpoint wired, and a meta
          description is the wrong place to promise an unbuilt feature. Solar is left out on
          the same caution. Add them here when they are real. */}
      <MetaCatalogView
        productId="native:vayulok"
        variantId="e458f22c-bf73-42fe-8b00-9415e3561f59"
        name="Nano Climate"
        value={ 299 }
      />
      <PageMeta
        title="Nano Climate — Bharat air and weather | WECARE.DIGITAL"
        description="Nano Climate by WECARE.DIGITAL: air quality and weather together for a chosen location, with a forecast, pollen where available, history, daylight times and detailed readings."
        path="/atmos/nano-climate/"
        jsonLd={ nanoClimateJsonLd() }
      />

      <main className="vl-page">
        <NanoClimateLive onClimateClockChange={ setClockData } atlas={ atlasEnabled }
          hero={
            <RotatingHero insideMain mobileFoundation compact
              ariaLabel="Nano Climate" badgeLabel="Nano Climate by WECARE.DIGITAL"
              frame="Intelligence for" words={ cycleWords }
              sub="Environmental data, real-time observations and predictive insights.">
              <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: 'Nano Climate' } ] } />
            </RotatingHero>
          }
          heroClock={ <div className="vl-hero-visual"><NanoClimateClimateClock data={ clockData } /></div> } />
        <CatalogueEstimate slug="atmos-nano-climate" sku="e458f22c-bf73-42fe-8b00-9415e3561f59" label="Optional historical report (live weather is free)" />
      </main>

      <style jsx global>{`
        main.vl-page{background:var(--public-bg);color:var(--public-body);font-family:var(--font-sans);--nc-card-radius:var(--public-card-radius);--nc-card-border:var(--public-card-hairline);--nc-shadow:0 1px 2px rgba(17,24,21,.04),0 10px 28px rgba(17,24,21,.04);--nc-air-card:#f3f7e2;--nc-weather-soft:#f4f8ff;--nc-weather-badge:#dceaff;--nc-air-surface:var(--public-hover-surface);--nc-weather-surface:var(--public-weather-surface);--nc-weather-line:#d6e3f5;--nc-health-surface:var(--public-hover-surface);--nc-health-line:#e8eed9}
        main.vl-page .nc-combined-readings{gap:16px}
        main.vl-page .nc-current-air,main.vl-page .nc-current-weather,main.vl-page .nc-current-daylight{border:1px solid var(--nc-card-border);border-radius:var(--nc-card-radius);box-shadow:var(--nc-shadow);padding:22px;background:#fff}
        main.vl-page .nc-current-weather{background:linear-gradient(160deg,#ffffff 0%,#f5faf0 62%,#f0f6fc 100%)}
        main.vl-page .nc-current-air .vl-v10-support{margin-top:12px;padding:11px 13px;border-radius:12px;background:#fbfcf9;border:1px solid var(--nc-card-border);border-left:4px solid #1a3a2a;color:#111815}
        main.vl-page .vl-live-side-map{border:1px solid var(--nc-card-border);border-radius:var(--nc-card-radius);box-shadow:var(--nc-shadow);overflow:hidden;background:#fff}
        @media(max-width:640px){main.vl-page .nc-current-air,main.vl-page .nc-current-weather,main.vl-page .nc-current-daylight{padding:18px;border-radius:18px}}
        main.vl-page .vl-live-clock-layout{padding-top:calc(var(--public-shell-header-height) + var(--public-hero-top));background:transparent}
        main.vl-page .vl-live-clock-layout .vl-live-connected-workspace[data-v13-hero=true]{padding-top:0}
        main.vl-page .vl-live-clock-layout .vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame{align-items:start;margin:0;padding-block-end:var(--public-hero-section-gap)}
        main.vl-page .nc-v13-hero-copy .rh-shell{min-height:0;background:transparent;padding:0}
        main.vl-page .nc-v13-hero-copy .rh-layout{padding:0;margin:0;max-width:none;gap:0}
        main.vl-page .nc-v13-hero-copy .rh-hero{width:100%}
        /* The connected workspace already owns the physical pane and safe gutters.
           Do not apply RotatingHero's viewport-width and RTL offset a second time
           inside that padded grid cell. The embedded layout fills its host instead. */
        @media(horizontal-viewport-segments:2){
          main.vl-page .vl-live-clock-layout .vl-live-connected-workspace[data-v13-hero=true] .nc-v13-hero-copy .rh-shell.uses-mobile-foundation .rh-layout{
            width:100%;max-width:100%;margin:0;
          }
        }
        main.vl-page .nc-v13-hero-copy nav[aria-label="Breadcrumb"]{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
        main.vl-page .nc-v13-hero-clock .vl-hero-visual{height:100%}
        main.vl-page .vl-live-connected-workspace{--public-picker-z:100}
        main.vl-page .nc-v13-health .vl-health-guidance{display:flex;flex-direction:column;gap:9px;padding:0;border:0;background:transparent;margin:0;box-shadow:none}
        main.vl-page .nc-v13-health .vl-health-header{display:flex;flex-direction:column;gap:9px;width:100%;min-width:0}
        main.vl-page .nc-v13-health .vl-health-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);color:var(--public-heading)}
        main.vl-page .nc-v13-health .vl-health-picker{width:100%}
        main.vl-page .nc-v13-health .vl-health-field-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
        main.vl-page .nc-v13-health .vl-health-recommendation p{font-size:var(--public-supporting-size);line-height:1.5;color:var(--public-body)}
        @media(forced-colors:active){main.vl-page *{scrollbar-color:auto!important}}
      `}</style>
      <style jsx>{`
        /* Auth uses the same compact shared hero and public content measure.
           No climate application grid or reading tokens constrain this hero. */
        .vl-hero-visual{min-width:0;width:100%;display:flex;justify-content:center;align-items:center}
      `}</style>
    </>
  );
};

export default NanoClimatePage;