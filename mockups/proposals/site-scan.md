# Site scan: wecare.digital

Scope: Home and all 51 pages in `config/public-pages.json`, at 390 and 1280 wide, headless Chromium (Playwright 1.66.1). Live buildId at the end of the scan: `2YWTGhlOQSdLBmqIre2os` (the reverted design). Current screenshots of the real code are in `mockups/assets/shots/` (`*-390.webp`, `*-1280.webp`).

## P0: fix first

1. **Live pill bug (#4124) is fixed by the revert; do not reintroduce.** On the earlier build (`XcoxeJ0OLR97_T2NKE1OC`), `RotatingPill.tsx` set `.rp-cycle` width in px after the first rotation (`range.getBoundingClientRect().width`, rounded up) and eased it over .45s. Mid-transition the span was narrower than the incoming word, so "climate tech" wrapped to 3 lines inside the 9999px radius pill, which then looked like a circle. Current build: pill is a fixed 247x54 (390) and 342x74 (1280) for all four words, inline `width` empty, no wrap. R7 must animate with a fixed width equal to the longest word and `white-space:nowrap`, or use a transform/opacity swap. Never animate the width of an `overflow:hidden` box that holds wrapping text. Verify at 390, 768, 1024, 1280.
2. **Home reads as CRM only.** Home body text has 11 hits for CRM/WhatsApp/RCS/campaign/engagement. The terminal alt text (the long `wt-sr` paragraph) lists CRM, campaign, knowledge base and short links, while the 21 consumer services are never named on Home (the closing band deliberately dropped the service grid). Fix: new S3 section above the code section (see `home-v2.html` once built) that shows the consumer services and the shop catalog.
3. **Possible stale-asset errors during deploys.** 45 pages at 390 logged `Refused to execute script ... MIME type 'text/html'` and a 404 for `/_next/static/chunks/*.js` and `/vendor/global-public.<hash>.css`. The 1280 pass, run minutes later, had zero console errors, and the chunk now returns 200 `text/javascript`. Cause: the scan overlapped the deploy of the revert (buildId changed). Visitors who hold an old HTML page during a deploy get a broken page. Suggest: keep the previous build's static chunks available for a few hours, or reload once on chunk error.

## P1: layout and size

4. **Horizontal overflow at 390** (document wider than viewport):
   - 15 pages scroll to 392px (+2px): `/atmos/nano-climate`, `/atmos/mattercount`, `/elsewhere/flight`, `/elsewhere/activities`, all `/bharat-search/*` except geography, `/dastavez/legal/case-law|sections|legal-dictionary|templates`. Element: `button.icon-btn.icon-btn-sm` right edge at 392.
   - `/blog`: `article.post-card` right edge 484, `h2` 465 (cards wider than the screen, clipped by the page). `/shop`: `article.shop-card` right 476. `/hilos`: `.mockup-wrap` right 410, `.phone` 396.
   - 1280: tab strip `div.public-control-tabs` scrolls horizontally on `/atmos/mattercount` and 5 `/bharat-search/*` pages (right edge 2066 to 3358, intended scroller, but no visible scroll hint).
5. **Text under 16px on phones.** Home at 390: 0. Others (distinct text styles under 16px): `/atmos/mattercount` 36, `/dastavez/legal/legal-dictionary` 33, `/bharat-search/statistics` 29, `/bharat-search/indices` 27, `/atmos/nano-climate` 26, `/bharat-search/yojana` 26, `/bharat-search/jan-suvidha` 26, `/bharat-search/economy` 25, `/elsewhere/activities` 22, `/anew` 8. Common cases: `by WECARE.DIGITAL` badge 12 to 12.75px (shop, blog, anew cards), chat timestamps 12px on `/hilos`, native select values 13.33px (`/elsewhere/visa`, `span.ui-select-value`).
   Home at 1280: the terminal lines are 14 to 15px (`.wt-l`, `.wt-a`); fine on desktop, inside an `aria-hidden` panel.
6. **Page weight.** Heaviest at 390: `/orders` 1378 KB, `/elsewhere/rail/*` and `/arogya-yatra` about 1033 KB, `/expo-week` 1032 KB, `/contact` 690 KB. Home 345 KB. Largest image: `/hilos` `wecaredigital.png` 30 KB. Images are small; weight is script and CSS.

## P1: tap targets under 44px

7. Home 390: footer "Privacy policy" link 117x21. Phone worst cases: `/shop` 61 elements (`Open Hilos`, `Open Nano Climate` links 194x22, search input 374x22), `/privacy` 13 and `/terms` 18 (inline links), `/contact` 6 (`+91 93309 94400` 184x26, `one@wecare.digital` 206x26, "Load the interactive map" 44x32), `/dastavez/legal/legal-dictionary` 29, `/anew` 13, `/elsewhere/flight` 21.
   Desktop: `/blog` 10 (letter filter links 28x50, 41x50, 36x50).
   Fix: min-height 44px on inline links used as actions; padding on footer links.

## P2: contrast, semantics, SEO

8. **Contrast.** Only one failure on Home: terminal error glyph `!` 2.04:1 on its background (needs 3:1 for large, 4.5:1 for text). Computed on solid backgrounds only; gradients, images and the lime button text were not sampled. All other pages: 0 failures.
9. **Alt text, landmarks, headings.** Every `img` has `alt`. Every page has exactly one `main`, `header`, `nav`, `footer` and one `h1`. No skip link on any page (0 of 51). Heading skip: `/dastavez/legal/case-law` goes 1, 3, 3, 2 (h1 to h3). Home order is 1, 2, 2, 2, 2.
10. **SEO basics.** All indexable pages have title, canonical, og:title, og:image, JSON-LD, `lang=en`, viewport. Home title "Everyday AI, built for Bharat | WECARE.DIGITAL" (46 chars), description 153. No duplicate titles. Descriptions out of the 70 to 165 range: too short `/dastavez/legal/legal-dictionary` 38, `/dastavez/legal/drafting` 43, `/dastavez/legal/templates` 47, `/dastavez/legal/sections` 48, `/dastavez/legal/case-status` 49, `/elsewhere/visa` 62; too long `/elsewhere/arogya-yatra` 189, `/elsewhere/cruise` 186, `/elsewhere/flight` 183, `/atmos/nano-climate` 175. `/orders` is `noindex` (intended) with a 39 char description.
11. **Internal links.** 1736 distinct internal links found on the 51 pages, HEAD-checked: all return 200. No broken internal links.

## P2: copy and consistency

12. **CRM-only copy.** Home hero says "Everyday AI, built for consumers, enterprises, climate tech, frontier tech" and the sub line "Transparent pricing, guided journeys, and dependable support", which does not name a service. The section heading "The part you don't have to think about." and the three list items are generic. Only the terminal shows the platform side. See P0 item 2.
13. **Third-party names in visible copy.** Home: none. `/atmos/nano-climate`: "Google". `/dastavez/legal/drafting`: "Claude". `/privacy`: "Google, Meta, Amazon, Razorpay" (legal disclosure, probably acceptable). `/hilos` and `/terms` mention "SMS" (a channel, not a company). Review the two product pages against the no-third-party-names rule.
14. **Inconsistent buttons.** Shared Button on Home and product pages: lime `rgb(209,244,112)`, radius 13px, height 54px, weight 600, 18px. Variants found in `main`: pill outline radius 9999px, circular icon buttons radius 50% (44px), unstyled native buttons (13.33px, weight 400, radius 0, grey `rgb(239,239,239)`) in the `/hilos` demo, `/elsewhere/*` and `/dastavez/*` forms, 14px chips radius 999px, 6px-left-only radius segmented control, secondary `rgb(241,243,239)` 13px radius. Heights seen: 22, 24, 26, 28, 38, 42, 44, 46, 54. Move every action to the shared Button; keep icon buttons at 44px.

## Home spots reviewed (Current shots)

| Shot | Finding |
| --- | --- |
| `hero-*`, `pill-*` | Pill fixed width, no wrap. 247x54 at 390. |
| `terminal-*` | 608px high at 390. 14 to 15px lines. |
| `flow-cards-*`, `flow-copy-*` | Three plain text rows, no service names. |
| `closing-*` | Three points with icons, one CTA. |
| `bottom-chat-consent-*` | At 390 the consent banner (Reject/Accept 54px) covers the footer and sits next to the chat pill (WhatsApp + EN), which is partly hidden. |
| `above-code-*` | Gap between hero sub line and the terminal is the spot for new S3 (services and shop showcase). |

## Suggested order

1. S3 services and shop showcase on Home (item 2, 12).
2. Pill R7 with a fixed width (item 1).
3. 390 overflow fixes: `icon-btn-sm`, blog and shop cards, `/hilos` mockup (item 4).
4. Tap targets and phone text sizes on `/shop`, `/contact`, legal pages (items 5, 7).
5. Chunk fallback for deploys (item 3), skip link, meta description lengths, button unification (items 9, 10, 14).
