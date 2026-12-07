# Hero unification — implementation tranche

Reference: [DESIGN-STANDARD.md](DESIGN-STANDARD.md). The palette foundation PR #2863 and the reference PR #2868 have merged separately; they do not establish the complete reset. This follow-up keeps the existing Home geometry, typography, CTA and four terms unchanged and makes the Home palette authoritative at the shared RotatingPill render boundary.

## Keyword decisions

- Home: consumers, enterprises, climate tech, frontier tech (unchanged).
- Nano Climate: Air or Weather, Forecast, History, Daylight. Conditions are represented by the selected mode; all actual measurement, forecast and condition controls remain unchanged.
- Contact: submit a request, amend a request, track a request, drop documents. The full description still includes leave a review; no service or review mechanism is removed.
- Authentication: securely, simply, anywhere, sign in (existing authentication action).
- Orders: orders, payments, invoices, purchases (existing subtitle).
- Arogya Yatra: appointments, coordination, journeys, care (existing subtitle and medical-assistance context).
- Shop: existing three terms plus one relevant cue based on existing product/policy text, as documented by the source mapping and focused tests. The unknown catalogue fallback describes the existing purchase stages. No new offer or entitlement.
- Checkout review/loading: confirm, verify, pay, continue (existing continuation wording); the status/receipt page uses status, confirmation, details, receipt (existing receipt subtitle).
- Checkout recovery: static payment status; original-invoice checkout: static invoice, with its existing payment description. Avoid inventing two additional transactional claims merely to animate.
- Unavailable products: static Not launched, with existing subject and unavailability explained by each existing description. No launch claim or fake rotation.

The new shared painter preserves static paint and overrides local colour choices for actual rotating pills. Legacy content arrays with four terms need not duplicate the canonical palette at render time. Source cleanup of unused colour literals is separate from the effective paint contract. Scientific and provider colours are not touched.

## Verification

The exact old pure modules were reproduced locally and their Git blob IDs matched source. The new focused test had 23/23 failures before the implementation; all 23 cases passed after it, with strict TypeScript checking of the three pure modules. The candidate is subject to full project release checks and exact-export browser acceptance. The browser trace now records the inline target paint for each active word; immutable candidate acceptance checks every observed rotating slot against the four Home pairs. Live PR observations may still target a pre-change production revision, so they are not proof of candidate conformance.

The wider palette/field/focus, header and shell spacing, typography parity, full generated-route census and production acceptance remain separate unfinished work. Do not merge a partial draft as the complete unification or claim live verification without exact-revision evidence.

## 7 December 2026 — shared Royal Blue fourth slot

The approved four-slot sequence is amber (#FEF3C7 / #F0A818), purple (#EDE9FE / #9849E8), green (#E0F7C8 / #3DA35A), royal blue (#DBEAFE / #2563EB). The former fourth-slot charcoal paint is retired for rotating heroes only, not for semantic status colours, neutral UI or static headings. Home, the shared RotatingHero/RotatingPill render boundary, shop/product, both Nano Climate modes, Checkout review/paid requests, Relay OS, Blog and Vault share the same palette and 2400 ms interval (9600 ms full cycle), while retaining contextual wording. Vault also uses homeHeroWords directly. Preserve approved compact transaction geometry, the isolated Home mobile-content pilot, nonrotating transactional headings, accessibility and the shared layout/typography tokens. The immutable browser audit must verify actual paint for each slot and complete cycles; existing historical evidence above does not certify this revision.

## 7 December 2026 — all customer-facing heroes, except 404

The latest owner instruction supersedes the earlier static-heading and compact-spacing exceptions. Every rendered customer-facing page has exactly four contextual rotating cues using the Home palette, clock and typography. Authentication, order history, Shop and its pagination, payment status (including success alias), payment recovery, original invoice and both upcoming destinations now use the shared task vocabulary. The underlying Auth phase or verified payment title remains the fixed semantic H1; upcoming pages show “Not launched” in their fixed H1 and retain the existing noindex and unavailable description. Rotating words do not authorize any product, payment, file or customer operation. Home, product and article terms, Request and ordinary Checkout review, both climate modes and secure Vault words remain unchanged. Compact mode stays content-fit but uses Home's spacing by default; the embedded climate host continues to own its geometry. 404, silent redirects and private Workspace screens are unchanged.

Candidate acceptance now rejects empty/single-word heroes and compact spacing drift (embedded climate is measured in its own host). The source gate covers each formerly static binding and the four-colour vocabulary. Verify actual browser cycles and full export before release; source checks do not certify deployed or native WebView behavior.
