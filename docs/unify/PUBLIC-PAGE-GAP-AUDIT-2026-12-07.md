# Public page unification gap audit — 2026-12-07

## Scope and reference

Static source inventory: 48 public-facing Next.js page templates at [407c461](https://github.com/wecare-digital/wecare-digital/tree/407c461f2d7383661d995c04f14f2beb8b8d10be); follow-up work based on [3a5704c](https://github.com/wecare-digital/wecare-digital/tree/3a5704c2f3953a27277a3772d4d973b6068ac99f), which includes merged Blog PR #3011. Dynamic routes represent many actual URLs. This is a source review by template, not a live browser census or completed accessibility certification. Private Workspace/WS are excluded. Home owns hero, typography and spacing; Submit Request owns transactional field/action styling; Shop and Blog own the editorial shelf. Respect explicit role exceptions in [DESIGN-STANDARD.md](DESIGN-STANDARD.md), [public-control-foundation.md](../public-control-foundation.md) and [public-presentation-foundation.md](../public-presentation-foundation.md).

| Public route(s) | Source finding | Disposition |
|---|---|---|
| / | Home reference; four shared hero colours | Protect |
| /blog/, /blog/page/N/, /blog/topic/T/, /blog/topic/T/page/N/ | Numbered listing replaced by continuous slider and five colours in #3011 | Already merged; verify hydrated list, fallback and legacy anchors |
| /shop/, /shop/page/N/ | Continuous horizontal shelf, five approved pairs and shared search | Reference; retain |
| /shop/S/ | Shared RotatingHero, per-product purchasing controls | Retain detail role, no artificial slider |
| /anew/ | ProductBlogPanel grouped every three articles into pages with page-index range; uncoloured cards and old heading treatment | Change to continuous shelf, shared palette and section typography; preserve lazy index, category/search/tag links, retry and static seed |
| /post/S/ | Related card grid had legacy three accent spines, black title and hover lift; tags used private ink/border/lift | Update flat palette and forest links, section title, shared tags. Retain short grid, reading body and adjacent article links |
| /aastha/panchang/, /aastha/samagri/, /aastha/vidhi/ | Shared ProductPage; product and checkout components as appropriate | No shelf-equivalent gap identified in page wrappers |
| /atmos/mattercount/ | Shared ProductPage | Retain |
| /atmos/mattercount/cbam-supplier-pack/, /energy-calculator/, /permit-tracker/, /scope-1-2-inventory/ (under /atmos/mattercount/) | Shared RotatingHero and calculator components; four relevant words | Retain data-entry and scientific/calculator roles |
| /atmos/nano-climate/ | RotatingHero; existing shared scientific progress/slider, tabs and readings | Preserve data semantics; do not repaint measurements as editorial cards |
| /dastavez/drafting/, /dastavez/legal-reference/, /dastavez/registration/ | ProductPage and buy box | Retain transactional role |
| /elsewhere/activities/ | ProductPage and travel message composer | Retain composer exception |
| /elsewhere/air/, /elsewhere/cruise/, /elsewhere/rail/, /elsewhere/trip/, /elsewhere/visa/ | Shared ProductPage and applicable buy box | Retain |
| /elsewhere/arogya-yatra/ | Four-word shared hero and appointment access | Preserve appointment flow |
| /expo-week/ | Shared ProductPage and buy box | Retain |
| /hunar/kaushal/, /hunar/prastuti/ | Shared ProductPage and buy box | Retain |
| /niji-setu/khata/, /niji-setu/parichay/ | Shared ProductPage | Preserve current availability |
| /get-kosh/, /udyam-bids/ | Shared UpcomingProductPage, static availability | Intentional static exception |
| /relay-os/ | Four-word RotatingHero; bespoke API layout | Retain API controls; measure reflow separately |
| /contact/ | Four-word RotatingHero and location component | Retain |
| /privacy/, /terms/ | Four-word RotatingHero and shared LegalDocument/search | Retain document structure |
| /auth/ | Static transactional hero and outlined identity fields | Intentional exception; no promotional shelf |
| /orders/ | Shared shell, notices, history table | Preserve table/history and account state |
| /orders/request/ | Shared request/checkout hero and forms | Transactional reference |
| /checkout/, /checkout/status/, /checkout/success/ | Shared review/active/receipt roles; static recovery and redirect | Preserve payment, redirect and status semantics |
| /vault/ | Shared RotatingHero in GetPage; private file/payment workflow | Preserve access and payment semantics |
| /404/ | Noindex, generic Home redirect, no-JS link | Intentional recovery exception |

## Verification still required

Run existing source contracts, full static export, and public acceptance on the exact candidate revision. Observe desktop, phone and 160–340px reflow, keyboard traversal, actual track/slider synchronization and RTL, search/category changes and fallback, forced colours and reduced motion. Confirm static article reachability, metadata, payment/request regressions and live deployment revision. This review does not assert that every nested control is visually conformant or that every generated URL has been individually rendered. No prices, APIs, credentials, authorization, or deployment settings changed.
