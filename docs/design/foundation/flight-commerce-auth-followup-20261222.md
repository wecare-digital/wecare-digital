# Flight commerce normalization — authentication slice
Base inspected: 15422aedecf125bc891e6aebd68950aa730cb001. Read-only AWS MCP observation: travel-flights live alias v26. Meta connected WECARE.DIGITAL app is administered by the user. AWS Context returned no agent contexts.

## This patch
- Reuse customer Cognito session and existing commerce profile readiness on all FlightSearch entry points, including linked searches. Existing complete profiles skip review; incomplete profiles use existing Auth. Verified owner comes from the live Cognito access token; public airport and prompt parsing remain available.
- Canonical Flight auth return is allowlisted in browser and server. Preserve a validated itinerary only in a short-lived one-use session storage entry, then refill the form (explicit search after login). If storage fails, manually enter the route again. No profile, token, prompt, reference, or fare is persisted in the browser handoff.
- HTTP fare endpoint independently verifies the customer token using the existing shared customer_auth module; direct IAM-only F009 route remains unchanged. Include auth module dependencies in dedicated travel package. The API still uses the old server search correlation ID; durable owner binding is not part of this patch.
- Shared profile loader, auth review and WhatsApp share status feature-detect AbortController, falling back to the existing deadline helper. No new provider/token. No production launch or publication in this patch.

## Fresh live database metadata audit (AWS Data Analytics; no customer records read)
- FlowSubmissionTable: primary submissionId, indexes by flow code, phone, orderId and status, but no customerId-createdAt index. Do not use phone as authorization.
- ServiceRequestsTable: requestId primary, orderId-index, customerId-createdAt-index. Reuse for actual booking/service requests after a validated transition rather than mislabeling a search as a request.
- OrderTable: orderId primary, customerId-createdAt-v2-index and legacy customerId-createdAt-index, source and order status indexes. Reuse existing paid/order flows. Do not mint a second order on retries.
- ContactsTable: id primary, phone/email/BSUID indexes; distinct from verified Cognito subject. Use existing ownership claim, not client-provided identity.
- TravelAlerts is still an active table with emailKey/alertId key. The public Flight UI already lacks fare alerts. Retire actual fare-alert jobs/endpoints only after inventory, disable new subscriptions, review retention and customer obligations; do not remove error/operational/security monitoring.

## Next increments (not implemented here)
1. Server-enforce shared profile readiness on flight requests, using authenticated profile authority; no client assertion. Ensure auth-first and backend-first deployment are compatible, verify gateway authorization forwarding and CORS, cold package imports, token expiry and staff-token rejection.
2. Create customer-owned Search ledger (server UUID per request, product, channel, owner, normalized validated itinerary, timestamp, status, expiry; no raw prompt or tokens). CustomerId-createdAt access pattern; server ownership authorization for lookup, pagination and staff access. Plan migration/backfill separately; don't claim ownership from historical phone alone.
3. Create booking request via existing service-request repository; server allocates idempotent request UUID, links searched offer and search UUID, later order ID and provider booking ref if available. Record actual transitions only. Keep UUID search reference and booking acknowledgement distinct. Preserve confirmation and customer timeline across channels.
4. (Implemented, see below) Workspace Shop tabs All orders / Flight searches / Booking requests, customer detail timeline, source website or WhatsApp + timestamp + reference + status, links to existing requests/Flow responses and Inbox. Seat selection only with real provider support. Verify filters, export and permissions.
5. Meta: clone immutable published F009 into reviewed draft only when it can display a correct server-issued reference before confirmation; verify exact published/available status and errors, routing and alias parity before cutover. Reuse approved Subscribe for profile changes after verified publication; retain recovery path. Avoid sending customer messages during tests.
6. Browser/device matrix desktop Chromium/Firefox/WebKit, iOS Safari/webview, Android Chrome/webview; manual location/voice/text support, storage blocked, no AbortController, slow network, keyboard and error handling. Expand to other product modes through same customer auth/profile and typed request/search foundation. No duplicate form or storage for each product.
7. DONE (owner decision, 2026-12-22): the manual publish guard is removed so new travel/flight features are live when created. `TRAVEL_SHARE_ENABLED` now defaults to ON when unset (explicit `false` stays as the emergency kill switch; an unset `TRAVEL_SHARE_TEMPLATE` still means not configured), `scripts/deploy_travel_share.py` creates enabled and preserves the live flag on re-run (`--disable` kept), and `scripts/migrate_flight_replacement_20261221.py` is marked completed/historical. Kept: authentication, payment, security, spend caps and rate limits, failure monitoring, CI release checks, the WhatsApp Flow trigger audience config. `TRAVEL_ALERTS_ENABLED` is unchanged.

