# Website and WhatsApp Flow register

**WDF-2 Activities is paused.** Keep it paused until [WDF-1 Flight](WDF-1.md) passes final acceptance and the owner explicitly resumes Activities. A proposed keyword or published asset does not authorise a launch.

## Current Meta asset inventory — 21 December 2026

The owner approved 57 retained numbered Meta assets: Flight remains PUBLISHED; numbers 2–57 are DRAFT and have no authorized launch or payment trigger. Contribute and Contact remain website-only, not WhatsApp Flow assets. Track Shipping, Leave Review, Subscribe and Referral are intended as free Flows; no payments or draft launch triggers are activated by this inventory. The [current asset manifest](../../src/content/whatsappFlowAssets.json) supersedes older asset counts and naming for operational inventory. It is separate from the dated planning register below and does not renumber its historical planning keys or change historical launch contracts. AWS retains ten legacy records as DEPRECATED to preserve submission and template mapping references. Never launch a deprecated asset or repurpose a draft as a template target. Only Flight has an enabled runtime trigger. All draft content is the uncustomized Flight clone and requires separate design, integration, testing and publication approval.

The old WDF planning and published-contract snapshots below are historical, not an assertion of present Meta status. Template associations are retained for history, not permission to send. A later per-product migration must reconcile launch contracts, completion routing and template eligibility before activation.

## Start a future chat

