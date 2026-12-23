# Consent governance

This is an engineering description of what the site does and what is missing. It is not legal advice and makes no claim that the site complies with any law, including India's Digital Personal Data Protection Act, 2023 (DPDP Act) and its rules. A lawyer must review the notice, the consent flow and retention before the owner makes any compliance statement.

## What exists today (consent banner added 24 Dec 2026)
| Control | State |
|---|---|
| Consent banner | `src/components/CookieConsent.tsx`, mounted in `_app.tsx`. Small fixed card at the bottom, shown after the page `load` event. Accept all, Reject non-essential, Preferences (Analytics and Advertising switches). Never shown on `/workspace`, `/ws`, `/auth`, `/vault` (they load no trackers). Re-open from the "Cookie settings" button on `/privacy/`; the footer is deliberately unchanged. |
| Stored choice | First-party `localStorage` key `wc-consent`: `{ v, t, analytics, advertising }` (version, ISO timestamp, two booleans). No PII. Bump `CONSENT_VERSION` in `src/lib/consent.ts` when categories or wording change; an older version is ignored and the banner asks again. |
| Google Consent Mode v2 | Defaults stay `denied` for all four signals. A choice calls `gtag('consent','update',…)`: Analytics maps to `analytics_storage`; Advertising maps to `ad_storage`, `ad_user_data`, `ad_personalization`. A returning visitor's stored choice is applied synchronously after the defaults, before GTM loads. Each choice also pushes `{event:'wc_consent_update'}` to the dataLayer. |
| Meta Pixel | The whole snippet (stub, `init`, `PageView`, `fbevents.js`) runs only after Advertising consent. Revoke calls `fbq('consent','revoke')`; a re-grant on the same page calls `fbq('consent','grant')`. The `<noscript>` image is removed. |
| OpenAI Pixel | Loader and `oaiq("init")` run only after Advertising consent. Before that `window.oaiq` is a no-op stub (`__wcStub`), so the GTM tag that needs `window.oaiq` cannot throw and nothing is queued or replayed. Revoke calls `oaiq('consent', false)`. One loader, one init (`check_openai_pixel_single_install.py` passes). |
| GTM noscript iframe | Removed: without JavaScript there is no consent default and no consent UI. |
| Override | `NEXT_PUBLIC_ANALYTICS_CONSENT_DEFAULT=granted` still flips the Google defaults at build time. Do not set it without a lawful basis. |
| Server-side record | None. No existing endpoint stores visitor cookie consent (the consent fields in the contacts, registration and profile handlers are form and WhatsApp opt-ins). The choice stays in the browser. Adding a provenance store is new infrastructure and needs an owner decision. |
| Contract check | `scripts/check_consent_contracts.cjs` runs the real exported HTML in a fake browser: fresh visitor (denied, no pixel), returning granted, returning rejected, later grant (loads once), older record version. |
| Untracked routes | `/workspace`, `/ws`, `/auth`, `/vault` load no GTM, Meta or OpenAI code. |
| PII to GA4 | None found. The page has no `user_id`, no email or phone in the dataLayer, and GA4 tags are paused in GTM v14. |
Limits to know: GTM itself still loads for every visitor (Consent Mode governs its Google tags); any other GTM tag that does not honour Consent Mode would still fire, so check the container. Blocked events are not replayed after a grant. Withdrawal stops future loading and calls the providers' revoke APIs, but already-set provider cookies are not deleted. GA4 tags are still paused in GTM; the owner turns them on.
## Gaps the owner has to decide

1. **Banner wording and design.** The banner shipped on owner instruction ("fix all"); a lawyer still has to review the wording and categories.
2. **Meta consent API.** Wired: the pixel does not initialise before consent, and revoke/grant are called on later changes.
3. **Server events.** The Razorpay webhook sends OpenAI and Meta conversions without reading a consent flag. The event envelope (`config/event-registry.json`) defines a `consent` object so each event can carry the state captured at the time. Until the site captures consent, the safe default for a sender is: events with `consent` unknown are `suppressed_no_consent` for advertising providers. Today's senders predate this rule; the owner decides whether to enforce it before enabling the OpenAI server key.
4. **Region.** Consent Mode `region` scoping is not used. All regions get `denied`.

## Rules the registry encodes

- `unknown` consent is treated as denied for ad providers.
- Ad providers receive only SHA-256 hashes of normalised identifiers, never raw email or phone. GA4 receives no PII at all.
- Withdrawal: when a visitor revokes ad consent, stop forwarding `obref`, `fbp`/`fbc`, click IDs and hashed identifiers for that visitor going forward.
- Attribution IDs (`gclid`, `msclkid`, `fbclid`, `ctwa_clid`, `oppref`) are stored with a lead only to attribute that lead's own conversion, and are passed only to their own provider.

## WhatsApp opt-in

WhatsApp consent is separate from ad consent. A visitor who taps the WhatsApp button has started a conversation; that is not opt-in to marketing templates.

- Customer-initiated conversations: reply within the service window. No template needed.
- Business-initiated messages outside the window need an approved template and recorded opt-in. Meta's WhatsApp Business policy requires opt-in that names the business, states the message types, and is obtained before sending.
- Record for each contact: opt-in source, wording shown, time, and opt-out time. The registry's `consent.whatsappOptIn` carries `opted_in`, `opted_out` or `unknown`. Treat `unknown` as not opted in for business-initiated sends.
- Honour STOP and opt-out replies immediately, and exclude those contacts from audiences sent to ad platforms.
- Click-to-WhatsApp ad conversions use `ctwa_clid` with Meta's business-messaging Conversions API; that identifier belongs to Meta only.

## DPDP considerations (checklist, not a conclusion)

Questions a lawyer should answer before the owner publishes any compliance claim:

- Is each purpose (analytics, advertising measurement, service messages, marketing messages) described in a clear notice, and is consent for each given by a clear affirmative action and as easy to withdraw as to give?
- Are the processors (Google, Meta, OpenAI, Microsoft, Razorpay, AWS) listed and covered by contracts?
- How long are leads, attribution IDs and consent records kept, and how are erasure and correction requests handled?
- Do the notice and consent mechanics work in the languages the site serves?
- Are children's data and verifiable parental consent relevant to any service?
- Is there a grievance contact? (The site publishes a grievance desk number and email; confirm it matches the notice.)

## Implementation order (when the owner approves a banner)

1. Banner and preference store (first-party, no PII).
2. Wire `gtag('consent','update')`, `fbq('consent',…)`, `oaiq('consent',…)` to it. Call the `false` forms before each `init`.
3. Pass the stored state into the event envelope for server events.
4. Turn on GA4 tags in GTM (owner publishes).
5. Re-measure with Tag Assistant: no network call to any ad provider before grant.