## Release gate
Draft change: not a live launch. Run exact-head full CI, checkout/browser suite and synthetic authenticated/non-authenticated tests, verify the auth allowlist pair and dedicated package, maintain non-breaking order of deployment, and verify live Meta and AWS readbacks. Do not merge or manually bypass the existing protected release pipeline without verification.

## Implemented: customer and staff views of flight records
- Customer Orders page (`src/components/orders/CustomerTravelRecords.tsx`, `src/lib/customerTravelRecords.ts`): own rows only via `GET /travel/my-records` with the customer token; refetch on token change; quiet "Show more" only when the server returns `nextCursor` (sent back as `before`, shape-validated); no empty-state text; reference ids are select-all.
- Workspace Commerce (`src/pages/ws/commerce/index.tsx`): tabs All orders / Flight searches / Booking requests. A website search row links to `?view=bookings&search=<id>`, which filters the loaded page by `flightSearchId`. Staff-only: `/travel/staff-records` requires Admin or Operator.
- Customer detail (`src/panels/workspace/customers`, `src/components/ws/customers/CustomerList.tsx`): one shared `TravelRecords` component shows website ledger rows plus WhatsApp F009 submissions, de-duplicated by reference id (ledger wins), with source, timestamp, status, reference. Orders for the same customer appear in the adjacent order history section.
- Guard: `scripts/check_travel_records_ui.mjs` (registered in `scripts/check_release_contracts.py`).

## Known gaps (not fixed here)
- No export exists on any commerce view (`src/components/workspace/commerce/Orders.tsx` has none); flight rows have none either.
- `list_records` (`amplify/functions/shared/lambda_utils/ecommerce/travel_records.py`) filters by `kind` after `Limit=50` on the customer index, so a kind-filtered customer page can be sparse. Needs a customer+kind key or loop-until-full.
- `/travel/staff-records` rejects calls with neither `customerId` nor `kind`; a contact without `checkoutCustomerId` therefore shows only WhatsApp rows, not website ledger rows (no phone-to-customer authority, intentionally).
- WhatsApp F009 rows are loaded only on the first page and are capped at 50; "Older shared records" replaces the page rather than appending.
- The search-to-booking filter is client-side over the loaded page; a server `flightSearchId` filter is needed for completeness.
- WhatsApp-originated booking requests have no ledger row (`channel` is hard-coded "website" in `request_booking`).

