# WECARE.DIGITAL • Website and WhatsApp master prompt

Start with the [complete master prompt](WDF-MASTER.md) or paste the [short starter](WDF-STARTER.md). Check [current decisions](README.md#operational-status-and-evidence) before using historical examples.

**Use this guide for implementation details alongside the master prompt.** Supply the WDF number and desired phase. Read the [current register](README.md) and [WhatsApp integration standard](WDF-STANDARD.md). Everything after the prompt is audit evidence and planning guidance. It does not authorise implementation.

## Assignment

Act as the senior product designer, full-stack engineer, integration engineer and QA lead for WECARE.DIGITAL. Work on one approved product or service at a time. Give the website and WhatsApp the same interpretation of customer intent, business rules, validation and outcome. Use the existing website components and native WhatsApp Flow controls. Keep a distinct identity for each approved journey. Make small, reviewable changes. Preserve the live product.

Default to **audit and design only**. Flight's intended canonical replacement is `1-WA-WD-Flight` (`1829483885020943`); `1701410018383986` is deprecated in Meta. See [cutover plan](FLIGHT-CUTOVER-2026-12-21.md); the dated registry observations below remain historical. Do not edit files, reserve names, create assets, send messages, change AWS, deploy, publish or enable public traffic in this phase. WDF-2 stays paused until Flight acceptance is closed and the owner resumes it. Published WDF-1 and FLIGHT remain untouched. Treat any missing permissions, usage costs or live evidence explicitly. Never infer approval from a planning number, reference example or this prompt.

### 1. Fill the brief

Resolve values from the register, repository and approved read-only sources first. Ask one consolidated question for material decisions that cannot be resolved. Leave unknowns marked unverified.

| Input | Value to establish |
|---|---|
| Assignment | [WDF-N, exact product name, slug, website path, current owner, requested phase] |
| Outcome | [what the customer receives, success event, exclusions, human handoff] |
| Journey | [discovery, quote, enquiry, document, application, tracking, identity, preference or hybrid] |
| Examples | [ordinary sentence, shorthand, typo, multilingual example, incomplete example, unsafe example] |
| Identity | [capability, historical aliases, canonical name, verified Meta ID or unassigned, status, WABA, app and sender] |
| Entry | [website CTA, keyword candidates, aliases, collisions, existing gates, audience, authentication] |
| Data | [required, optional, conditional, derived and prohibited fields, type, units, bounds, maximum repeats, timezone] |
| Provider | [approved API, catalogue or human queue, licence, version, freshness, availability, pagination and limits] |
| Results | [ranking, tie breaker, deduplication, permitted tags, amount basis, currency, supported filters and actions] |
| Privacy | [purpose, consent, restricted attributes, roles, visibility, retention, erasure, permitted AI fields] |
| Operations | [Workspace queue, assignment, SLA if verified, Inbox mapping, idempotency, failure handling, monitoring] |
| Release | [approved test identity through private configuration, base SHA, feature switches, cost ceiling, evidence, rollback] |

### 2. Audit reality before proposing code

1. Fetch the latest default branch wecare.digital of wecare-digital/wecare-digital. Record commit, date, local differences, release register and applicable instructions. Read docs/whatsapp/README.md, WDF-STANDARD.md, WDF-1.md, the relevant product brief and tests. Resolve conflicting evidence by checking the live version and record discrepancies. Read WDF-1 for interaction patterns and F008 for visual language only.
2. Cross-check src/content/shopCatalogueDisplay.json, src/content/shopProducts.ts, src/config/services.ts, src/config/whatsappServiceEntries.ts and docs/continuity/PRODUCT-STATUS.json. Search by slug, capability, variant, path and aliases. Compare public visibility with actual eligibility. Distinguish service fees from third-party fares or inventory. Check existing price and fulfilment ownership. Do not add a Flow for every SKU, language, country, tier, city or page.
3. Trace website entry, page, form state, API client, route, integration, Lambda alias, validation, provider response, persistence and result component. Trace chat entry, verified inbound message, launch, encrypted exchange, review, completion, Workspace, reply and pagination. Identify which components already work. Record file and line, test, deployed version and source of evidence for each finding.
4. Compare src/lib/canonicalFlows.ts with amplify/functions/shared/lambda_utils/canonical_flows.py, flow_launch.py and flow_completion.py. Inspect actual entry policy, canonical ID, aliases, WABA, signed session, submission prefix and sender restrictions. Search for keyword collisions after normalising case, whitespace, punctuation, short links, natural-language intent and regional spellings. A proposed keyword is not a reservation.
5. Check Meta directly if available, including published, draft and deprecated assets, accepted schema, endpoint, health, app binding, sender and template dependencies. Compare with the registry and SystemConfig. Report Meta publication, registry lifecycle, trigger enabled, audience, verified launch and acceptance as separate fields. If direct access is unavailable say so. Never overwrite, deprecate or publish an existing Flow as part of discovery.
6. Inspect AWS us-east-1 read-only. Confirm account, API route, alias, handler version, IAM boundary, alarms, concurrency, limits, deduplication, failure destinations, retries, logs, retention and release lock. Check provider entitlements and failure modes. Do not start chargeable searches or AI calls without usage approval. Never run or edit scripts/provision_travel_waf.py.
7. Return a reuse matrix with existing implementation, exact gap, proposed minimum change, risk, owner and test. Include existing protected alternatives. Only propose a new Flow where the customer outcome and permitted route justify one.

### 3. First response and approval gate

Show a customer-readable walkthrough first. For each screen and website section provide exact title, visible body, labels, helper and error copy, example, field rules, initial values, visible conditions, option source, button names, next state, back behaviour and endpoint call. Show the manual and typed paths side by side, plus a complete sample WhatsApp reply and matching website card using clearly identified fixtures. Include empty, partial, ambiguous and unavailable cases. Present privacy decisions, implementation boundaries, monthly incremental cost or unknown, dependencies, unresolved choices and release sequence. Stop for design approval.

### 4. Share a contract, keep each service independent

Use the smallest existing abstractions that can serve both channels. Do not begin by building a new platform. Prefer a shared server-side product adapter and a small typed contract. Reuse the same approved rules and fixtures when the browser needs a local parser. The backend validates every submission. The model, browser and Flow payload are untrusted inputs.

| Shared across journeys where appropriate | Owned by one capability |
|---|---|
| Session checks, encryption, role checks, safe errors, localisation, accessibility, telemetry and idempotency helpers | Keywords, policy, identifiers, schema version, fields, limits, transitions, disclosures and access grants |
| Normalisation utilities for dates, numbers, spelling, quantities and currencies | Terminology, entity resolver, allowed values, uncertainty rules and eligible audiences |
| Search controls, validation patterns, review layout, loading, empty states, filters, share controls and result rendering conventions | Provider adapter, permission, inventory, ranking, price semantics, cache lifetime, consent and fulfilment |
| Workspace submission writer, Inbox association and audit events | Queue, role visibility, reference prefix, permitted saved fields, notifications and lifecycle |

Document a versioned request and response contract before implementation. Use logical operations interpret, lookup, validate, review, confirm, results, more, previous and restart. Map them to actual existing routes. Do not create nine endpoints by default.

- Interpretation returns validated candidate values, missing fields, unresolved choices, corrections, units, date anchors and a human-readable summary. Keep provenance per field, such as typed, selected, derived or suggested.
- Draft state binds capability, verified Flow ID, channel, sender or authenticated account, session, schema version, revision, active type, active items, compatible inactive drafts, preferences, current screen and expiry. Store only the minimum required data. Never trust a user-supplied customer ID, role, amount or ownership assertion.
- Confirmation uses a server-generated idempotency key scoped to the verified actor and request. Return an accepted receipt only after the durable write succeeds. Duplicate taps and webhook retries must return the same business outcome without repeating paid work or sending duplicate replies.
- Result snapshots carry permitted option IDs, comparable amounts, source freshness, availability basis and a short-lived opaque cursor. Scope keys to capability, verified audience, session and version. A token from another product, customer, result set or expired session must never reveal data.
- Maintain routing by verified identity and explicit allowlists. Reject unknown, retired and mismatched routes. Pagination through registry and provider lists must exhaust all pages safely, with duplicate detection and bounded retry. Never hardcode a maximum number of supported Flows. Distinguish the total number of Flows from per-request safety limits.

### 5. Customer journey

**Step 1 · [Product name]**
Use the approved artwork, a short product-specific heading, one optional description and a real example. Use one Continue action. No technical intro, second manual selector, preview page, redundant “Next step” control or repeated optional wording. Do not claim native client labels can be removed unless verified. Blank input opens editable manual entry without invoking AI. Typed input fills the same form. Retain recognised parts even when other details are missing.

**Step 2 · [Product details]**
Show “Your [trip/request/selection]” at the top of the editable form. Use full names, useful codes, dates with month names, quantities and units. Show what was understood in customer language, separate from errors. Place the type selector here. Use searchable verified choices for large catalogues and simple native selections for short lists. Offer Add and Remove only when repeated items are supported. Preserve order, prefill the next linked field when justified and allow overrides. Ask before overwriting a manual correction. Restore compatible values when switching back to an earlier type. Revalidate dependent fields after changes. Exclude hidden values from confirmation and submission.

**Step 3 · [People, quantities or preferences]**
Ask only questions that influence the outcome. Clarify per-person versus total, a range versus a fixed cap, required versus preferred and mutually exclusive choices. Preserve zero separately from missing. Validate constraints next to their fields. Do not count the same person or item twice. Explain one correction per issue. Keep every other value intact.

**Step 4 · Review**
Summarise every active input and consequential default. Provide Edit details and Edit preferences, plus Edit description when it can safely refill the form. Route each edit back to this review. Preserve all unrelated values and refresh the summary from current state. Back must not erase entries, submit a request or repeat an expensive call. Use Next when there is a distinct final action.

**Step 5 · Confirm**
Show one concise summary and a specific final action such as Find activities, Submit request or Save preferences. Never show success before acceptance. Do not imply a booking, legal filing, appointment, payment or service commitment from a search. No duplicate review screen, debug references or redundant channel instructions. Preserve mandatory disclosures and privacy rows. For simple status and consent journeys combine steps where they add no distinct decision. Document the reason.

### 6. Interpretation and Nova Lite fallback

- Parse on explicit Continue. Normalise Unicode, whitespace, punctuation, dashes, local numerals, abbreviations and approved aliases. Recognise common English, Hindi, Hinglish and Bengali expressions where supported. Do not translate identifiers. Give exact matches priority. Preserve airport codes, product IDs, order numbers and proper names. Accept only unambiguous spelling corrections. Offer labelled choices when multiple entities are plausible.
- Resolve dates with the approved product timezone and the same reference instant on both channels. Test “today”, “tomorrow”, “day after tomorrow”, weekdays, year boundaries, same-day returns, impossible dates, past dates and booking windows. Do not invent missing dates. Clarify ambiguous regional formats. Keep a manual override until explicitly replaced.
- Show a proposed interpretation before any expensive search, for example **Your trip · Delhi (DEL) → Kolkata (CCU) · 22 Dec 2026** for “elhi kolkat tomoorw” with reference date 21 Dec 2026 in India. This is a fixed test, never a hardcoded production date. Test the reverse direction too. If a customer changes a value, refresh the visible summary. Never silently choose the first airport or provider match.
- Run deterministic rules first. Use Amazon Nova Lite only for an explicitly approved, bounded ambiguity where deterministic parsing fails. WDF-1’s current fallback selects direction between two masked placeholders. It does not provide general extraction for all products. Each new capability needs its own permitted fields, output enum or schema, privacy review, timeout, cap, opt-out and test cases. If a safe input cannot be formed, ask the customer.
- Do not send raw descriptions, phone numbers, names, chats, credentials, personal records, attachments or payment data to the model. Supply only approved masked tokens. Validate model output against known candidates, request constraints and provider data. Reject invented entities, conflicting direction, unsupported dates, prices or availability. Never let model output trigger fulfilment or change access. On timeout, budget exhaustion, refusal or uncertainty preserve the draft and offer manual completion. Log only safe operational facts.

### 7. Website implementation

1. Inspect the existing public page, navigation, metadata, route, translations, design tokens, privacy disclosures and layout before editing. Preserve working sections and deep links. Look first at src/components/FlightSearch.tsx, ActivitiesFinder.tsx, PublicSearchControls.tsx, PublicSelectionControls.tsx, PublicShare.tsx and ui controls including SearchableLocationField, DateField, Select, Radio, Button and StatusBadge. Check actual component contracts. Never import Flight provider or traveller logic for unrelated products.
2. Fit the product into the existing light visual system with readable contrast, visible focus, consistent heading hierarchy, spacing and artwork. Design for touch, keyboard, screen readers, large text and long names. Labels must remain visible. Provide a polite live region for interpretation and result counts. Put focus on the first invalid field after submission. Avoid empty headings, unexplained icons and colour-only status.
3. Update the existing form inline. Show structured inputs and interpreted summary together. Make mobile filters accessible and collapsible, show applied filters as removable chips, offer Clear filters and keep sorting independent. Preserve state on browser back where safe. Cancel stale lookups, ignore out-of-order responses, debounce typing and avoid duplicate requests on render or double tap.
4. Use the existing global share dock once. Keep website sharing separate from chat results. Allow deliberate sharing only for authorised, public, non-sensitive information. Prefer a clean public URL or approved expiring token. Never put free text, private IDs, dates tied to a person, phone numbers, secure links or session data in URLs, analytics or page titles. Do not automatically share or send. Preserve existing restrictions.
5. Test 320, 390, 768 and 1440 CSS pixels, landscape, keyboard-only, zoom and reduced motion. Check sticky buttons, bottom navigation, keyboard, floating WhatsApp and language controls, safe-area padding, responsive tables, scroll, long results and modal focus. No horizontal overflow, covered actions or lost values. Record actual viewport evidence.

### Document layouts

| Document | Source | Status |
|---|---|---|
| Invoice | [`receipt_layout.py`](../../amplify/functions/payments/invoice-engine/receipt_layout.py) | Original, unchanged |
| Common documents | [`document_layout.py`](https://github.com/wecare-digital/wecare-digital/blob/9dbddde1c521d0ab04bf3cf98a70af565eae45c4/document_layout.py) | Created and tested |

Keep invoices on their dedicated layout. For generated non-invoice PDFs, follow the [shared document guide](../../src/components/documents/README.md). Website pages use [DocumentPrint.tsx](../../src/components/documents/DocumentPrint.tsx) and [renderDocument.ts](../../src/components/documents/renderDocument.ts). The Python entry point wraps the common renderer for offline jobs. Preserve customer uploads and original files unchanged.

At the 21 December review the Python entry point was verified in the PDF design package and on the linked feature revision. Check the target branch and deployed version before importing it. The package tests covered text, blank questions, structured sections and rejection of invoices, private answers and conflicting formats. The browser print check preserved 90 rows across five pages. For future changes verify pagination, the last line, public QR destination and required disclosures. Never include private form values in blank worksheets.

### 8. WhatsApp implementation

- Use a verified existing conversation and the product’s permitted entry policy. Launch only the assigned Flow. Preserve sender, WABA, app and endpoint checks. Never create a generic keyword bypass for website-only, payment-gated, consent-based or restricted services. Separate registered, published and enabled states.
- Use approved native components, short titles, consistent header imagery and footer placement. Inspect the actual F008 asset before claiming visual parity. Check current official Meta documentation and validate schema and limits in Meta before relying on them. Do not force website CSS or unsupported widgets into a Flow.
- For live choices or interpretation, verify endpoint binding, signature and encryption, key ownership, session expiry and screen transition. Document initial data, each action payload, response data, active fields and terminal completion. Keep draft interaction separate from final completion. Validate required fields only when active. Test each conditional branch, empty data, backward navigation and returning from review. A required field must never be invisible.
- For simple journeys reuse an existing permitted completion route. Do not require a dynamic endpoint without a reason. Keep old versions and sessions compatible until their approved retirement. Preserve the existing handler for historical submissions.
- Use a short bold heading, italic context, readable line breaks, numbered options, accurate totals and a few verified tags. Show More options only if another page exists, Previous options where valid and Search again or a service-specific equivalent. Bind each action to its sender and result set. Handle stale or duplicate taps. Never send hundreds of results at once.
- Use in-chat replies only for the new result experience. No outbound links, templates or unsolicited follow-ups. Check current permitted reply window and actual customer activity before sending. A form opened or submitted alone must not be assumed to authorise every later message. If blocked, stop and report the constraint. Do not alter a legacy gated template or access policy to force this pattern.

### 9. Result and service rules

| Outcome | Required behaviour |
|---|---|
| Live discovery | Show source time, meaningful sort, accurate coverage, total or unit price and optional terms. Rank only comparable results. Say “Lowest shown” for partial inventory. Group equivalent offers before truncating and preserve terms that change customer value. |
| Quote or planning | State scope, quantity, inclusions, exclusions and what depends on a later quote. Preserve “Flight planning, excluding fares” where required. Never guess inventory or fees. |
| Intake or amendment | Validate eligibility and ownership. Return the accepted summary and permitted next action. A submitted change is not an approved change. Avoid duplicate tickets. |
| Status or documents | Verify ownership before revealing existence. Show the minimum authorised status and freshness. Keep secure document retrieval inside its current approved channel. Do not request sensitive uploads through an ordinary chat message. |
| Information or guidance | Show approved source, jurisdiction, effective date and limitations where applicable. Separate informational results from decisions, eligibility, legal advice, diagnosis or financial recommendations. |
| Consent, referral or feedback | Record the confirmed choice once, explain how to change it, preserve withdrawal and never contact a third party automatically. |

Keep the same underlying option IDs, currency, units, precision, timezone, ordering, eligibility and empty-state meaning on both channels. Render fewer details in chat as necessary. Maintain separate amounts for service fees, taxes and external prices only when supplied and reconciled. Never display missing breakdown notices, fake zero prices or unverified badges. Explain material differences such as cancellation conditions, duration, location or baggage only where supported. Do not mix currencies or compare unlike units.

**Illustrative formatting only. Replace braces from a verified result before rendering.**

~~~text
*{Product} · {meaningful grouping}*
_{Location or scope} · {selected preferences}_

*1. {Option name}*
{Verified total and basis}
_{Verified attributes}_

*2. {Different option}*
{Verified total and basis}
_{Meaningful difference}_
~~~

Example website card uses the same option title, amount basis, tags and provider freshness. Buttons are native controls, never text pretending to be active. Hide unused lines. For a single accepted request say “We received your request for {service}.” Include only approved next steps. Do not invent response times. Distinguish “No matching options”, “We couldn’t load options”, “Choose a location”, “This search has expired” and “Please wait before trying again”. Preserve the customer’s inputs and offer the smallest useful correction.

### 10. Existing backend and operations

| Component to verify | Responsibility |
|---|---|
| stack-wecare-digital-FlowRegistryTable | Exact Flow ID, WABA, entry policy, lifecycle and metadata. Never key on the display name or old code alone. |
| stack-wecare-digital-SystemConfigTable / flow_triggers_config | Capability-specific trigger entry. Preserve all sibling entries with guarded updates and a before/after diff. Verify canonical defaults and legacy routes separately. |
| wecare-whatsapp-business-api / POST /wa-business/flow-data | Authenticated exchange, encrypted replies and screen routing. Keep provider work bounded. Handle ping, invalid sessions and unavailable lookups. |
| wecare-inbound-whatsapp | Verified origin, keyword dispatch, interactive action, nfm_reply, idempotent completion and permitted session reply. |
| stack-wecare-digital-WhatsAppInboundTable | Preserve inbound association, duplicate handling, retries and failure recovery. |
| stack-wecare-digital-FlowSubmissionTable | Use the central writer and stable submission identity. Store only the permitted active fields once. Keep schema and canonical identifiers explicit. |
| stack-wecare-digital-MessagesTable | Link Inbox to contact, channel, conversation, submission and structured answers. Verify actual outbound persistence and delivery evidence separately. |
| Product provider and website API | Map to a verified adapter. Keep wecare-travel-flights and flight-specific storage scoped to Flight. Do not route unrelated products through it. |

Verify the actual path for each service. Record canonical number, ID, historical aliases, entry policy, test audience, payload marker, session namespace, handlers, table keys, retention, access roles, error recovery and rollback owner. Do not provision a table, Lambda, alarm or AI integration per product by default. Match existing retention and access controls. Protect staff visibility by product, role and purpose. Never transfer Flight’s visibility policy to sensitive services.

Keep the trusted proxy and X-Forwarded-For logic, hashed TTL counters and Flight limits of 10 searches per visitor per minute, 100 per visitor per day and 3,000 globally per day. Do not borrow those counters for another product. Reuse approved controls with independent namespaces and budgets. Never change checkout, payment, Razorpay, legal acceptance or existing privacy rows. No WAF, Shield, Bot Control or new paid service. Do not expand IAM scope or enable chargeable features without explicit approval.

### 11. Performance, evidence and testing

Measure typed-to-form latency separately from provider search and WhatsApp delivery. Capture p50, p95, sample count, time range, timeouts and upstream status where available. A single successful call does not establish reliability. Compare against verified platform deadlines with margin. Minimise serial lookups, reuse safe public reference data, guard cache freshness and fall back to editable fields. Do not cache personal requests across customers. Use privacy-safe aggregate signals for interpretation path, missing-field count, edit action, provider outcome, pagination and latency. Do not log prompts, messages, tokens, phone numbers, documents, credentials or sensitive identifiers.

| Test group | Evidence required |
|---|---|
| Shared fixtures | Blank, partial, typo, transliteration, multilingual, punctuation, ambiguous entities, reversed order, invalid code, unknown location, exact IDs, contradictory details, dates and numbers. Verify the interpreted fields on both channels. |
| State | Each type and branch, back, edit both groups, edit after a correction, add/remove/reorder at boundaries, hidden fields, restored values, zero counts and changed dependencies. |
| API | Expired data, invalid payload, unsupported filter, timeout, provider 429/5xx, stale result, cap, malformed AI result, no results and retry. No fabricated response or repeated paid action. |
| Isolation | Wrong WABA, wrong capability, sender mismatch, tampered marker, stale revision, expired or replayed token, duplicate webhook, swapped cursors, duplicate keyword and concurrent submits. Verify no cross-product writes. |
| Results | Same ranking on both channels, tied prices, changed terms, reconciliation, missing tags, empty groups, next and previous pages without duplicates, session expiry and restart. |
| Operations | One accepted Workspace record, correct queue and Inbox association, role restrictions, retry safety, safe logs, health alarms and no regression in other published journeys. |
| Website | Real browser at mobile and desktop sizes, keyboard and accessibility, no overlap or overflow. Identify mocked versus live data. |
| Meta and handset | Draft validation, approved sender-only launch, typed description, visible interpretation, corrected form, confirmation, actual submission, returned content, sent/delivered/read status, More options tap and different second page. Record direct evidence for each. |

Run the register test, product-specific unit, contract and browser tests and all required repository checks. For changes affecting travel, include pytest tests/python/core -k travel, scripts/check_flight_*.mjs and scripts/check_travel_*_contracts.py. Use mocks by default. Run billable tests only after cost approval, with one approved identity and no other recipients. Never treat an API 200 as proof of result content, a read receipt as proof of pagination, or a parser replay as proof of what someone typed. Use a consented redacted handset observation for actual autofill when text is intentionally not stored.

### 12. Release and repeatability

1. Present the plan, customer copy and acceptance criteria. Wait for approval. Create a small draft PR only for the approved scope. Include tests, evidence, limitations and protected paths. Check whether repository automation can merge drafts. If it can, avoid pushing unapproved production effects. If PR creation is denied, push the approved branch and report its name.
2. Before any AWS write show dry-run output, exact apply command, incremental monthly cost or unknown, rollback command and affected assets. Wait for explicit apply and cost approval. Verify the release lock, matching successful build revision, live aliases and last known good versions. Never bypass a lock, retry cancelled jobs blindly or deploy an unrelated change.
3. Keep the Flow draft and launch restricted to the approved test identity. Validate in Meta, record independent backend and handset results, then obtain separate approval for publication and public activation. Never change an immutable asset or app binding without explaining consequences and obtaining approval. No customer messages outside approved scope.
4. Rollback must be scoped to this capability. Restore the previous alias, route, config entry and website version as appropriate. Verify other triggers are unchanged. Preserve old submissions and valid historical links. Do not assume a published Meta asset can be reverted to draft.
5. After approved implementation maintain docs/whatsapp/WDF-N.md and the existing register. Record owner, source key, keyword status, actual ID, release SHA, website job, backend versions, provider limitations, evidence date, outstanding failures and rollback. Append new numbers only. Never recycle retired numbers or commit private test details. Rerun python -m pytest tests/python/core/test_wdf_register.py. Update the shared standard only when the rule applies across products.

### Stop conditions

Return a status matrix of **Verified / Failed / Unverified / Blocked**, each with evidence and a next action. Stop before implementation if the design is unapproved. Stop before customer contact, cost, deployment, publication or rollout without the corresponding authority. Keep blocked and protected journeys closed. If the product has no reliable data source, propose a clearly labelled enquiry or manual review only when the business can fulfil it. Never substitute invented results.

---

# Audit appendix • 21 December 2026

[Source snapshot at 56787412c](https://github.com/wecare-digital/wecare-digital/tree/56787412c6481b2c17556de072c8f7d600c26979) · [Planning register](https://github.com/wecare-digital/wecare-digital/blob/wecare.digital/docs/whatsapp/README.md) · [Existing WDF standard](https://github.com/wecare-digital/wecare-digital/blob/wecare.digital/docs/whatsapp/WDF-STANDARD.md)

## How many Flows?

The current plan has **52 distinct customer journeys**. There are 51 after Flight. For each proposed journey allow at most one new customer Flow, subject to eligibility and existing-asset checks. Use the matching web experience, often an existing page or component. Do not multiply the count by channel or create 52 new websites.

| Decision | Journeys | Net new assets in baseline |
|---|---:|---:|
| Retain WDF-1 | 1 | 0 |
| Proposed, including paused WDF-2 | 39 | Up to 39 |
| Inspect and reuse existing assets | 8 | 0 |
| Protected review, preserve existing path | 4 | 0 |
| Total | 52 | Up to 39 |

43 plans lack a published mapping. The four protected plans account for the difference between 39 and 43. If all four are independently approved and need new assets, the upper bound becomes 43. Replacing all eight legacy assets as well would yield 51. These are planning scenarios. No additional asset is approved by this audit. Some proposed journeys, including Contribute, may need no standalone Flow.

## What was checked

- The register contains 52 unique source keys and 52 distinct normalised keyword candidates. The two register tests passed. All 44 active display slugs, 36 shop product slugs, 11 WhatsApp entry slugs and five service-choice slugs were covered. Their union is 47. The remaining five keys are contact, referral, track-request, dastavez-drafting and dastavez-legal-reference. Active catalogue status does not certify a live journey.
- Website evidence uses the dated publicPages manifest. An exact path match is registration evidence only. Shared pages, commerce paths and secure service routes require individual checks. The six non-drafting Dastavez legal paths are grouped for discovery review. Case status still requires separate access review. No proof of a working product-level web session is implied.
- A fresh read-only AWS registry check found 10 rows. Nine distinct canonical IDs show metaStatus PUBLISHED. Only WDF-1 has registry status PUBLISHED. The other eight show DRAFT there. The extra row is historical flight draft 2684704509047883. It shares WD-F009-FLIGHT with 1701410018383986, so code alone is unsafe. These are registry observations, not a direct fresh Meta inventory. Check Meta before creating or reusing any asset.
- In SystemConfig flow_triggers_config the observed configured entry was flight_search with flight enabled for all. This does not rule out other short links, default contracts, authenticated website launches or gated triggers. No other candidate has been reserved or certified free. Four legacy rows lacked flowCode and entryMode in the registry projection, covering WDF-45 through WDF-48. Check their individual handlers before migration.
- The canonical source explicitly keeps Orders, Track Request and Vault outside separate Meta Flows. Keep Customer ID protected too. Referral has an authenticated website-only launch. Pickup has a guarded historical marker. Preserve those boundaries. No new Lambda, table, keyword or publication is implied.
- WDF-1 is a reference with open handset pagination evidence and a previously observed latency alert. Its dated release note is historical. Re-read aliases and health at implementation time. WDF-2 is paused. Activities source already exposes GET /travel/cities, GET /travel/activities, POST /travel/activities/recommend and GET /travel/activities/{productId}. The recommendation handler accepts a coordinate pair, IATA or city name and bounds price filters. It does not establish dated availability or a booking guarantee. No live inventory test was run for this audit.

## Product register

Each row is a separate planning identity. “1” means one proposed asset to assess. “0” preserves an existing route or holds a protected decision. The final column is suggested scope. Candidate keywords are not launch instructions. Refer to the CSV or interactive register for IDs, route evidence and source matches.

| Plan | Product or service | Stage | New | Candidate | Scope and constraint |
|---|---|---|---:|---|---|
| WDF-1 | Elsewhere · Flight | Published | 0 | FLIGHT | Keep Flight and FLIGHT unchanged. Close handset pagination and check latency before sign-off. |
| WDF-2 | Activities | Proposed | 1 | ACTIVITIES | Use city lookup with or without an airport. Verify recommendation coverage and price basis. |
| WDF-3 | Elsewhere · Trip | Proposed | 1 | TRIP | Collect destinations, dates and party details. Return planning scope without invented inventory. |
| WDF-4 | Elsewhere · Visa | Proposed | 1 | VISA | Collect destination, purpose and travel window. Show verified preparation requirements only. |
| WDF-5 | Elsewhere · Rail | Proposed | 1 | RAIL | Collect stations, date and class. Verify live timetable rights before promising departures. |
| WDF-6 | Elsewhere · Cruise | Proposed | 1 | CRUISE | Collect region, sailing window and party size. Separate planning from cruise fares. |
| WDF-7 | Arogya Yatra | Proposed | 1 | AROGYA YATRA | Limit to travel logistics. Keep health information and medical assessment out of chat. |
| WDF-8 | Expo Week | Proposed | 1 | EXPO WEEK | Collect destination interests. Show confirmed event information only. |
| WDF-9 | Panchang | Proposed | 1 | AASTHA PANCHANG | Ask location, date and guidance type. Make timezone and calendar source explicit. |
| WDF-10 | Aastha · Samagri | Proposed | 1 | AASTHA SAMAGRI | Select ritual, kit and quantity. Confirm contents and stock before displaying availability. |
| WDF-11 | Aastha · Vidhi | Proposed | 1 | AASTHA VIDHI | Select ritual and language. Return approved preparation guidance. |
| WDF-12 | Anew | Proposed | 1 | START A CONVERSATION | Preserve the existing conversation entry. Check consent and avoid sensitive details. |
| WDF-13 | MatterCount | Proposed | 1 | ATMOS MATTERCOUNT | Collect reporting scope and period. Require verified source records before calculations. |
| WDF-14 | Nano Climate | Proposed | 1 | ATMOS NANO CLIMATE | Resolve location and timeframe. Show measured and forecast values separately. |
| WDF-15 | Bharat Search · Economy | Proposed | 1 | BHARAT SEARCH ECONOMY | Select indicator, geography and period. Include source and release date. |
| WDF-16 | Bharat Search · Geography | Proposed | 1 | BHARAT SEARCH GEOGRAPHY | Resolve place and administrative level. Distinguish namesakes and boundaries. |
| WDF-17 | Bharat Search · Indices | Proposed | 1 | BHARAT SEARCH INDICES | Select instrument or index and date. Verify data licence and freshness. |
| WDF-18 | Bharat Search · IP | Proposed | 1 | BHARAT SEARCH IP | Select right type and search term. Avoid conclusions on ownership or clearance. |
| WDF-19 | Bharat Search · Jan Suvidha | Proposed | 1 | BHARAT SEARCH JAN SUVIDHA | Ask service and jurisdiction. Show verified public-service guidance. |
| WDF-20 | Bharat Search · Registry | Proposed | 1 | BHARAT SEARCH REGISTRY | Choose register and permitted public identifier. Minimise disclosure. |
| WDF-21 | Bharat Search · Statistics | Proposed | 1 | BHARAT SEARCH STATISTICS | Select dataset, region, period and units. Preserve source metadata. |
| WDF-22 | Bharat Search · Yojana | Proposed | 1 | BHARAT SEARCH YOJANA | Ask scheme topic and location. Never guarantee eligibility. |
| WDF-23 | Clear Closure · Case Submission | Proposed | 1 | CASE SUBMISSION | Collect minimal case category and goal. Keep evidence in the secure channel. |
| WDF-24 | Contact support | Proposed | 1 | CONTACT | Route by topic and urgency to an approved support queue. |
| WDF-25 | Contribute | Proposed | 1 | CONTRIBUTE | Keep contributions in the existing website process. Consider information only. |
| WDF-26 | Customer ID | Protected review | 0 | CUSTOMER ID | Preserve verified identity lookup. Avoid account enumeration and public identifiers. |
| WDF-27 | Dastavez · Drafting | Proposed | 1 | DASTAVEZ DRAFTING | Choose document type and context. Keep sensitive drafting content protected. |
| WDF-28 | Dastavez · Legal Reference | Proposed | 1 | DASTAVEZ LEGAL REFERENCE | Use a category selector for public legal references. Keep restricted case status separate. |
| WDF-29 | Dastavez · Registration | Proposed | 1 | DASTAVEZ REGISTRATION | Ask jurisdiction and document type. Distinguish preparation from filing. |
| WDF-30 | Drop Docs | Migration review | 0 | DROP DOCS | Retain the payment-gated document entry and verified target request. |
| WDF-31 | GetKosh | Proposed | 1 | GET KOSH | Explain the service scope. Do not imply stored value or a balance. |
| WDF-32 | Clear Closure · Guided Resolution | Proposed | 1 | GUIDED RESOLUTION | Ask resolution stage and objective. Verify ownership before case disclosure. |
| WDF-33 | Hilos | Proposed | 1 | HILOS | Collect business workflow requirements. Avoid customer records in the brief. |
| WDF-34 | Hunar · Kaushal | Proposed | 1 | HUNAR KAUSHAL | Ask skill goal, experience and time. Show verified learning options. |
| WDF-35 | Hunar · Prastuti | Proposed | 1 | HUNAR PRASTUTI | Ask career goal and output type. Keep CV uploads protected. |
| WDF-36 | Partner · Kiosk | Proposed | 1 | KIOSK | Ask location and setup requirements. Check service area and hardware availability. |
| WDF-37 | Leave Review | Migration review | 0 | LEAVE REVIEW | Respect existing feedback entry and consent. Do not republish comments automatically. |
| WDF-38 | Partner · Merchandise | Proposed | 1 | MERCHANDISE | Ask item, variant and quantity. Confirm stock before a quote. |
| WDF-39 | Niji Setu · Masked calls | Proposed | 1 | NIJI SETU | Confirm consent and permitted call purpose. Never expose masked numbers. |
| WDF-40 | Niji Setu · Khata | Proposed | 1 | NIJI SETU KHATA | Collect invoicing requirements only. Preserve billing permissions and existing controls. |
| WDF-41 | Niji Setu · Parichay | Proposed | 1 | NIJI SETU PARICHAY | Collect approved profile fields and visibility. Obtain consent before publishing. |
| WDF-42 | Orders | Protected review | 0 | ORDERS | Keep authenticated order access and invoice controls. |
| WDF-43 | Clear Closure · Paperwork | Proposed | 1 | PAPERWORK | Verify active case and document requirements. Keep files in the authorised path. |
| WDF-44 | Referral | Migration review | 0 | REFERRAL | Retain authenticated website launch only. No referral keyword or third-party outreach. |
| WDF-45 | Request amendment | Migration review | 0 | REQUEST AMENDMENT | Verify an eligible request and proposed change. Preserve the existing approval path. |
| WDF-46 | Request Pickup | Migration review | 0 | REQUEST PICKUP | Preserve payment gates. Verify legacy completion marker before accepting any pickup. |
| WDF-47 | Track shipment | Migration review | 0 | SHIPMENT TRACK | Verify shipment ownership. Show current courier status and time. |
| WDF-48 | Submit Request | Migration review | 0 | SUBMIT REQUEST | Verify the existing order. Deduplicate inbound completion and preserve eligibility. |
| WDF-49 | Subscribe | Migration review | 0 | SUBSCRIBE | Preserve topic choice, consent and opt-out. Avoid duplicate subscriptions. |
| WDF-50 | Track Request | Protected review | 0 | TRACK REQUEST | Keep existing authenticated tracking. Verify ownership before status disclosure. |
| WDF-51 | UdyamBids | Proposed | 1 | UDYAM BIDS | Ask industry, location and deadline. Return verified tender listings and freshness. |
| WDF-52 | Vault | Protected review | 0 | VAULT | Use the existing secure file selection and delivery path. Do not add a duplicate Flow. |

## Reuse in the next chat

Ask the assistant to read this file and say “Use the Website and WhatsApp master prompt for [WDF-N]. Read the latest GitHub register and audit the existing website, API and Flow routing. Show the proposed screens, customer copy, contract, example results, gaps, costs and tests first. Design only. Preserve protected routes and keep WDF-2 paused until separately released.”

Use [README.md](README.md) for current planning identities. The dated [audit CSV](audit-2026-12-21/flows.csv) and [interactive register](audit-2026-12-21/register.html) preserve the 52-row snapshot. Import Meta IDs as text to preserve every digit. Download the HTML to use its filters. When the catalogue changes, append to the current register and date any new snapshot. Verify live routing separately.