Use the [short starter prompt](WDF-STARTER.md) with the number and product name from [the register](#scope-and-status). The [complete 29-section master prompt](WDF-MASTER.md) covers website, WhatsApp, Workspace, AWS, release and acceptance.

> Read `docs/whatsapp/WDF-STARTER.md` from `wecare-digital/wecare-digital` on branch `wecare.digital`. Follow it for WDF-[NUMBER] — [PRODUCT NAME]. Start with read-only audit and design. Honour the current holds in `docs/whatsapp/README.md`.

- [Shared implementation guide and 52-journey audit](WDF-UNIFIED.md)
- [Invoice and common document layouts](WDF-UNIFIED.md#document-layouts)
- [WhatsApp integration standard](WDF-STANDARD.md)
- [Current product and service register](#scope-and-status)
- [21 December 2026 audit CSV](audit-2026-12-21/flows.csv) and [interactive register](audit-2026-12-21/register.html) (download and open locally)

The 21 December baseline includes one retained Flight journey, 39 proposed candidates, eight reviews for reuse and four protected reviews. The dated audit preserves the evidence available then. Maintain the current register below as products change. Check the canonical maps, live registry, Meta and launch controls before any implementation.

## Coverage on 20 December 2026

**52 customer journeys** in the target design. One WDF reference is published. The remaining 51 plans include 39 proposed journeys, four protected reviews and eight migrations. The migrations already have canonical Meta assets. That leaves 43 journeys without a published mapping in this snapshot. Reusing all eight would require up to 43 additional assets. Replacing all eight would require up to 51. Reconcile existing drafts, eligibility and owner decisions before creating anything.

### Shared infrastructure and existing assets

The 21 December live registry read returned ten rows. Nine had published Meta status. Since then Subscribe v2 (2413873616105042) was retired and Subscribe v3 (4476960405769910) is DRAFT (#3980), so the table below lists the eight Flows that are still PUBLISHED in the canonical mappings. The tenth is an older flight draft. Only WDF-1 has a published registry status. These fields describe different controls. A registry draft alone cannot establish whether a legacy route is reachable. This is a dated registry snapshot, not a fresh Meta read or a test of every launch path.

| Plan | Canonical capability | Meta Flow ID | Registry metaStatus | Registry status |
| --- | --- | --- | --- | --- |
| WDF-1 | flight_search | 1829483885020943 | PUBLISHED | PUBLISHED (routing paused) |
| WDF-30 | drop_docs | 39581903361452878 | PUBLISHED | DRAFT |
| WDF-37 | leave_review | 993862443003108 | PUBLISHED | DRAFT |
| WDF-44 | referral | 1933489271340286 | PUBLISHED | DRAFT |
| WDF-45 | amend_request | 2408621596338289 | PUBLISHED | DRAFT |
| WDF-46 | request_pickup | 2988393421499259 | PUBLISHED | DRAFT |
| WDF-47 | shipments | 1804165164183485 | PUBLISHED | DRAFT |
| WDF-48 | submit_request | 993516553092471 | PUBLISHED | DRAFT |
| Historical draft | no new plan | 2684704509047883 | DRAFT | DRAFT |

The replacement 1-WA-WD-Flight (1829483885020943) is published in Meta. The prior WDF-1 (1701410018383986) is deprecated in Meta; retain historic records only. AWS registry staging was verified on 21 December: replacement published, old row deprecated, Flight trigger disabled while Lambda deployment/acceptance remains pending. See [the guarded migration](FLIGHT-CUTOVER-2026-12-21.md). All Flight rows use WD-F009-FLIGHT. Keep the historical draft separate. Never route by code alone. The [master prompt](WDF-STANDARD.md#integration-and-isolation) defines the shared Lambda and table responsibilities, per-Flow contract and isolation tests. No additional Lambda or table is allocated by this plan.

[WDF-1 Flight release and acceptance evidence](WDF-1.md)

## Scope and status

This is a planning register. WDF-1 is the published reference. Later numbers are proposed in travel-first order. Each identifies a customer journey. Assess reuse and protected routes before proposing a new asset. No proposed keyword is reserved or activated here. Check aliases and collisions across live triggers, legacy routes and natural-language intents before assigning keywords. An existing entry keyword can already open another journey.

Sources include the [shop catalogue](../../src/content/shopCatalogueDisplay.json), [shop listings](../../src/content/shopProducts.ts), [service entries](../../src/config/whatsappServiceEntries.ts), [public pages](../continuity/PRODUCT-STATUS.json) and [canonical capabilities](../../amplify/functions/shared/lambda_utils/canonical_flows.py). These cover catalogue and customer-service journeys, including entries outside the public shelf. Availability requires separate verification. Countries, variants and individual inventory items stay within their parent Flow. Home, editorial pages, navigation, authentication, policies and transaction screens are outside this register.

For a migration, inspect the named existing capability and retain its current routing until a separately approved cutover. For a protected service, verify identity, authorisation and any existing gates before returning data. Preserve existing website-only and payment restrictions. Never assume a published asset is safe to activate.

| Plan | Product or service | Source key | Keyword to check | Stage | Existing capability |
| --- | --- | --- | --- | --- | --- |
| WDF-1 | Elsewhere · Flight | elsewhere-flight | FLIGHT | Published | flight_search |
| WDF-2 | Activities | elsewhere-activities | ACTIVITIES | Proposed | — |
| WDF-3 | Elsewhere · Trip | elsewhere-trip | TRIP | Proposed | — |
| WDF-4 | Elsewhere · Visa | elsewhere-visa | VISA | Proposed | — |
| WDF-5 | Elsewhere · Rail | elsewhere-rail | RAIL | Proposed | — |
| WDF-6 | Elsewhere · Cruise | elsewhere-cruise | CRUISE | Proposed | — |
| WDF-7 | Arogya Yatra | elsewhere-arogya-yatra | AROGYA YATRA | Proposed | — |
| WDF-8 | Expo Week | expo-week | EXPO WEEK | Proposed | — |
| WDF-9 | Panchang | aastha-panchang | AASTHA PANCHANG | Proposed | — |
| WDF-10 | Aastha · Samagri | aastha-samagri | AASTHA SAMAGRI | Proposed | — |
| WDF-11 | Aastha · Vidhi | aastha-vidhi | AASTHA VIDHI | Proposed | — |
| WDF-12 | Anew | anew | START A CONVERSATION | Proposed | — |
| WDF-13 | MatterCount | atmos-mattercount | ATMOS MATTERCOUNT | Proposed | — |
| WDF-14 | Nano Climate | atmos-nano-climate | ATMOS NANO CLIMATE | Proposed | — |
| WDF-15 | Bharat Search · Economy | bharat-search-economy | BHARAT SEARCH ECONOMY | Proposed | — |
| WDF-16 | Bharat Search · Geography | bharat-search-geography | BHARAT SEARCH GEOGRAPHY | Proposed | — |
| WDF-17 | Bharat Search · Indices | bharat-search-indices | BHARAT SEARCH INDICES | Proposed | — |
| WDF-18 | Bharat Search · IP | bharat-search-ip | BHARAT SEARCH IP | Proposed | — |
| WDF-19 | Bharat Search · Jan Suvidha | bharat-search-jan-suvidha | BHARAT SEARCH JAN SUVIDHA | Proposed | — |
| WDF-20 | Bharat Search · Registry | bharat-search-registry | BHARAT SEARCH REGISTRY | Proposed | — |
| WDF-21 | Bharat Search · Statistics | bharat-search-statistics | BHARAT SEARCH STATISTICS | Proposed | — |
| WDF-22 | Bharat Search · Yojana | bharat-search-yojana | BHARAT SEARCH YOJANA | Proposed | — |
| WDF-23 | Clear Closure · Case Submission | case-submission | CASE SUBMISSION | Proposed | — |
| WDF-24 | Contact support | contact | CONTACT | Proposed | — |
| WDF-25 | Contribute | contribute | CONTRIBUTE | Proposed | — |
| WDF-26 | Customer ID | customer-id | CUSTOMER ID | Protected review | — |
| WDF-27 | Dastavez · Drafting | dastavez-drafting | DASTAVEZ DRAFTING | Proposed | — |
| WDF-28 | Dastavez · Legal Reference | dastavez-legal-reference | DASTAVEZ LEGAL REFERENCE | Proposed | — |
| WDF-29 | Dastavez · Registration | dastavez-registration | DASTAVEZ REGISTRATION | Proposed | — |
| WDF-30 | Drop Docs | drop-docs | DROP DOCS | Migration review | drop_docs |
| WDF-31 | GetKosh | get-kosh | GET KOSH | Proposed | — |
| WDF-32 | Clear Closure · Guided Resolution | guided-resolution | GUIDED RESOLUTION | Proposed | — |
| WDF-33 | Hilos | hilos | HILOS | Proposed | — |
| WDF-34 | Hunar · Kaushal | hunar-kaushal | HUNAR KAUSHAL | Proposed | — |
| WDF-35 | Hunar · Prastuti | hunar-prastuti | HUNAR PRASTUTI | Proposed | — |
| WDF-36 | Partner · Kiosk | kiosk | KIOSK | Proposed | — |
| WDF-37 | Leave Review | leave-review | LEAVE REVIEW | Migration review | leave_review |
| WDF-38 | Partner · Merchandise | merchandise | MERCHANDISE | Proposed | — |
| WDF-39 | Niji Setu · Masked calls | niji-setu | NIJI SETU | Proposed | — |
| WDF-40 | Niji Setu · Khata | niji-setu-khata | NIJI SETU KHATA | Proposed | — |
| WDF-41 | Niji Setu · Parichay | niji-setu-parichay | NIJI SETU PARICHAY | Proposed | — |
| WDF-42 | Orders | orders | ORDERS | Protected review | orders |
| WDF-43 | Clear Closure · Paperwork | paperwork | PAPERWORK | Proposed | — |
| WDF-44 | Referral | referral | REFERRAL | Migration review | referral |
| WDF-45 | Request amendment | request-amendment | REQUEST AMENDMENT | Migration review | amend_request |
| WDF-46 | Request Pickup | request-pickup | REQUEST PICKUP | Migration review | request_pickup |
| WDF-47 | Track shipment | shipments-track | SHIPMENT TRACK | Migration review | shipments |
| WDF-48 | Submit Request | submit-request | SUBMIT REQUEST | Migration review | submit_request |
| WDF-49 | Subscribe | subscribe | SUBSCRIBE | Migration review | subscribe |
| WDF-50 | Track Request | track-request | TRACK REQUEST | Protected review | track_request |
| WDF-51 | UdyamBids | udyam-bids | UDYAM BIDS | Proposed | — |
| WDF-52 | Vault | vault | VAULT | Protected review | vault |

## Operational status and evidence

The table above owns planning identities. Read its Stage column alongside these operational decisions. A proposed row does not prove a deployed website, reserved keyword or new Meta asset.

| Plans | Operational decision | Evidence or next step |
|---|---|---|
| Flight (WDF-1) | Published, acceptance pending | [Flight evidence](WDF-1.md). Verify post-cache handset submission, distinct More options results, Meta latency recovery and owner acceptance. |
| Activities (WDF-2) | **Paused** | No draft, trigger, implementation or launch work until Flight closes and the owner resumes Activities. |
| Plans WDF-3 through WDF-52 | Planning or review only under this register | Consult the [per-product scope](WDF-UNIFIED.md#product-register) and [source and route evidence](audit-2026-12-21/flows.csv). Preserve existing capabilities. Verify live state before proposing changes. |

For each plan use the [operational fields](WDF-MASTER.md#24-master-product-and-flow-register) and [acceptance checklist](WDF-MASTER.md#26-acceptance-and-closure) in its linked brief. Treat missing deployment or ownership evidence as unknown. Keep IDs as text. Preserve the dated baseline when a current status changes.

## Maintain this register

Append new numbers after the last row. Never recycle a number or renumber existing products. For a new product add a row and rerun `python -m pytest tests/python/core/test_wdf_register.py`. Preserve retired entries with their history.

After design approval create a linked brief at `docs/whatsapp/WDF-N.md` with the owner, verified keyword, Meta ID and state, data contract, screen copy, validation, edit paths, response examples, test evidence, release PR, rollback and last verification date. Record design approval, draft, validation, publication and public access separately. Store no personal test numbers, message contents, tokens or private customer data. Runtime routing remains in the canonical maps and live registry.
