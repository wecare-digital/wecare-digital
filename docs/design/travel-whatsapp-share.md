# Design: "Send these results to WhatsApp" for /elsewhere/flight (PR11)

Status: research only. No runtime code, no AWS calls, no template invented. The owner decides the items under "Decisions needed" before any build.

## Why this is a design PR and not a feature PR

The brief said to stop at a design doc if no safe public path exists. Research found four gaps. Any one of them blocks a safe build today.

1. **No approved template fits.** `lambda_utils/whatsapp_templates.py` lists 15 approved WABA1 `en` templates (`PAY`, `INVOICE`, `ORDER_STATUS`, `OTP`, `LEAVE_REVIEW`, `REFERRAL`, `DOWNLOAD`, `LOCATION_PIN`, `PDF_DOWNLOAD`, `PROFILE_DETAILS` and five service-Flow templates). Each is tied to one business step (payment, invoice, OTP, Vault delivery, a Flow launch) and most need an IMAGE header and a FLOW button. None takes route, dates, travellers and cabin as body variables with a link-back button. Reusing one would send an unrelated message. Inventing a name is not allowed.
2. **No public outbound path.** `messaging/outbound-whatsapp` authenticates every call with `require_auth` (staff roles). The only public Lambda that sends WhatsApp is `auth/customer-whatsapp-auth`, which is OTP-only. It invokes the outbound Lambda internally for `/wa-business/messages/send/template` with the pinned `wecare_otp` template, behind `lambda_utils/otp_throttle.py`.
3. **No public CRM path.** `core/crm/handler.py` authenticates every route; `POST /crm/leads` needs `Operator` and forces `source=MANUAL`. `crm_service.capture_lead` accepts `phone`, `name`, `subject`, `detail` and `campaign`, but has no consent-text field and no public caller. `scripts/audit_route_auth.py` counts routes with no auth as OPEN, so a public CRM route would need a deliberate entry in `docs/continuity/API-AUTHORIZATION-REGISTER.json`.
4. **A typed number is not a verified number.** A public form that sends a WhatsApp message to whatever number a visitor types lets anyone message a third party from the business number. A checked consent box proves the visitor ticked it, not that the number owner agreed. The existing precedents handle this by sending only to a number the visitor has already verified: OTP sign-in, or an existing contact who messaged first.

## What exists and can be reused

| Need | Existing piece |
| --- | --- |
| Consent checkbox | `src/components/ui/ConsentField.tsx` (caller supplies the text; unticked by default) |
| Phone input | `type="tel"` input as used in `src/components/orders/WebsiteNonpaymentJourney.tsx`. There is no shared phone component under `src/components/ui/`. |
| Consent text and version recorded server side | Pattern in `ecommerce/website_nonpayment.py`: a fixed `consentVersion` string (`F008-website-sharing-consent-v2`) that the server compares with the body and stores in the form record, plus an env flag that holds the feature off until the owner approves the text |
| Origin check | `core/travel-flights/handler.py` `_origin_allowed` (allowlisted Origin, or `sec-fetch-site: same-origin`) |
| Daily caps and per-IP limits that fail closed | `travel-flights`: `TRAVEL_DAILY_IP_CAP`, `TRAVEL_DAILY_GLOBAL_CAP`, 503 `cap_unavailable`, trusted-proxy handling. For a send path use `lambda_utils/otp_throttle.py` (fixed windows per IP and per hashed key, `ThrottleStoreUnavailable` on any store error). Do not use `lambda_utils/rate_limit.py` alone: it fails open. |
| Idempotency | `lambda_utils/idempotency.py` and `webhook_dedup.claim_event` (conditional write on a derived key) |
| CRM write | `crm_service.capture_lead(...)`, replay-safe per `source_ref`, writing to the CrmLeads table through `crm/store.py` |
| Template registry | Add a `Template` entry in `whatsapp_templates.py` only after Meta approves one; `scripts/check_whatsapp_template_payloads_live.py` then audits it |

Per-IP limits are weak here: the Amplify `/api/*` rewrite delivers traffic from a few proxy IPs, so the per-IP bucket is shared unless `TRAVEL_TRUSTED_PROXY_CIDRS` is set. Per-phone limits matter more.

## Proposed design (if the owner approves)

### 1. Template (owner submits to Meta; name chosen by the owner)

Category UTILITY, language `en`, no header, one dynamic URL button. The visitor asks for the message, so it is a transactional follow-up to a request they made. The text stays free of fares and offers; adding either risks reclassification as MARKETING.

Body:

```
Hello. Here is the flight search you asked us to send from WECARE.DIGITAL.

Route: {{1}}
Dates: {{2}}
Travellers: {{3}}
Cabin: {{4}}

Open the search to see current fares. Fares change and are not included here.
```

Button: type URL, label `View search`, URL `https://wecare.digital/elsewhere/flight/?s={{1}}` (one dynamic suffix).

