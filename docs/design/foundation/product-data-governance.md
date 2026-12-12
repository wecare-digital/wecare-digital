# Platform-wide product data governance — proposed release

Status: DRAFT, not a legal approval, deployment, or provider permission. Review the underlying data flows and provider agreements before release. Do not modify the owner-approved provider presentation settings, create infrastructure, or activate an integration as part of this change.

## Implemented in this change

The existing PolicyDetails component now resolves product-specific data disclosures for public routes (including embedded commerce and dynamic catalogue/editorial pages), retaining the transaction terms, footer, accessibility and design. Home, 404 and the legal-document pages keep their existing reviewed exceptions. Workspace and private apps require a separate processing-notice review. Each public route has an explicit entry; new public routes require a registry entry or a reviewed exception. Existing public source and topic notices remain in place. The correction link uses the published grievance email, not a new request API. The link is not evidence of automated ticket tracking or a completed resolution SLA.

## Internal source and rights register

Reuse existing registries, do not create duplicate credentials or publish private contract terms. Record **each dataset, asset set, integration or content licence**, not merely a provider name. Fields: product/routes, source owner and exact resource URL/ID, dataset version/reference period, last retrieval and verification dates, terms/rights evidence URL or restricted agreement reference, reviewer and review date, allowed retrieval/storage/cache TTL/transformation/display/export/redistribution scope, required attribution, personal-data lawful basis and purpose, processor role and retention, region, permission state, expiry/renewal, correction contact and publication owner. Mark unknown fields UNVERIFIED. A public URL, credential, successful API call or an owner design decision is not a licence. Never attach private agreement contents or credentials to a public disclosure.

The initial machine-readable evidence index is in `docs/execution/product-data-rights-review-20261212.json`. Its entries are review leads, not approval records. Keep source-level decisions in their owning registries and reference them here.

Initial evidence register (not publication authorization):

| Product/source | Evidence | Review required |
| --- | --- | --- |
| Bharat Search: 119 candidate publishers | docs/execution/bharat-search-publisher-review-20261212.json; docs/design/foundation/bharat-search.md | Candidate sources not approved for ingestion. Check specific dataset licence, including historical population records already published. Keep unpublished states. |
| Nano Climate and Contact maps | docs/public-provider-presentation.md; Google Maps Platform agreements | Owner-reported offline agreement; confirm actual written scope including caching, use, attribution, export and any regional restrictions. Do not silently change the existing attribution flag. |
| MatterCount factors, methodologies, OCR and workbooks | existing factor governance checks and source manifests | Verify individual factor licences, derived report rights, private document handling and local/account-backed storage. |
| Documentation scraper | amplify/functions/operations/docs-scraper/handler.py | Review source access, terms, purpose, caching/retention and downstream publication; existing private archive and host allowlist do not grant republication rights. |
| All external integrations | src/content/integration-registry.json and backend integration registry | Access verification is distinct from permission for public display. Verify contracts, actual processing and data flows. |
| Shop, editorial, course and event content; service and government reference materials; remaining products | catalogue, editorial and product records | Inventory item-level publisher, image/content ownership and permitted reuse; distinguish first-party, user-supplied, licensed, and planned information. |

Permission states: UNVERIFIED, LINK_ONLY, PRIVATE_USE_ONLY, APPROVED_FOR_SCOPED_PUBLICATION, RESTRICTED, REVOKED. Store evidence and enforce applicable scope in the ingestion/publishing code before enabling new data. A disclosure does not authorize ingestion. Do not infer that existing feeds are unlicensed solely from missing evidence in this review. Escalate unresolved existing feeds to the owner/legal team. This PR does not implement a runtime ingestion gate or certify historic feeds.

## Proposed Terms and Privacy amendments (legal review required)

Extend existing sections instead of renumbering the documents. The following is proposed copy, not operative terms. Counsel and the product owner must confirm factual accuracy and applicability. Keep the current document versions until the approved amendments are prepared for publication.

