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
4. Workspace Shop tabs All orders / Flight searches / Booking requests, customer detail timeline, source website or WhatsApp + timestamp + reference + status, links to existing requests/Flow responses and Inbox. Seat selection only with real provider support. Verify filters, export and permissions.
5. Meta: clone immutable published F009 into reviewed draft only when it can display a correct server-issued reference before confirmation; verify exact published/available status and errors, routing and alias parity before cutover. Reuse approved Subscribe for profile changes after verified publication; retain recovery path. Avoid sending customer messages during tests.
6. Browser/device matrix desktop Chromium/Firefox/WebKit, iOS Safari/webview, Android Chrome/webview; manual location/voice/text support, storage blocked, no AbortController, slow network, keyboard and error handling. Expand to other product modes through same customer auth/profile and typed request/search foundation. No duplicate form or storage for each product.
7. New product public-launch automation should remove redundant manual publishing guards only on owner-approved validated releases, not authentication, payment, security, spend caps, failure monitoring or protected release checks.

## Release gate
Draft change: not a live launch. Run exact-head full CI, checkout/browser suite and synthetic authenticated/non-authenticated tests, verify the auth allowlist pair and dedicated package, maintain non-breaking order of deployment, and verify live Meta and AWS readbacks. Do not merge or manually bypass the existing protected release pipeline without verification.
