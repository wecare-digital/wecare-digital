# Consent governance

This is an engineering description of what the site does and what is missing. It is not legal advice and makes no claim that the site complies with any law, including India's Digital Personal Data Protection Act, 2023 (DPDP Act) and its rules. A lawyer must review the notice, the consent flow and retention before the owner makes any compliance statement.

## What exists today (verified on the live site, 23 Dec 2026)

| Control | State |
|---|---|
| Google Consent Mode v2 defaults | Present in `src/pages/_document.tsx`. `ad_storage`, `ad_user_data`, `ad_personalization` and `analytics_storage` are all `denied`, with `wait_for_update: 500`. The script runs before the GTM loader (checked in the live HTML). |
| Consent UI | None. Nothing calls `gtag('consent','update',…)`, so the Google tag sends nothing for any visitor. Measured 2026-10-27 per the comment in `_document.tsx`. |
| Override | `NEXT_PUBLIC_ANALYTICS_CONSENT_DEFAULT=granted` flips all four to granted at build time. Do not set it without a lawful basis. |
| Meta Pixel | Loads and fires `PageView` with no consent gate. Consent Mode governs Google tags only. |
| OpenAI Pixel | Loads and inits with no consent gate (owner decision 2026-12-17, overriding #3443). OpenAI's pixel supports `oaiq("consent", false)` before `init` and `oaiq("consent", true)` after a grant; with `false` it sends no measurement events and removes `__oppref` and `__obref`. Blocked events are not replayed. |
| Untracked routes | `/workspace`, `/ws`, `/auth`, `/vault` load no GTM, Meta or OpenAI code. |
| PII to GA4 | None found. The page has no `user_id`, no email or phone in the dataLayer, and GA4 tags are paused in GTM v14. |

## Gaps the owner has to decide

1. **No consent banner.** Until one exists, Google measurement is off and Meta and OpenAI are on. That is inconsistent. Options: (a) build a consent banner that drives Consent Mode, `fbq('consent','grant'|'revoke')` and `oaiq('consent', …)`; (b) keep ad pixels off until it exists. The banner changes how the site looks, so it needs design sign-off. It is not part of this change.
2. **Meta consent API.** `fbq('consent','revoke')` before `fbq('init')` and `grant` after consent is Meta's documented mechanism. It is not wired.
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
