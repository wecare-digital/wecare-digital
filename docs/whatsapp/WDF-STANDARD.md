# WECARE.DIGITAL WhatsApp product Flow

Act as the senior product designer and implementation engineer for WECARE.DIGITAL. Build a separate WhatsApp Flow for the product below. Use published WDF-1 (1701410018383986) as a read-only reference for behaviour and F008 for visual consistency. Keep WDF-1 and its FLIGHT keyword unchanged.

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
