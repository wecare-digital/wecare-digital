# Design: optional flight price alerts for /elsewhere/flight (PR13)
Status: built behind a flag, OFF by default. Nothing is deployed and no AWS call was made by this PR. The owner approved building it; the owner decides each item under "Decisions needed" before anything is switched on.
## What it does
A visitor who has run a search can ask for one email when a fare for that search drops below an amount they type. The email says only that a fare is below their amount and links back to the search page. No fare is stored, logged, returned to the browser by the alert routes, or put in the email.
v1 is email only. WhatsApp waits for the verification and template decisions in `travel-whatsapp-share.md` (items A and B).
## Flag
`TRAVEL_ALERTS_ENABLED` (default `false`) is read by every Lambda.
| Handler | Flag off |
| --- | --- |
| subscribe `GET /travel/alerts/status` | `{"enabled": false}`. The page shows nothing. |
| subscribe `POST /travel/alerts` | 404 `disabled`, no AWS call |
| confirm | 404 page |
| runner | returns `{"status":"disabled"}`, no AWS call |
| unsubscribe | **still works.** Withdrawing consent never depends on the flag. |
## Data model
New DynamoDB table `stack-wecare-digital-TravelAlerts` (on-demand, SSE on, TTL attribute `expiresAt`). Created only by `deploy_travel_alerts.py --apply --create-table`. No GSI in v1: the table is small (3 alerts per address, a daily cap on new ones), so the runner scans it once a day. Add a status GSI if it ever reaches tens of thousands of rows.
| Attribute | Notes |
| --- | --- |
| `emailKey` (partition) | First 32 hex of HMAC-SHA256(pepper, normalised address). Keyed, so a leaked table cannot be checked against an address list. |
| `alertId` (sort) | 128-bit random hex |
| `status` | `PENDING`, `ACTIVE`, `UNSUBSCRIBED`, `EXPIRED` |
| `email` | The address, stored only because mail must be sent to it. Removed on unsubscribe and on expiry. |
| search | `origins`, `destinations`, `dates` (comma lists, 1 to 6 legs), `adults`, `children`, `infants`, `cabin`, `currency`, `searchHash` (SHA-256 of the search without the threshold) |
| `threshold` | Whole number, 1 to 10,000,000, in `currency`. The visitor's own number. It is not a fare. |
| `channel` | `email` |
| consent | `consentVersion` (`TRAVEL-ALERT-EMAIL-v1`), `consentText` (exact text shown), `consentAt` (UTC). Taken from constants in the Lambda, never from the request body. `confirmedAt` is added on confirmation. |
| `confirmHash` | SHA-256 of the confirmation secret. Compared in constant time, removed once used. |
| `alertExpiresAt` | Logical expiry: 24 hours while `PENDING`; on confirmation the earlier of 30 days or the first departure date (00:00 UTC) |
| `expiresAt` | DynamoDB TTL: `alertExpiresAt` plus 7 days. Unsubscribe and expiry rewrite it (unsubscribe: 180 days, so the consent and withdrawal record outlives the personal data). |
| `notifyCount`, `lastNotifiedAt`, `nextNotifyAfter` | At most one mail per alert per 7 days and 3 mails in total, then the alert is retired. |
No attribute holds a fare, an IP address or a device identifier.
### Unsubscribe token
The brief asks for a hashed token. A stored hash cannot be turned back into a link, and the daily runner has to put a working unsubscribe link in every later mail. So the unsubscribe token is `emailKey.alertId.mac`, where `mac` is the first 32 hex of HMAC-SHA256(pepper, "unsub|emailKey|alertId"). The table holds no token at all, and a link cannot be forged without the pepper. The confirmation secret does follow the stored-hash design: random, single use, only its SHA-256 stored.
The pepper is the Secrets Manager secret `wecare/travel-alerts-pepper` (random, 48 bytes URL-safe). Rotating it invalidates every unsubscribe link already mailed, so do not rotate it casually. Reply to any alert mail (`one@wecare.digital`) is the manual fallback.
## Flow
1. **Subscribe.** The page (flag on) shows an "Alert me" block under results: email, amount, and one consent checkbox, unticked, with this exact text: "Email me when a fare for this search drops below the amount I entered. I can unsubscribe from any email. No prices are included in the email." The Lambda checks the Origin, requires `consent: true` and the exact `consentVersion`, validates every field against fixed lists (no free text is stored), applies the caps below, stores a `PENDING` row and sends the confirmation mail. The reply is always `202 {"status":"check_email"}`, also for a repeat search or a full address, so the form cannot be used to learn what an address has saved.
2. **Confirm (double opt-in).** The mail links to `GET /travel/alerts/confirm?t=...`. GET only shows a page with a Confirm button; the button POSTs. Mail scanners open links, and a scanner that confirmed would defeat the opt-in. Confirming sets `ACTIVE` and the expiry. An unconfirmed row is never scanned for fares and expires after 24 hours.
3. **Unsubscribe.** Every mail carries a link and `List-Unsubscribe` plus `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers. `GET` or `POST /travel/alerts/unsubscribe?t=...` turns the row into a tombstone: address, search and threshold are removed, the consent record stays until TTL. A second click answers the same success page.
4. **Limits per address.** At most 3 `PENDING` or `ACTIVE` alerts per address (the check is a consistent read before the write; two simultaneous requests could in theory exceed it by one, which is accepted). The same search twice is a no-op.
5. **Expiry.** 30 days after confirmation or the departure date, whichever is first. The runner retires expired rows (removing the address) and DynamoDB TTL deletes them 7 days later.
## Abuse caps (subscribe, all fail closed, counters in the shared RateLimit table)
Counter keys hold hashes only (`travel-alerts:ipmin|ipday:<sha256 of IP>`, `travel-alerts:mailday:<emailKey>`, `travel-alerts:subglobal`).
| Cap | Default |
| --- | --- |
| per IP per minute | 3 |
| per IP per day | 10 |
| per address per day (confirmation mails) | 3 |
| all subscriptions per day | 200 |
The client IP follows the `travel-flights` rule: only an exact trusted proxy peer (`TRAVEL_TRUSTED_PROXY_CIDRS`, same three Amplify peers) may speak for a client. A store error answers 503 and sends nothing. The API Gateway route throttle is 2 requests per second, burst 5, on the alert routes only. No honeypot field.
## Amadeus budget and schedule
- One EventBridge rule, `cron(30 3 * * ? *)` (09:00 IST), once a day. Created **DISABLED**; `--enable-schedule` turns it on.
- The runner groups alerts by `searchHash`, so ten alerts on one search cost one call. Each call is `number_of_results=1`, explicit currency (never `AUTO`), `disable_deep_links=TRUE`, sequential.
- Own counter `travel-alerts:run:<day>`: default 50 calls a day (`TRAVEL_ALERTS_DAILY_CAP`). Every try, including retries, spends one unit.
- Shared cap: before each call the runner reads `travel-flights:global:<day>` and stops when that count plus its own reaches 80% of `TRAVEL_DAILY_GLOBAL_CAP` (3000, so 2400). Visitors keep the last 20%. The runner does not add to the shared counter; its own counter is added to it when the line is checked. An unreadable counter stops the run.
- Backoff: HTTP 429 and error `126` (whole search) wait 2, 5, then 12 seconds (a `Retry-After` can lengthen a wait, capped at 30 seconds) and retry. Error `123` is per airline, so it is retried only when it left no offers. Three searches in one run that still end rate limited stop the run for the day.
- The run also stops when under 90 seconds of Lambda time remain (timeout 900 seconds).
- The fare is read into memory, compared with the threshold (strictly below), and dropped. The runner logs counts only.
## Mail
- From `one@wecare.digital` through SESv2 with configuration set `wecare-digital`, the same identity and set as the verification mail (DKIM already succeeds; DMARC is `p=reject`, so no other sender may be used).
- Confirmation: route, dates, the amount the visitor typed, confirm link, unsubscribe link.
- Alert: "A fare for DEL to BOM and back on <dates> is now below the amount you set." plus a link to `https://wecare.digital/elsewhere/flight/` and the unsubscribe link. **No price.** The page does not read URL parameters yet, so the link carries no search. Once the PR11 `s=` prefill exists, adding the token is a one-line change in the runner.
## Privacy and logs
Logs carry event names, outcomes, error types, counts and the first 8 characters of `emailKey`. Never an address, IP, threshold, fare or token. SES error messages are not logged, because SES can echo the destination. Policy text for this feature (what is stored, for how long, how to withdraw) must be added to `src/content/productDataPolicies.json` when the owner approves the wording; it is not added here because that file is guarded by `check_product_data_policies.mjs` and the text is an owner decision (D below).
## Deploy (nothing is run by this PR)
`scripts/deploy_travel_alerts.py` prints a plan and makes **no AWS call** unless `--apply` is given. Flags: `--create-table`, `--create-secret`, `--enable-flag`, `--enable-schedule`, `--rollback`.
Four Lambdas, each a single `handler.py` (stdlib and boto3) with its own scoped role:
| Lambda | Routes | Can do |
| --- | --- | --- |
| `wecare-travel-alerts-subscribe` | `GET /travel/alerts/status`, `POST /travel/alerts` | Put, Delete, Query on the alerts table; UpdateItem on RateLimit; read the pepper; send mail from `one@wecare.digital` |
| `wecare-travel-alerts-confirm` | `GET`, `POST /travel/alerts/confirm` | Get, Update on the alerts table |
| `wecare-travel-alerts-unsubscribe` | `GET`, `POST /travel/alerts/unsubscribe` | Update on the alerts table; read the pepper |
| `wecare-travel-alerts-run` | none (rule) | Scan, Update on the alerts table; Get, Update on RateLimit; read the pepper and the Amadeus secret; send mail |
Order for the owner: create the table and the pepper, deploy with the flag false, send a test through the status route, enable the flag for the Lambdas, enable the rule.
## Rollback
`python3 scripts/deploy_travel_alerts.py --rollback --apply` disables the rule, sets the flag false on all four Lambdas and removes the alert routes. The table, pepper, roles and Lambdas stay so consent records survive. Removing the routes also breaks unsubscribe links already mailed, so prefer only turning the flag off (the page hides, subscribe and confirm answer 404, unsubscribe keeps working): set `TRAVEL_ALERTS_ENABLED=false` on subscribe, confirm and run and leave the routes. Deleting the table and pepper is a manual step.
## Decisions needed from the owner
A. **Price in the alert email.** Default is no price. Showing it once in the outgoing mail only would be allowed by the storage rule but is a change to the template and the consent text.
B. **Consent text.** Approve the sentence above or edit it. Changing it needs a new `consentVersion`.
C. **Caps.** 3 alerts per address, 50 Amadeus calls a day for alerts, 80% shared line, 200 subscriptions a day. Confirm or change.
D. **Privacy row.** Wording and retention for `productDataPolicies.json` (this design stores the address until unsubscribe or expiry, and the consent record for 180 days after unsubscribe).
E. **SES.** Confirm `one@wecare.digital` may send this mail and check the account's bounce and complaint handling for the `wecare-digital` configuration set.
F. **Pepper.** Approve creating `wecare/travel-alerts-pepper` (a new secret).
G. **WhatsApp.** Not in v1. Depends on PR11 decisions A and B.
## Not done here
No AWS call, deploy, table, secret, role, route, rule or email. Checkout, payment, Razorpay and legal-acceptance code is untouched.
