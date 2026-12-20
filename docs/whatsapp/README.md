# WhatsApp Flow register

Start a new chat with this instruction.

> Read docs/whatsapp/README.md and docs/whatsapp/WDF-STANDARD.md in wecare-digital/wecare-digital on wecare.digital. Prepare WDF-2 from its register row. Audit the current product and existing WhatsApp routes. Show all five steps, copy, rules and example replies for approval. Do not create, publish or deploy anything yet.

Replace WDF-2 with any row. [Shared design and implementation prompt](WDF-STANDARD.md) applies to every product and service.

## Scope and status

This is a planning register. WDF-1 is the published reference. Later numbers are proposed in travel-first order. Each represents a separate future Flow. No proposed keyword is reserved or activated here. Check aliases and collisions across live triggers, legacy routes and natural-language intents before assigning keywords. An existing entry keyword can already open another journey.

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

## Maintain this register

Append new numbers after the last row. Never recycle a number or renumber existing products. For a new product add a row and rerun `python -m pytest tests/python/core/test_wdf_register.py`. Preserve retired entries with their history.

After design approval create a linked brief at `docs/whatsapp/WDF-N.md` with the owner, verified keyword, Meta ID and state, data contract, screen copy, validation, edit paths, response examples, test evidence, release PR, rollback and last verification date. Record design approval, draft, validation, publication and public access separately. Store no personal test numbers, message contents, tokens or private customer data. Runtime routing remains in the canonical maps and live registry.
