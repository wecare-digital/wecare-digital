# WECARE.DIGITAL WhatsApp product Flow

Start with the [complete master prompt](WDF-MASTER.md) or paste the [short starter](WDF-STARTER.md). Check [current decisions](README.md#operational-status-and-evidence) before using historical examples.

Consult the [unified website and WhatsApp implementation guide](WDF-UNIFIED.md) and [current register](README.md). Use this document for WhatsApp integration details. WDF-2 stays paused pending Flight acceptance and explicit owner approval.

Act as the senior product designer and implementation engineer for WECARE.DIGITAL. Build a separate WhatsApp Flow for the product below. Use the WDF-1 product's published replacement 1-WA-WD-Flight (1829483885020943) as a read-only reference for behaviour and F008 for visual consistency. The previous ID 1701410018383986 is deprecated; never launch it. Verify live cutover acceptance before reuse. Keep WDF-1 and its FLIGHT keyword unchanged.

## Replace these inputs

- Product — [product name]
- Chat keyword — [unique keyword]
- New draft Flow ID — [ID or create a new draft after approval]
- Customer goal — [what the customer should receive]
- Example description — [plain-language request]
- Required details — [fields and validation rules]
- Optional preferences — [fields]
- Repeatable items — [item type and maximum, or none]
- Live data source — [approved API, catalogue or existing service]
- Ranking and tags — [meaningful sort order and verified labels]
- Test audience — [approved owner number only]

## Audit before implementation

Inspect the current published reference, repository, Flow registry, trigger table, endpoint, inbound WhatsApp handler, Workspace submission mapping and release lock. Identify existing components to reuse. Confirm the keyword is free. If a source or permission is missing, flag it. Never fabricate inventory, rates or availability.

First show the proposed customer copy for every screen, field requirements, buttons, transitions, edit behaviour, endpoint calls and sample chat results. Identify any cost and obtain approval before billable work. Wait for design approval before changing anything.

## Five customer steps

1. Start with the product name. Show one optional description field, a relevant example and one Continue button. Blank input opens manual entry. Use the existing rule-based approach to recognise common spelling variants, abbreviations, quantities and dates. Prefill confident matches only. Keep partial matches editable. No separate preview or manual-entry selector.
2. Collect product details. Show the relevant type selector here. Use approved live lookup for choices and display readable names. Keep internal IDs in the payload. Provide Add and Remove controls only for repeatable items. Preserve compatible values when switching type. Validate visible fields only and exclude inactive values from submission.
3. Collect quantities and preferences. Explain constraints next to the affected field. Preserve all values on errors. Use one clear correction message per issue. Avoid technical wording and redundant instructions.
4. Review the complete request. Show every active value in customer language. Provide Edit details and Edit preferences. Each edit returns to Review with all other values intact. Use Next for the final step.
5. Confirm with a short summary and one product-specific action such as Find stays or Request a quote. Avoid duplicate review screens. Show success only after the backend accepts the request. Keep internal references, diagnostic notices and irrelevant disclaimers out of customer copy. Preserve required disclosures.

Match reference styling, header artwork, spacing, footer placement, button language and mobile layout. Use the fewest screens needed to support the five steps.

## WhatsApp response

Return results in the existing WhatsApp chat. Use a bold heading, italic context, clear totals, verified tags and numbered options. Group identical options where terms match. Explain meaningful differences. Display price components only when supplied and reconciled with the total. Omit missing attributes and empty categories. Never display technical placeholders. Use More options and Search again with sender-bound pagination. Respect current Meta limits and messaging windows. No links, templates or unsolicited follow-ups. If a free-form reply is disallowed, stop and report the constraint.

## Engineering and release

Reuse existing endpoint encryption, session checks, deduplication, access controls, rate limits, privacy protections and logging rules. Save accepted submissions once in Workspace under the correct product. Keep secrets, personal data and message bodies out of logs. Leave checkout, payments and legal acceptance untouched.

Use a small draft PR with tests. Verify blank, typed, ambiguous and partial descriptions, edits, backwards navigation, validation, repeated items, duplicate submission, no results, upstream failure, pagination and expired sessions. Validate the draft in Meta and test only on the approved number. Separate simulated, backend and handset evidence.

Report verified results, failures, remaining gaps, PR status and actual live versions. Respect deployment locks. Show dry run, exact apply command, monthly incremental cost or unknown, and rollback before any AWS change. Wait for explicit apply approval. Keep the Flow draft and keyword restricted until I separately approve publication and public rollout.

## Adapt the pattern to the registered journey

Read the [product and service register](README.md) first. Use its permanent planning number. Resolve the source key against the current catalogue and confirm eligibility. Only create a separate draft after approval. Preserve active and historical IDs.

- For search and comparison, rank available matches and show the most useful differences.
- For requests and quotes, collect the minimum scope and reply with the accepted request and a verified next step. Never imply a confirmed booking or price without evidence.
- For tracking and retrieval, verify ownership before displaying any private detail. Keep verification and secure delivery controls intact.
- For feedback, referrals and preferences, respect consent and show only the accepted change. Never contact third parties automatically.

Apply the five steps as customer goals. Merge irrelevant fields or steps for simple services. Use pagination only for multiple results. Replace Search again with a relevant action for non-search journeys. Each brief must distinguish required inputs, optional inputs, conditional inputs and server-derived values.

## Integration and isolation

Own the complete approved journey from design to Meta, routing, persistence, Inbox and Workspace. Use the connected GitHub, WhatsApp Business, Meta Developer Tools and AWS tools within the approved scope. Read the [coverage and asset table](README.md#coverage-on-20-december-2026) and verify current state before each implementation. Combine unresolved decisions into one short request. Never treat this prompt as permission to send, publish, charge or deploy.

### Reference environment

Check repository wecare-digital/wecare-digital on wecare.digital, AWS us-east-1, business 382642103987922, WABA 2094615664435155 and application 2238810740192680. Confirm the approved sender, account, region, endpoint, permissions, retained Flow, template associations, release lock and live aliases. Audit one working journey end to end. WDF-1 uses flight_search, legacy number F009, code WD-F009-FLIGHT and reference prefix WD-FLT. Never copy its tokens, payload identifiers, customer fields or provider calls into another Flow.

| Shared component | Responsibility and boundary |
| --- | --- |
| src/lib/canonicalFlows.ts and amplify/functions/shared/lambda_utils/canonical_flows.py | Align capability, retained ID and lifecycle. Check registry and Meta before changes. |
| stack-wecare-digital-FlowRegistryTable | Look up the exact flowId. Check registry status, Meta state, approved launch policy and audience independently. |
| wecare-whatsapp-business-api | Handle approved launches and authenticated POST /wa-business/flow-data exchanges. Dispatch by verified session context to the correct screen handler. |
| wecare-inbound-whatsapp | Validate inbound origin, keyword, nfm_reply and completion identity. Route once to the authorised capability. |
| stack-wecare-digital-WhatsAppInboundTable | Preserve inbound event association and existing retry handling. |
| stack-wecare-digital-FlowSubmissionTable | Use the established submissionId and central writer. Persist each accepted response once under its verified identity. |
| stack-wecare-digital-MessagesTable | Associate the structured Inbox response with the correct sender, contact, message, conversation and submission. |
| wecare-travel-flights | Flight-only provider access. Other products must use their own approved service adapters. |

These are shared responsibilities. Verify the actual path for each capability. This inventory does not certify that all planned Flows use every component. Never create a table or Lambda per product by default.

### Contract required for each plan

Record the following in its linked brief before wiring any route. Use “unassigned” until verified. Never derive a real Meta ID from a planning number.

| Field group | Required evidence |
| --- | --- |
| Identity | Stable WDF number, source key, capability, canonical name, Meta ID, WABA, approved sender, historical IDs and explicit migration decision |
| Routing | Exact keyword and aliases, entry mode, audience, template status if applicable, token namespace, screen IDs, schema version and completion marker |
| Processing | Input allowlist, validation rules, handler module, authorised data source, output schema, idempotency key and failure behaviour |
| Storage | Registry row, flowCode, submission prefix, field mapping, retention, permitted viewer roles, Inbox and Workspace filters |
| Release | Draft validation, saved asset comparison, PR, deployed versions, test evidence, rollback and separate publication and public-launch decisions |

Check every proposed alias after the same normalisation used by inbound routing. Reject ambiguous matches. Bind every session, edit, cursor and action to the capability, approved sender, customer and expiry. Reject unknown, expired, mismatched or replayed identifiers before writes or provider calls. Never trust a client-supplied flowId, screen name or common field as sole proof. Keep drafts and production separate even when an older contract shares a code. Preserve historical references. Ensure only one path owns completion if both exchange and webhook events occur.

### Meta and launch

Prepare a supported Flow JSON version, routing model, screen data contracts, conditional visibility and required expressions, navigation, terminal complete action and unique submission payload. Use approved logos, artwork and native component styling. Configure encrypted exchange only when required. Validate in Meta, read back the saved asset and compare with the approved source. Use the supplied draft only after ownership and lifecycle checks. Do not clone a published asset without approval.

Default to customer-initiated keywords in the existing chat. Only if separately authorised for this product, audit a staff, event or template route. Verify template category, language, approval, parameters, button label, Flow ID, launch payload, correct sending number and retained context. Never add a template fallback to WDF-1.

### Submission and Workspace

Preserve the accepted field set, Flow identity, reference, sender and customer association, timestamp, status, channel, conversation, message and authorised attachment references. Minimise stored data and apply existing retention. Reconcile failed writes safely. Do not infer consent, staff access, contact creation, lead creation, referral outreach, payment, invoicing or service fulfilment.

Verify the structured Inbox card, WhatsApp Flow Responses, Requests → Responses, authorised customer history, main Workspace launch controls and applicable analytics and exports. Check actual field labels, search, filters, status transitions and access on mobile and desktop. Trace one submission through all applicable views without copying records into unrelated tables.

### Isolation tests and completion report

Run a positive test for A and a regression for B. Swap their tokens, cursors, sender identities, screen payloads and completion markers. Check cross-customer access within A, draft versus published IDs, duplicate callbacks, expired sessions, failed writes and unknown keywords. Expect no wrong-route dispatch, duplicate submission, unrelated notification or disclosure. Verify old records still resolve. Keep product-specific tests alongside the shared register checks.

Validate packages and imports. Record immutable Lambda versions, alias targets before and after, source comparison, release lock, CodeBuild, Amplify Build/Deploy/Verify and live UI checks as applicable. Report each component as prepared, merged, deployed, verified, blocked or untested with evidence. Include Meta asset and validation state, trigger, template or inapplicability, registry, endpoint, provider, actual submission, Inbox, Workspace, handset result, PR and rollback. Never mark an end-to-end test passed based on a simulated response.