**Terms §25 — data, content and intellectual property.** Information, data, images, documents, source materials and derived outputs may include content owned by us, users or third parties. Rights remain with the applicable rights holders. Any licence to use, reproduce or redistribute content is limited to the rights actually granted by its source, the applicable service terms and law. Public accessibility does not itself grant redistribution rights. Nothing in these Terms restricts lawful use expressly permitted by an applicable licence or law.

**Terms §27 — external information and services.** Where applicable, product-level notices identify the relevant nature of external sources, limitations and additional terms. A reference to an external provider or public authority does not establish affiliation, endorsement, official status or approval. External service availability, access, and permitted use depend on the applicable source conditions.

**Terms §31 — accuracy and revisions.** Data may be historical, estimated, incomplete, derived, or subject to revision. Refer to the displayed reference date or period, units, methodology and source limitations where available. Verify information with the original publisher or competent professional before relying on it for consequential decisions. This does not exclude statutory rights or obligations concerning inaccurate or deficient services.

**Terms §37 — information corrections and rights complaints.** Anyone may report inaccurate, outdated, disputed, or allegedly unauthorised content to the published grievance contact. Identify the page or record, issue, and supporting evidence when available. Do not include unnecessary sensitive data. We will review the content within our control and respond under applicable law. A correction to an authoritative external register may require contacting its publisher. Rights holders may identify the protected work and alleged infringement; reports are assessed fairly under applicable law. Statutory remedies remain unaffected.

**Terms §46 — calculated and automated outputs.** Calculations, automated summaries and transformed information depend on inputs, source quality, assumptions and methodology. Verify results and any reported units or reference periods before use. These outputs are not independent certification or a guarantee of official acceptance.

**Privacy §4–5 — external data and purpose.** Where a product processes personal data from external sources, the applicable notice should describe the categories, purpose and sources. Public accessibility alone does not establish a lawful basis for processing personal data. We assess the applicable basis and limit processing to the disclosed purpose; materially different processing requires appropriate notice and any consent required by law.

**Privacy §10, 13 and 15 — external processing and retention.** Where a feature sends personal data to an external provider, disclose the categories, purpose, recipient role and relevant retention and transfer arrangements as applicable. Cache or store only what is permitted and necessary for the applicable purpose and retention obligations. Automated processing and user rights remain subject to the existing policy and applicable law.

**Privacy §18 and 23 — corrections and privacy complaints.** Individuals may use the existing Privacy and Grievance Desk to request correction, updating or erasure where applicable, including personal information displayed by a product. We may require proportionate verification, and explain lawful limitations. Where a third party controls an original record, distinguish our own copy from the publisher's record. Do not require purchase or an account solely to report a public data error or exercise applicable privacy rights.

## Release and operational gates

1. Product owners inventory the actual inputs, outputs, data/asset rights and providers for every route/topic, including user-supplied and AI data. Confirm page-specific notices and actual capabilities (including disabled services); add source-level references and dates to results where applicable and permitted.
2. Legal review the above clauses, provider agreements and product policies. Preserve source attribution duties and owner-approved presentation decisions only within verified agreement scope. Do not publish unverified licence or compliance assertions.
3. Apply approved clauses to src/content/legal/terms.ts and privacy.ts, preserve numbering and last contact sections. Set the actual publication/effective dates and, if fresh acceptance is needed, synchronize src/lib/legalDocuments.ts and amplify/functions/shared/lambda_utils/legal_acceptance.py. Do not conflate privacy acknowledgement with consent to optional processing. Coordinate Lambda and frontend deployment to avoid stale-version errors.
4. Evaluate existing Customer Grievance Desk and ServiceRequests/RequestStatusHistory workflows for no-purchase complaints; existing transactional request kinds are not assumed to support a public correction. Specify intake, identity verification only where needed, restricted evidence access, ticket and status, escalation, legal response deadlines, correction history, retention, and audit. Do not route public corrections through a paid checkout. Use the existing email until a reviewed workflow is implemented; do not claim automated tracking.
5. Run release contracts, typecheck, build and preview browser acceptance; validate all rendered public pages, dynamic routes and source-specific notices, including RTL and mobile. Confirm no duplicate disclosures, existing refund terms, accessibility and safe handling of unknown permission states. Verify approved ingestion gates for any new publication separately. No production merge or publication until these are reviewed and approved.