## Reuse by other products: gap list (not built)
- Ledger kinds are fixed to `KINDS = {"search","booking_request"}` and the item has no `product` field: `travel_records.py`. Add `product` and generic kinds first.
- Handler routes are flight-specific (`amplify/functions/core/travel-flights/handler.py`, `/travel/search`, `/travel/my-records`, `/travel/staff-records`); an Activities search would need a product-neutral route or one per product.
- Customer parser and UI (`src/lib/customerTravelRecords.ts`, `CustomerTravelRecords.tsx`) hard-code flight wording ("Flight search", origins/destinations itinerary). Needs a per-product label and itinerary adapter.
- Staff tabs (`src/pages/ws/commerce/index.tsx`, `TravelRecords.tsx`) are flight-only; add a `product` filter.
- Activities (`src/pages/elsewhere/activities.tsx`: `ActivitiesFinder`, `ElsewhereTravelAssistant`) and Cruise/Rail/Trip/Visa/Arogya pages (`src/pages/elsewhere/*.tsx` via `src/components/ProductPage.tsx`) create no search ids or requests; they use `CatalogueEstimate` only. No ProductPage product writes to the ledger.
- WhatsApp: only flow F009 (`WD-F009-FLIGHT`) is read by `TravelRecords.tsx`; other flows have no reference id mapping.
## Activities on the same foundation
- `/elsewhere/activities` search needs a signed-in customer with a complete profile (`customerSearchAccess`) and resumes through `src/lib/searchResume.ts` (shared) and `src/lib/activityResume.ts`. Flight resume is unchanged.
- `POST /travel/activities/search` (and the now authenticated `GET /travel/activities`, `POST /travel/activities/recommend`) verify the customer token in `wecare-travel-activities`; the server issues the UUID (`new_reference`), shown as "Activity search ID".
- Ledger kinds `activity_search` and `activity_request` with a `product` field (`flight` default for older rows) in `TravelCommerce`; same two indexes, no table change. Stored: validated criteria and productId/title/display price. Not stored: prompts, tokens, seed titles, links, descriptions.
- `POST /travel/activities/request` accepts only `{activitySearchId, productId, preference}` from a fixed list, owner-bound and idempotent. No order or payment is created.
- Orders section and `/ws/commerce` (Activity searches / Activity requests tabs) show the product. `ElsewhereTravelAssistant` free text is not recorded.
- Still open: ledger rows are not yet linked to service requests; the Assistant prompt flow has no search id.

## Product inventory: customer search, quote, lookup and request flows (20261222)
Class (a): public informational tool, stays anonymous. Class (b): customer request or order-like flow.

| Product | Path | Class | Before | After |
|---|---|---|---|---|
| Flight, Activities | `FlightSearch`, `ActivitiesFinder`, `ActivityRequest` | b | Done in earlier PRs | Unchanged |
| Dastavez AI review (Claude Sonnet) | `src/components/dastavez/SonnetReview.tsx`, `POST /dastavez/legal/ai` (stack `wecare-dastavez-sonnet`) | b | Signed in only (no profile check). Client-made request id, never shown | `customerSearchAccess` gate. Server returns a UUID from `reference_ids.derived_reference(requestId, actor)` (retry gives the same ID), shown as "Review ID". Existing usage table, no new table |
| Service requests, paid request/application, DropDocs, Vault | `src/components/orders/*`, `/services/*`, `/ecommerce/checkout` | b | Already behind sign-in and profile. Live `WD-SR-`, `WD-AMD-`, `WD-PU-`, `WD-REQ-`, `WD-PAY-` references | Unchanged (live formats, payment journeys) |
| Shop product pages and checkout | `src/pages/shop`, `src/pages/checkout` | b | Cart and checkout sign-in, `WD-ORD-` / `WD-PAY-` | Unchanged |
| MatterCount cloud cases and records | `src/components/mattercount/Cloud*Panel.tsx`, `/mattercount/v1` | b (private storage) | Signed-in token on every call, own case/record/snapshot ids in its own tables | Unchanged. Not a request, no profile needed |
| Vayulok environment, Nano Climate | `src/pages/atmos/nano-climate.tsx`, `GET /vayulok/environment` | a | Anonymous public weather/air data | Unchanged, guarded by `check_product_foundation.mjs` |
| Bharat search (economy, geography, indices, ip, jan-suvidha, registry, statistics, yojana) | `src/pages/bharat-search/*`, `BharatSearchPage.tsx` | a | Static catalogue and public data, no backend call | Unchanged |
| Aastha, Hunar, Niji-setu, Udyam bids, Get-kosh, Expo week, Dastavez references and registration | `src/pages/*` | a | Informational or static tools, no customer search against our backend | Unchanged |
| Cruise, Rail, Trip, Visa, Arogya Yatra | `src/pages/elsewhere/*` via `ProductPage` | a | `CatalogueEstimate` only, creates no search or request | Unchanged. A request flow added later must use `customerSearchAccess` |
| Contact location, support widget, site language, embedded signup | `ContactLocation.tsx`, `SupportWidget.tsx`, `EmbeddedSignupPanel.tsx` | a | Public map, weather, translation, partner interest | Unchanged |

Guard: `scripts/check_product_foundation.mjs` (registered in `scripts/check_release_contracts.py`); server test `scripts/dastavez_pilot/test_pilot.py::test_server_reference`.
