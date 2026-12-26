# Home: Who we are wording, art and auto-swipe shop card

Page: `mockups/prs/home-who-shop.html` (styles `mockups/assets/home-who-shop.css`, script `mockups/assets/home-who-shop.js`). Status: Proposed. Home only, the Who we are section only. Today is the live section on origin/wecare.digital (`src/pages/index.tsx`, `.home-who*`).

Owner request: update the About us text, suggest a short wecare.digital version, and put an auto-swiping shop card on the right under "Our services".

- WS1 About us wording (recommended on the page). Eyebrow "Who we are" and heading "Care in everything we do." stay. Lead: "Everyday services and business tools, made simpler with AI. We put customers first, keep improving, get the details right and build for the long term."
- WS1b: "An AI-driven platform for everyday services and business: clear prices, smooth delivery and support that stays with you."
- WS1c: "Simple, AI-powered services for people, families and businesses across Bharat. Customer first, always improving, built to last."
- Not used: Amazon's principle wording, "1-Click shopping", "personalized recommendations".
- WS2 Cleaner artwork. Six service tiles with one stroke language taken from the shop card's blue arcs: two round-cap corner arcs (top right, bottom left), 8px outline glyphs, one accent tone. Pastel pairs from `PUBLIC_SHELF_CARD_PALETTE` in `src/lib/publicHeroRotation.ts`. Inline SVG.
- WS3 Auto-swipe shop card. One catalogue-style card at a time (white, rounded, logo top left, corner arcs, category label, big name, rule, one-line description, SKU bottom right). About 3 seconds a slide with a horizontal slide, touch swipe, paused on mouse hover and keyboard focus (and while the tab is hidden), no auto-advance with reduced motion, Prev and Next (shared Button) and 44px dots. Each card opens its live shop page. From 1024px the card sits right of the text (live grid 5fr and 7fr). On phones the text comes first.

Source of the card design and data: `scripts/render_catalogue_v4_review.py` (catalogue artwork generator: layout, `COLORS`, Inter 700 title, family label, rule, line, SKU "SKU: ..." at the bottom right, and the product rows), `src/content/shopProducts.ts` (SKUs and hrefs), `src/components/BrandMark.tsx` (logo).

| Category | Name | Line | SKU | Live page |
| --- | --- | --- | --- | --- |
| HUNAR | PRASTUTI | Present your profile clearly. | PST7K4N2 | /hunar/prastuti/ |
| AASTHA | VIDHI | Follow puja steps one by one. | RPG8N4K6 | /aastha/vidhi/ |
| CLEAR CLOSURE | GUIDED RESOLUTION | Find a clearer path forwards. | CGR9N6M4 | /shop/guided-resolution/ |
| PRODUCTS | HILOS | Run customer journeys simply. | GOS7K4M2 | /hilos/ |
| ELSEWHERE | TRIP | Plan trips around your needs. | ETR6M3K8 | /elsewhere/trip/ |
| DASTAVEZ | REGISTRATION | Organise registration papers. | DRG7M4Q9 | /dastavez/registration/ |

Notes: the real card is a 4096px PNG master served by `/api/catalog-media/`, which is not in the repo, so the mockup redraws the corner arcs and logo in inline SVG. The amber category label uses a deeper amber (#8a5a00) for contrast on white. On phones the SKU is 16px; on desktop it scales down to 13px at the smallest.

Approval: "WS1 yes / no", "WS2 yes / no", "WS3 yes / no".
