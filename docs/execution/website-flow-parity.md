# Website Flow parity — single-screen source inventory

Source revision: `277a2df2de3090fb4ae18839b97fd450d2048878` (unified checkout PR #2637). This inventory extracts all seven checked-in published-design JSON assets without images; it does not modify or publish a Meta asset. The generated `src/lib/websiteFlowForms.json` preserves input field names, exact labels, required flags, length limits, options (including option IDs), text copy, footer actions and terminal payload references. Dynamic Meta expressions are retained as inert source references and never executed by the website. Run `python scripts/check_website_flow_forms.py` to check parity, or `--write` after reviewing a source change.

## Design and routing

Every service uses the existing website session, owner-checked selected order/request where required, all inputs on one screen, inline review/price summary, one explicit action, and inline success only after durable persistence. Do not insert Meta navigation, customer-message invitations, WhatsApp payment initiation or a second WhatsApp verification step. Existing authentication, provider payment verification and historical/staff Meta services remain independent.

| Website action | Source | Payment rule |
| --- | --- | --- |
| Submit Request | F004 993516553092471 | Existing server-priced website checkout; one captured payment and one durable request; same order number |
| Request Amendment | 2408621596338289 | Paid; bind original eligible request and original order; no new gateway path |
| Drop Docs | F003 39581903361452878 | Paid; validate and securely stage documents and promote only after verified payment |
| Track | F006 1804165164183485 | Existing tracking is not a paid catalogue request contract; native form submission not yet wired |
| Pickup Request | 2988393421499259 | Paid; server validates fields and owns fulfillment |
| Leave Review | F002 993862443003108 | No payment; native submission required |
| Subscribe | F001 2413873616105042 | No payment; reuse authenticated profile API and existing address validation |
| Referral | F008 1933489271340286 | No payment; missing full source asset; use validated backend contract only until exact questions and consent text retrieved |
| Vault | No Meta Flow | Existing secure file entitlement; only authorized files, existing checkout with server-owned price |
| View Response | No Meta Flow | Owner-verified shared responses |
| Review & Pay | No Meta Flow | Owner-verified outstanding invoice; pay against that existing invoice, not a cart |
| Contribute | No Meta Flow | Existing common website checkout |

## Source questions and completion contracts

### submit-request (993516553092471)

**Submit Request / SELECT_TARGET**
- TextHeading: Choose an order
- TextBody: Select the order or request you need help with.
- Order or request (`selected_target`, required); owner-authorized dynamic options: ${data.targets}
- Source button: Continue (navigate).

**Submit Request / NOTE**
- TextHeading: Add a note
- TextBody: Tell our team what you need help with.
- Note (`note`, required, max 300 characters)
- Source button: Continue (navigate).

**Submit Request / CONFIRMATION**
- TextHeading: Request received
- TextBody: ${data.message}
- TextCaption: Linked to
- TextSubheading: ${data.reference_number}

- Source button: Done (complete).

### request-amendment (2408621596338289)

**Request Amendment / SELECT_TARGET**
- TextHeading: Choose an order
- TextBody: Select the order or request you want to amend.
- Order or request (`selected_target`, required); owner-authorized dynamic options: ${data.targets}
- Source button: Continue (navigate).

**Request Amendment / NOTE**
- TextHeading: Request Amendment
- TextBody: Enter the existing request and the change you want to request.
- Existing Request (`request_number`, required, max 100 characters)
- Change Requested (`change_requested`, required, max 300 characters)
- Source button: Continue (navigate).

**Request Amendment / CONFIRMATION**
- TextHeading: Amendment received
- TextBody: ${data.message}
- TextCaption: Linked to
- TextSubheading: ${data.reference_number}

- Source button: Done (complete).

### drop-docs (39581903361452878)

**Drop Docs / SELECT_TARGET**
- TextHeading: Choose an order
- TextBody: Select the order or request these documents belong to.
- Order or request (`selected_target`, required); owner-authorized dynamic options: ${data.targets}
- Source button: Continue (navigate).

**Drop Docs / NOTE**
- TextHeading: Add a note
- TextBody: Tell our team what these documents are for.
- Note (`note`, required, max 300 characters)
- Source button: Continue (navigate).

**Drop Docs / UPLOAD**
- TextHeading: Upload documents
- TextBody: Choose the files to send.
- Documents (`documents`, required, 1–10 files, max 10240 KB each, application/pdf, image/jpeg, image/png): PDF, JPG or PNG
- Source button: Send documents (data_exchange).

**Drop Docs / CONFIRMATION**
- TextHeading: Documents received
- TextBody: ${data.message}
- TextCaption: Linked to
- TextSubheading: ${data.reference_number}
- TextBody: Files received: ${data.file_count}

- Source button: Done (complete).

### shipments-track (1804165164183485)

**Track Shipping / SELECT_TARGET**
- TextHeading: Choose an order
- TextBody: Select the order or request you want to track.
- Order or request (`selected_target`, required); owner-authorized dynamic options: ${data.targets}
- Source button: Continue (navigate).

**Track Shipping / NOTE**
- TextHeading: Tracking details
- TextBody: Add any tracking reference or delivery details you have.
- Note (`note`, required, max 300 characters)
- Source button: Continue (navigate).

**Track Shipping / CONFIRMATION**
- TextHeading: Tracking request received
- TextBody: ${data.message}
- TextCaption: Linked to
- TextSubheading: ${data.reference_number}

- Source button: Done (complete).

### request-pickup (2988393421499259)

**Pickup Request / SELECT_TARGET**
- TextHeading: Choose an order
- TextBody: Select the order or request you need help with.
- Order or request (`selected_target`, required); owner-authorized dynamic options: ${data.targets}
- Source button: Continue (navigate).

**Pickup Request / NOTE**
- TextHeading: Pickup details
- TextBody: Tell us where and when you would like us to arrange the pickup.
- Pickup address (`pickup_address`, required, max 500 characters)
- Preferred pickup date (`preferred_date`, required)
- Preferred time (`pickup_window`, required); Morning · 9 AM–12 PM [morning]; Afternoon · 12–4 PM [afternoon]; Evening · 4–7 PM [evening]; Flexible [flexible]
- Items to collect (`package_description`, required, max 120 characters)
- Source button: Continue (navigate).

**Pickup Request / CONFIRMATION**
- TextHeading: Request received
- TextBody: ${data.message}
- TextCaption: Linked to
- TextSubheading: ${data.reference_number}

- Source button: Done (complete).

### leave-review (993862443003108)

**Shape what's next / FEEDBACK**
- TextHeading: What would you love us to make possible?
- TextBody: Share a feature you wish existed, a simpler way to do something, or an experience worth building on.
- TextCaption: Your ideas can help shape what comes next. Shared with our team.
- What's on your mind? (`topic`, optional); A feature I'd love [feature_request]; Something to improve [improvement]; Something I liked [worked_well]; Another thought [other]
- Your thought (`idea`, required): Imagine what could be better, simpler, or possible. Tell us in your own words.
- Source button: Next (navigate).

**Ready to share? / REVIEW**
- TextHeading: Let's shape what's next
- TextBody: Your idea is ready to share. Thank you for helping us make WECARE.DIGITAL more useful.
- TextCaption: Your idea
- TextBody: ${data.idea}
- TextCaption: Tap Submit idea to send it to our team.

- Source button: Submit idea (complete).

### subscribe (2413873616105042)

**Subscribe / PROFILE**
- TextHeading: Subscribe
- TextBody: Save your details once for faster service on WECARE.DIGITAL.
- TextCaption: Linked WhatsApp number
- TextSubheading: ${data.phone_number}
- Full name (`full_name`, required, max 200 characters)
- WhatsApp username (`username`, optional, max 50 characters): Optional — for your WECARE.DIGITAL profile
- Organization (`company_name`, optional, max 200 characters): Optional
- Job title (`designation`, optional, max 200 characters): Optional
- Source button: Continue (navigate).

**Address / ADDRESS**
- TextHeading: Your address
- TextBody: Used for service, delivery, and account details.
- Street address (`address_line1`, required, max 200 characters)
- Apartment / suite / unit (`address_line2`, optional, max 200 characters): Optional
- Landmark / neighborhood (`locality`, optional, max 100 characters): Optional
- City (`city`, required, max 100 characters)
- State / region (`state`, required, max 100 characters)
- Postal code (`postal_code`, required, max 100 characters)
- Country (`country`, required); 195 exact country choices retained in inventory
- Source button: Review (navigate).

**Review / REVIEW**
- TextHeading: Review your details
- TextBody: Check everything before saving.
- TextBody: ${data.error_message}
- TextSubheading: PROFILE
- TextCaption: Full name
- TextSubheading: ${data.full_name}
- TextCaption: WhatsApp number
- TextBody: ${data.phone_number}
- TextCaption: WhatsApp username
- TextBody: ${data.username}
- TextCaption: Organization
- TextBody: ${data.company_name}
- TextCaption: Job title
- TextBody: ${data.designation}
- TextSubheading: ADDRESS
- TextCaption: Street address
- TextBody: ${data.address_line1}
- TextBody: ${data.address_line2}
- TextBody: ${data.locality}
- TextCaption: City
- TextBody: ${data.city}
- TextCaption: State / region
- TextBody: ${data.state}
- TextCaption: Postal code
- TextBody: ${data.postal_code}
- TextCaption: Country
- TextBody: ${data.country}

- Source button: Save details (data_exchange).

**Subscribe / COMPLETE**
- TextHeading: Subscribed
- TextBody: ${data.message}
- TextBody: You can now use your saved details across WECARE.DIGITAL services.
- TextCaption: Customer ID
- TextSubheading: ${data.customer_id}

- Source button: Done (complete).

### Referral (F008)

Backend `lambda_utils/referral_response.py` verifies required fields: Their name (120 chars), Their WhatsApp number (30 chars before international number validation), Anything we should know? (300 chars), Permission to share their number (explicit sharing attestation). These are backend response labels, not a verified full Meta design or exact consent copy. No third-party contact creation, marketing opt-in, messaging or payment. Keep submission disabled until the exact approved consent text and native authenticated receiver are available.

## Gaps and release gates

- Direct Meta Flow asset retrieval is not exposed by the connected WhatsApp/Meta tools. A read of the configured active AWS FlowRegistryTable returned no rows (DescribeTable ItemCount 0, consistent Scan Count 0); do not treat the canonical GitHub publication statuses as verified live Meta status. Investigate registry discrepancy independently without auto-seeding or publishing.
- Track Shipping's source terminal marker is `wd_f004_submit_request`, also used by F004. Website must choose an explicit server-owned service identity; never route based only on copied marker.
- The new website preview is intentionally disabled until the respective native submit/checkout adapter is verified. Never collect documents, third-party data, or payments via disabled previews. Keep new payments on the common checkout rather than using a WhatsApp fallback.
- The unified checkout PR #2637 has its own unresolved customer-wide payment exclusion, receipt, deployment and browser acceptance gates. This stacked change does not bypass them.
- No Meta edits, customer sends, real charges, live AWS changes or production deployment.

## Website changes in this branch

- OrderServiceForm renders the exact source-driven fields, including F002 radio choices and F003 document file constraints. F008 preview uses backend labels only and is disabled; exact consent remains unverified.
- Header and Orders now select a native service form instead of calling the customer WhatsApp invitation API. Stale sessionStorage intents become form selections only. Native OTP/session and staff flows are unchanged. Contribute opens the existing common checkout directly.
- Subscribe reuses the existing authenticated profile form with the F001 copy and save label. Address validation is unchanged. Paid previews are disabled until the service-specific native adapters use the one common checkout; this branch is not production-complete.

## F005 native website checkout (draft)

The original published asset `request-amendment.json` (Flow ID 2408621596338289, version 7.3, canonical Meta name WD-F004-Request-Amendment) asks **Existing Request** (100 characters) and **Change Requested** (300 characters). The selected existing order replaces the first screen's order selection. Both inputs, the server-authorized SKU RAM5Q8K4 quote, summary, and one Pay action use the exact shared F004 Home/Auth container, typography, lime tint and checkout controller. No additional WhatsApp Flow or payment-status button. The approved source copy remains. Live catalogue read: INR 199 base, INR 45 Express; final quote is server-computed, never hardcoded. Product row not edited in this draft.

The new owner-authorized amendment status/quote/prepare actions share the existing payment reservation/reconciliation engine with immutable F005 form spec and separate per-service/order pointer. The old F004 key space and actions remain unchanged. F005 cannot accept an F004 receipt or gateway binding. Payment amount, ownership, one-use key and both fields are checked server-side. The post-invoice receiver must explicitly attest F005 readiness before a new payment; the native completion claims a WD-AMD child once and links the typed reference only when the existing request belongs to the same verified customer and order. Otherwise the paid amendment is saved for staff verification without attaching to a foreign record. It never overwrites the original request or launches a WhatsApp form. History and invoice selection distinguish both service SKUs and preserve original order number. The existing normal invoice notification pathway is not changed.

Deployment order: after exact merged CI and synthetic browser acceptance, release matching customer-invoice and post-invoice receiver first, then commerce/checkout, verify readiness, and perform approved provider sandbox capture and invoice/ownership acceptance. No real charge in QA. No provider cancellation contract is added: definitive unpaid refusals expire; an already-opened potentially payable gateway order remains locked until reconciled. Cross-service customer-wide exclusion and real provider capture remain unverified, and the PR is not a production release. Existing service pricing and catalogue visibility remain unchanged.
