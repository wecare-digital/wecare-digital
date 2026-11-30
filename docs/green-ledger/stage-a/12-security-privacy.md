# 12 Security and privacy design (deliverable Q)

Baseline facts: TTL disabled (01 section 2); `secure/` is edge-gated except `secure/d/public/`; privacy helpers `privacy.py`, `masking.py`; `rate_limit.py` fails open; one S3 bucket `wecare-digital-get`. All items below are design proposals.

## Principles

1. Browser first. No confidential assessment data is stored remotely by default (steering addendum section 5). Most threats below apply only to the optional server features.
2. Zero cross-customer data access is a hard requirement, tested (section 5).
3. Fail closed on cost and write controls.

## Guest and session security (optional server mode)

| Topic | Design |
|---|---|
| Token | Opaque, 256-bit random from a CSPRNG, base64url, returned once. Server stores only a hash. No identifiers inside the token. |
| Authorisation | Every read or write derives the session id from the token hash. No client-supplied session id selects data. Path ids are checked against the token owner. |
| No cross-guest access | Single-item key design: partition key = session id hash; queries never span partitions. Test: token A against ids of B returns NOT_FOUND, indistinguishable from nonexistent. |
| Storage | Private. DynamoDB for records. Files only under gated `secure/green-ledger/<session-hash>/`, never `secure/d/public/`. Server-side encryption on. |
| Retention | Rationale-based and shortest necessary: server data exists only because the user chose to save. Default period is an open decision (OQ-3); 7 days is not assumed. Expiry is enforced by application code (a scheduled sweeper) because TTL is disabled, plus read-time expiry check. |
| Deletion | User-triggered DELETE removes records and files and returns the list of removed classes. Backups and logs: retention stated in the notice. |
| Upload quarantine | Uploaded files land in a quarantine prefix, never served, never parsed by the calculation engine until scanned and type-checked. Size and type allowlist. |
| Malware scanning strategy | Options: managed scanning service or a scanning function on object-created events. Not selected; cost and availability UNVERIFIED. Until selected, file upload is disabled (feature absent, not "best effort"). |
| Quotas | Atomic conditional-increment counters per token, per IP bucket, and global; fail closed; request-size limits at the gateway and in code. |
| Logging | No request bodies. No PII. Use `redact_pii`, `mask_email`, `mask_phone`. Log ids and codes only. |
| Transport and CORS | HTTPS only. Origin allowlist with `Vary: Origin` as in `vayulok-environment`. |
| Secrets | Never in code or logs; follow `.kiro/steering/aws-agent-toolkit.md` (no `get-secret-value`). |

## AI-specific

Typed tool arguments only, injection-resistant boundary (11 section P), redacted prompts, token budget, circuit breaker, no training on user data is a provider term that must be checked (UNVERIFIED).

## Local mode specifics

- No cookies required, no analytics on field values.
- Export file contains user data and the bundle hash; the page warns that the file is unencrypted. Optional passphrase encryption of the export is a proposal (OQ-4).
- Reimport validates schema and bundle hash; an unknown or tampered bundle hash shows a warning and does not silently recalculate with a different factor set.

## Privacy notice and law

Legal basis, controller identity and applicable Indian data-protection obligations were not researched in Stage A and are NOT ESTABLISHED. A legal review is a Gate 9 item. No claim of compliance with any privacy law is made.

## Threat table (abridged, full risks in 15)

| Threat | Control |
|---|---|
| Token guessing | 256-bit entropy, rate limit on failures |
| Cross-session read | Ownership derived from token hash only |
| Abuse of write endpoint | Atomic fail-closed quota, size limit, Origin allowlist (not a security boundary by itself) |
| Malicious upload | Quarantine, no parsing before scan, feature off until scanner selected |
| Prompt injection | Data-not-instruction boundary, allowlisted tools |
| Cost runaway | Quotas, budgets, circuit breaker, AWS budget alarm (alarm creation is an AWS change requiring approval) |
| PII in logs | Redaction helpers, log schema review, test that scans logs from the test suite |