Sample values for the Meta form: `Delhi (DEL) to Mumbai (BOM)`, `28 Jan 2027, return 4 Feb 2027`, `2 adults, 1 child`, `Economy`.

Meta constraints to respect when sending: variables must not contain newlines, tabs or runs of four or more spaces, so multi-city routes are joined with ` then `. Keep each value short.

### 2. Link back

`FlightSearch.tsx` does not read URL parameters today, so the link needs a small prefill feature: a compact `s=` token holding IATA codes, dates, passenger counts and cabin, parsed and validated client side, then run through the normal `runSearch`. No prices or results travel in the link. This is a separate small PR on the page and has no backend dependency.

### 3. Backend (new Lambda; recommended over extending an existing one)

A new `wecare-travel-share` Lambda behind `POST /travel/share`, with its own scoped role, not the shared Lambda role. Keeping it separate means no change to the auth-only outbound and CRM handlers.

- Origin check as in `travel-flights`. Reject non-JSON and bodies over 2 KB.
- Strict validation: phone to E.164 (India `+91` default, 10 digits starting 6-9), IATA codes, ISO dates in the future, counts within the existing 9-seat rule, cabin from the fixed list. Reject free text. The server builds the summary itself from validated fields and never forwards client text.
- Consent: the body carries `consentVersion` for the WhatsApp box and, separately, for the CRM box. The server compares each with a constant and stores the exact consent string from its own constant, so the record cannot drift from what was shown. Both default to absent. CRM creation requires its own box ticked and never follows from the WhatsApp box.
- Abuse controls, all fail closed: `otp_throttle`-style windows per IP and per hashed phone; per-phone daily cap of 1-2; global daily cap; 503 `cap_unavailable` when the store errors.
- Idempotency: key = SHA-256 of (phone, normalised summary, UTC day), claimed with a conditional write before sending, so a double click or retry sends once.
- Send: invoke the outbound Lambda internally with the registered template, the way `customer-whatsapp-auth` does. Send only after phone ownership is verified (see decision A).
- CRM: call `crm_service.capture_lead` with a new public source value, `source_ref` = the idempotency key, `subject` = route, `detail` = summary plus consent version and timestamp. No fares.
- Logging: structured events with outcome and error type only. Never the phone number, never the summary text. Hash the phone for any dedup or throttle key.
- Flag: `TRAVEL_SHARE_ENABLED`, on by default (explicit false is the kill switch), read in the handler and mirrored in the page (the page shows nothing when off). A second flag per channel is cheap and lets the owner enable WhatsApp without CRM.
- Provisioning follows the existing `scripts/provision_*_api.py` pattern (route, per-route throttle, role, tables, authorization register entry). Not run in this PR.

### 4. Page

A collapsed block after results: "Send these results to WhatsApp". Phone input, an unticked `ConsentField` for the message, a second unticked `ConsentField` for "Also let WECARE.DIGITAL contact me about this trip", and one button. The CRM box is hidden until a phone is entered. Not shown while the flag is off. Both consent strings live in one constants file shared by the page and a contract check, and the form needs a `data-public-task-frame` section or a documented exemption (see the CI guard on unframed forms). Policy text for `/elsewhere/flight` in `src/content/productDataPolicies.json` needs one row stating what is sent, to whom, and how to withdraw consent; `scripts/check_product_data_policies.mjs` guards that file.

## Decisions needed from the owner

A. **Phone ownership.** Choose one:
   1. Verify the number with the existing OTP flow before the first send. Safest. Costs one extra authentication message and one extra step.
   2. Send only to numbers that already messaged the business (inside the 24 hour window, no template needed, but then a utility template is not required either).
   3. Send to the typed number after a checked box, relying on caps. Not recommended: it allows messaging third parties.
B. **Template.** Approve the text above (or edit it) and submit it to Meta under a name you choose. Give the approved name and language back so it can be added to `whatsapp_templates.py`.
C. **Consent wording.** Approve the exact text of both checkboxes and the privacy row. The proposed text is a starting point, not final:
   - WhatsApp: "Send this search summary to my WhatsApp number. I confirm this number is mine. No prices are sent."
   - CRM: "Let WECARE.DIGITAL keep this search summary with my number and contact me about this trip."
D. **Caps.** Proposed: 2 sends per phone per day, 3 per IP per day, 300 global per day. Confirm or change.
E. **CRM lead.** Confirm a lead should be created at all, which pipeline it belongs in, and the retention period for the stored consent text.
F. **Region of the template WABA.** The OTP route table shows templates are approved per WABA. Confirm WABA1 as the sender.

## Rollout and rollback (for the later build)

1. Deploy the Lambda with the flag off. 2. Provision the route. 3. Submit the template. 4. Enable the flag for one test number. 5. Enable for all.
Rollback: turn the flag off (page hides the block, Lambda answers 404 or `disabled`). The route and tables can stay.

## Not done here

No code, route, role, table, template or secret was created. No AWS call was made. Checkout, payment, Razorpay and legal-acceptance code is untouched.
