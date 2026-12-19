# Build notes: "Send these results to WhatsApp" (PR11 build)
Status: built, shipped OFF. Design and decision list: `travel-whatsapp-share.md` (#3671). The owner approved the recommended option for decisions A to F. No AWS call was made and nothing was deployed or registered while building this.

## What was built
| Piece | File |
| --- | --- |
| Lambda `wecare-travel-share` (single file, stdlib + boto3) | `amplify/functions/core/travel-share/handler.py` |
| Deploy script (`--dry-run`, `--enable`, `--disable`) | `scripts/deploy_travel_share.py` |
| Page block, shown only when the Lambda says enabled | `src/components/flight/ShareToWhatsApp.tsx`, wired in `src/components/FlightSearch.tsx` |
| Consent copy, request builder, status parser (pure) | `src/components/flight/share.ts` |
| Tests | `tests/python/core/test_travel_share.py`, `test_travel_share_deploy.py`, `scripts/check_travel_share_ui.mjs` |
| Gate that runs the Python tests and static contracts | `scripts/check_travel_share_contracts.py` |

## How a send works
1. The page calls `GET /travel/share/status`. Anything other than `{"enabled": true}` hides the block. The Lambda reports enabled only when `TRAVEL_SHARE_ENABLED` is true **and** `TRAVEL_SHARE_TEMPLATE` is non-empty.
2. Decision A. The visitor verifies with the existing customer WhatsApp OTP (`requestOtp` / `submitOtp` in `src/lib/customerAuth.ts`, not remembered on the device). The page sends the resulting Cognito access token as `Authorization: Bearer`.
3. `POST /travel/share` body (at most 2 KB, JSON, unknown fields refused): `trip`, `legs[{from,to,date}]`, `returnDate`, `adults`, `children`, `infants`, `infantSeats`, `cabin`, `consentVersion`, `whatsappConsent: true`. There is no phone field and no free text.
4. The Lambda checks the origin, validates every field, builds the summary itself, and calls Cognito `GetUser` with the token. It requires the customer pool and app client in the token claims and takes the `phone_number` from the account. The message goes only to that number.
5. Idempotency claim (conditional write, key = SHA-256 of phone, summary, UTC day), then caps: 3 per IP, 2 per phone, 300 global, per UTC day. Caps fail closed (`503 cap_unavailable`). A refused request releases its claim.
6. Send: internal invoke of `wecare-whatsapp-business-api:live` with `/wa-business/messages/send/template`, exactly as `customer-whatsapp-auth` does for the OTP. Sender is WABA1 phone number id `1016149501586345` (decision F). A failed send marks the claim `failed`, so the visitor can retry; a crashed invocation leaves `sending`, which blocks until the next UTC day (no message is preferred to a double message).
7. The record in `wecare-travel-share-records` holds the claim, status, phone hash, the consent version and the server's own consent text verbatim (decision C), and an `expiresAt` TTL. It holds no phone number, no summary and no price.

Logs carry event names, outcome, error type and a 12-character SHA-256 prefix of the phone. Never the phone, token, IP, or summary text (a test asserts this).

## The narrowest mechanism used, and what stops short
* **Outbound**: the internal Lambda invoke the design doc lists. The sender treats an event with no API Gateway request context as internal, so the access control is IAM `lambda:InvokeFunction` on that one alias, granted by `deploy_travel_share.py` to the new role only. Template category UTILITY means the sender's marketing-consent gate does not apply; if Meta ever reclassifies the template as MARKETING the send is refused for non-opted-in numbers, which is the safe failure.
* **CRM (decision E): consent plumbing only, not wired.** `core/crm` `POST /crm/leads` needs a `contactId`, forces `source=MANUAL`, and an internal invoke would arrive with no actor. Writing a lead from here would mislabel its provenance and needs a contact id that does not exist yet. `crm_service.capture_lead` is in the shared layer, which a single-file Lambda does not carry. Stopped at the boundary: `CRM_WIRED = False`, the status route returns `crm: false`, the page never shows the CRM box, and the server answers `400 crm_not_enabled` if a CRM consent arrives. The CRM consent id and text are already fixed in `share.ts` and `handler.py`, and a test keeps them identical. **Remaining**: a small PR in `core/crm` that adds an internal-only capture action with a public source value (for example `TRAVEL_SHARE`), `source_ref` = the idempotency key, subject = route, detail = summary plus consent version and time, no prices; then set `CRM_WIRED = True` and store the phone for that case only. That PR should also set the retention period.
* **Verification limit (decision A)**: the existing OTP only reaches numbers registered as customers (self-sign-up is off, and the pool uses `PreventUserExistenceErrors`). An unregistered number sees "not registered" and cannot send. This is the safe reading of option A and is a product limit the owner should know about.
* **Link back**: the template button URL carries a compact token, for example `r~DEL-BOM-20270128_BOM-DEL-20270204~2.1.0.0~E` (trip `o|r|m`, legs `FROM-TO-YYYYMMDD` joined by `_`, `adults.children.infants.infantSeats`, cabin `E|P|B|F`). `FlightSearch.tsx` does not read `?s=` yet, so the link opens the empty search page. The prefill is the separate small PR the design doc names. It must validate the token the way `handler.validate_search` does.
* **Privacy row for `/elsewhere/flight`**: not added. Product-data policy rows render whether or not the flag is on, so a row describing the feature would be wrong while it is off. Add it in the PR that enables the feature, together with the owner-approved text (what is sent, to whom, how to withdraw). `check_product_data_policies.mjs` still passes and the existing "excludes fares" copy is untouched.
* **Template registry**: no `Template` entry was added to `whatsapp_templates.py` and no name was invented. Add it after Meta approves, so `check_whatsapp_template_payloads_live.py` audits it.

## Defaults the owner did not set (change if wrong)
* Consent record retention: 365 days (`TRAVEL_SHARE_RETENTION_DAYS`, DynamoDB TTL on `expiresAt`).
* Route throttle 2 requests/s, burst 5 (API Gateway backstop; the per-phone, per-IP and global caps are in the handler).
* Display of the route uses IATA codes ("DEL to BOM"), because the server accepts no free text. The design doc's sample used city names.

## Owner steps (in order)
1. **Submit the template to Meta** (WABA1). Nothing in this repo submits it.
   * Category: UTILITY. Language: `en`. Header: none. Name: your choice (lowercase letters, digits, underscore).
   * Body:
     ```
     Hello. Here is the flight search you asked us to send from WECARE.DIGITAL.
     Route: {{1}}
     Dates: {{2}}
     Travellers: {{3}}
     Cabin: {{4}}
     Open the search to see current fares. Fares change and are not included here.
     ```
   * Body samples: `DEL to BOM`, `28 Jan 2027, return 4 Feb 2027`, `2 adults, 1 child`, `Economy`.
   * Button: URL, label `View search`, URL `https://wecare.digital/elsewhere/flight/?s={{1}}`, sample `r~DEL-BOM-20270128_BOM-DEL-20270204~2.1.0.0~E`.
2. Once approved, add its `Template` entry to `lambda_utils/whatsapp_templates.py` (separate PR) so the live payload audit covers it.
3. Deploy with the flag off: `python scripts/deploy_travel_share.py --dry-run`, review, then `python scripts/deploy_travel_share.py`. It creates the table, role, Lambda, alias, two routes and one alarm. Add the two routes to `docs/continuity/API-AUTHORIZATION-REGISTER.json` (auth NONE by design: the handler verifies the customer token, origin, caps and the flag) and run `scripts/audit_route_auth.py`.
4. Set the template name and enable for testing: `TRAVEL_SHARE_TEMPLATE=<approved name> python scripts/deploy_travel_share.py --enable`. Send to one registered test number. Check the message, the button link and `wecare-travel-share-records`.
5. Add the privacy row (see above), then announce.

## Manual checklist (before step 4's go-ahead)
- [ ] With the flag off, `GET /api/travel/share/status` returns `enabled:false`, `/elsewhere/flight` shows no share block, `POST /api/travel/share` returns 404 `disabled`.
- [ ] Enabled: block appears after results; keyboard and screen-reader pass; consent box starts unticked; Send is disabled until ticked.
- [ ] Registered test number: code arrives, verification works, message arrives once, double click sends once.
- [ ] Unregistered number: clear "not registered" message, nothing sent.
- [ ] Third send to the same number the same day returns the limit message.
- [ ] Message holds no price. CloudWatch logs hold no phone number, token, IP or summary text.
- [ ] A staff-pool token and an expired token are refused (401).
- [ ] Meta delivery status for the template is UTILITY, not reclassified.

## Rollback
1. `python scripts/deploy_travel_share.py --disable` (flag off, page hides the block, API answers 404 `disabled`). Takes one alias publish.
2. Or point the alias back: `aws lambda update-alias --function-name wecare-travel-share --name live --function-version <previous>` (the script prints the previous version on every move).
3. Routes, role, table and alarm may stay. The table holds consent records: keep it. To remove it later, disable deletion protection first.

## No secrets
No secret is read, stored or placed in an env var. The Lambda needs none: Cognito `GetUser` is unsigned, and Meta credentials stay inside the existing sender Lambda. Env holds only the flag, the template name, table and function names, caps and the allowed origin.

## Not verified here
No AWS call or deploy was made, so these are unproven against live: that the customer pool returns `phone_number` in `GetUser`; that the sender accepts a UTILITY template with a URL button through `components`; that API Gateway forwards `Authorization` on `/api/travel/share`; that the `python3.15` runtime string matches the other travel Lambdas at deploy time; the table, role and route creation in the deploy script (exercised only by `--dry-run` and unit tests).
