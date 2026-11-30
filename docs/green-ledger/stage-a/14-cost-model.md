# 14 Cost model (deliverable T)

Retrieval date 2026-11-30. Method: `web_fetch` of AWS pricing pages. The AWS pricing pages render their price tables dynamically, so most unit prices could not be extracted. Only the values below were readable. Everything else is UNVERIFIED and the model keeps it as a named parameter. No dollar total is asserted for an UNVERIFIED line. Region for the repo is us-east-1 (`nano-climate-free-backend.md`, `amplify/backend.ts` comment); regional prices differ.

## Verified inputs

| Item | Price | Source (retrieved 2026-11-30) |
|---|---|---|
| API Gateway HTTP API, first 300 million calls per month | USD 1.00 per million | [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/), worked example 1 on the page (beyond 300M: 0.90 per million) |
| API Gateway REST API, first 333 million calls | USD 3.50 per million | same page, REST example (us-east-1 and others listed) |
| API Gateway free tier | 1M calls per month for 12 months, new customers only. This account is past it (`docs/nano-climate-free-backend.md:12`) | same page |
| Lambda Web Functions request price | USD 0.30 per million (a different Lambda product, not the standard function) | [Lambda pricing](https://aws.amazon.com/lambda/pricing/) |
| S3 Transfer Acceleration to Internet | USD 0.04 per GB (not relevant, listed only because it was the only transfer figure read) | [S3 pricing](https://aws.amazon.com/s3/pricing/) |

UNVERIFIED (not readable from the fetched pages): standard Lambda request and GB-second price, DynamoDB on-demand read and write unit prices and storage, S3 standard storage and request prices, standard data transfer out, CloudWatch Logs ingestion and storage, Bedrock per-token prices for any model, malware scanning service price, AWS Budgets, INR/USD exchange rate. Owner must fill from the AWS Pricing Calculator for the target region before Gate 7.

## Operating targets under evaluation (steering addendum section 7)

These are proposed targets, not measured results.

| Target | Status | How to validate |
|---|---|---|
| Zero incremental backend cost for purely local calculators | Plausible by design (browser-first, 10 section 1); static bundle delivery still has CDN or S3 cost, price UNVERIFIED | Count backend requests in the journey test; measure bundle size per load; compute transfer cost with verified prices |
| Marginal cloud cost below INR 0.50 per standard structured assessment | UNVALIDATED. Needs the exchange rate (not fetched) and the UNVERIFIED unit prices | Cost test (category 14): run the standard assessment, count each billable operation, price with Calculator values |
| Incremental infrastructure budget INR 5,000 per month, subject to review | UNVALIDATED | Compare modelled monthly cost at expected volume with the budget; alarms |
| No new fixed-cost infrastructure without approval | Design rule: no always-on resources (no NAT, no provisioned capacity, no reserved concurrency fees); API Gateway portals and caches excluded | Review infra plan at Gate 7 |
| Zero compulsory AI calls | Design rule in 11 section P | Test: all journeys complete with AI disabled |
| 100 percent of material results show source and method | Design rule, enforced by schema (result rejects without source and method ids) | Schema test and review |
| Zero cross-customer data access | Design requirement, tested (13 category 9) | Isolation tests |
| Zero silent conversion of unknown to zero | Design requirement, property test | 13 category 5 |

## Operation counts per standard assessment (assumptions, not measurements)

Assumed workload for the cost test: one assessment = one session with about 6 API calls in optional server mode (create session, profile, activities, calculate, report, delete), about 20 DynamoDB item writes and 20 reads, one report object of a few tens of KB. In browser mode the count is 0 API calls and 0 writes. These counts are assumptions to be replaced by measured counts.

## Variable cost by volume, optional server mode

API Gateway only is computable from verified prices. Assessments per month: 1, 1,000, 10,000, 100,000, 1,000,000. API calls = 6 times assessments.

| Assessments | API calls | HTTP API cost (USD 1.00 per M) | REST API cost (USD 3.50 per M) | Lambda | DynamoDB | S3 | Bedrock | Transfer | Logs | Scanning |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 6 | 0.000006 | 0.000021 | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| 1,000 | 6,000 | 0.006 | 0.021 | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| 10,000 | 60,000 | 0.06 | 0.21 | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| 100,000 | 600,000 | 0.60 | 2.10 | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| 1,000,000 | 6,000,000 | 6.00 | 21.00 | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |

All API Gateway figures in USD, arithmetic only (calls divided by one million times the price), excluding free tier, and excluding data transfer out of API Gateway. Browser mode adds none of these.

Formula for the owner to complete: variable cost per assessment = sum over services of (units consumed per assessment times unit price). Optional AI adds (input tokens times input price) plus (output tokens times output price) per explanation, bounded by the token budget; because AI is optional and quota-bound, it is reported separately and capped, not included in the standard assessment.

INR conversion: INR 0.50 equals 0.50 divided by r USD where r is INR per USD. r was not fetched. Using an illustrative r only to show scale (not a rate claim) is avoided here; the owner supplies r at Gate 7.

## Fixed and other cost categories (kept separate)

| Category | Status |
|---|---|
| Fixed AWS | Target zero new. Existing shared items (API Gateway, Lambda, DynamoDB tables, S3 bucket) are already paid for; any new always-on resource needs approval |
| Data licence | UNKNOWN. Any factor set with licence cost is not in the model; BLOCKED_LICENSE entries are not used |
| Staff | UNKNOWN. Registry review, expert review, content maintenance are recurring work, not estimated |
| Partner (verifier, legal, domain expert review) | UNKNOWN |
| Statutory fees | NOT ESTABLISHED (no fee schedule fetched) |
| Tax | UNKNOWN |
| Contingency | Owner to set. Proposed: do not launch a variable-cost feature without a circuit breaker whose monthly cap is at or under the approved INR 5,000 budget |

## Per-assessment cost targets by mode (proposed)

| Mode | Target |
|---|---|
| Local calculator (browser) | zero backend |
| Structured assessment with optional server save | below INR 0.50 (unvalidated) |
| Optional AI explanation | separately capped per request and per day; value set at Gate 7 |

## Cost controls

Atomic quotas, request-size limits, token budgets, circuit breaker, AWS Budgets alarm (creating it is an AWS change requiring approval), monthly cost review. Existing precedent: `lambda_utils/cost_flags.py` (all flags default FALSE) and `scripts/aws_cost_model.py`.
