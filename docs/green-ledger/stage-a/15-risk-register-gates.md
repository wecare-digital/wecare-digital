# 15 Risk register and release gates (deliverables U, W)

Ratings (L likelihood, I impact, D detectability: H high, M medium, L low) are proposed judgements for review, not measurements. Owners are roles; named people are not assigned. Blocker = release blocker (Y/N). Residual is the proposed remaining risk after mitigation.

## U. Risk register

| ID | Risk | L | I | D | Mitigation | Owner | Blocker | Residual |
|---|---|---|---|---|---|---|---|---|
| R-01 | Scientific error in a method | M | H | M | Expert review of each method (Gate 9), reference tests, versioned methods | Science reviewer | Y | M |
| R-02 | Wrong factor used | M | H | M | Registry use-time checks, factor id and version in each result, independent review of entries | Registry owner | Y | L |
| R-03 | Factor licence breach | M | H | L | Licence fields, BLOCKED_LICENSE, legal review of each source | Registry owner and legal | Y | L |
| R-04 | Expired factor used | M | M | H | validity window check; but historical factors stay usable for their period | Engineering | Y | L |
| R-05 | Wrong GWP basis | M | H | M | gwp_basis field, GWP_MISMATCH error | Science reviewer | Y | L |
| R-06 | Unit conversion error | M | H | H | Explicit conversion registry, no implicit conversion, round-trip property tests | Engineering | Y | L |
| R-07 | Double counting | M | H | M | Separate classes, instrument tracking, ledger invariants | Science reviewer | Y | L |
| R-08 | Scope 3 category error | H | M | L | Category method records, "not assessed" not zero, expert review | Science reviewer | Y | M |
| R-09 | Allocation error | M | M | H | Balancing rules, reconciliation | Engineering | Y | L |
| R-10 | PCF boundary error | M | H | L | Boundary field mandatory, hotspot disclosure, no label claims | Science reviewer | Y | M |
| R-11 | CBAM rule change | H | H | M | Versioned methods, change log, revision on change | Regulatory reviewer | Y (for S2) | M |
| R-12 | Regulatory change generally | H | M | L | Regulatory register with review cadence | Regulatory reviewer | N | M |
| R-13 | False compliance claim | M | H | M | Wording tests; mandatory "must not claim" list per service; Gate 10 wording audit | Product owner | Y | L |
| R-14 | Project eligibility overstated | M | H | M | NOT_SUPPORTED default; no volumes; methodology records only from fetched sources | Product owner | Y | L |
| R-15 | Credit claim made | L | H | M | CarbonCreditRecord records holdings only; no issuance; wording | Product owner | Y | L |
| R-16 | REC double counting | M | H | L | unique instrument ids, remaining quantity | Science reviewer | Y | L |
| R-17 | Supplier falsification | M | M | L | Evidence states, expiry; tool does not claim verification | Product owner | N | M |
| R-18 | Guest data exposure | L | H | M | Browser-first, token hashing, private storage | Security | Y | L |
| R-19 | Cross-tenant access | L | H | M | Partition by session hash, isolation tests | Security | Y | L |
| R-20 | Prompt injection | M | M | L | Data-not-instruction boundary, allowlisted tools, typed args | Security | Y (if AI shipped) | L |
| R-21 | AI hallucination | M | M | L | AI never computes; numbers rendered by code | Engineering | Y (if AI shipped) | L |
| R-22 | AI cost runaway | M | M | H | Token budgets, atomic quotas, circuit breaker | Engineering | Y (if AI shipped) | L |
| R-23 | Malware upload | M | H | M | Upload off until scanner chosen; quarantine | Security | Y (for uploads) | L |
| R-24 | PII in logs | M | M | M | Redaction helpers; log scan test | Security | Y | L |
| R-25 | AWS cost runaway | M | M | H | Fail-closed quotas, request limits, budget alarm, approval for new fixed resources | Engineering | Y | L |
| R-26 | Incorrect deletion | L | H | M | Deletion scoped by token hash, test, confirm UI | Engineering | Y | L |
| R-27 | Stale report | M | M | H | Reports pin bundle hash; banner when newer bundle exists | Engineering | N | L |
| R-28 | Report not reproducible | M | H | H | Pin inputs hash, bundle hash, engine version; reproduce test | Engineering | Y | L |
| R-29 | Design regression | M | L | H | Use design tokens; regression checks | Frontend | N | L |
| R-30 | Accessibility regression | M | M | M | Accessibility tests (13 cat 12) | Frontend | Y | L |
| R-31 | Name or trademark conflict | M | M | L | See 16 section Y; no legal clearance performed | Product owner and legal | Open | UNKNOWN |

Additional risks from the steering addendum:

| ID | Risk | L | I | D | Mitigation | Owner | Blocker | Residual |
|---|---|---|---|---|---|---|---|---|
| R-32 | Free-service promise broken by later paywall | L | H | H | Free-service guarantee as a release criterion; no tiers in spec; owner approval needed for any commercial change | Product owner | Y | L |
| R-33 | Local engine and server engine diverge | M | M | H | One engine, shared fixtures | Engineering | Y | L |
| R-34 | Historical factor wrongly rejected | M | M | H | Check period against own validity window; test (13 cat 3) | Engineering | Y | L |
| R-35 | Unadvertised or advertised capability mismatch | M | H | M | Coverage register (17); copy only for PUBLICLY AVAILABLE items | Product owner | Y | L |
| R-36 | Rounding and precision inconsistency | M | M | M | Decimal arithmetic, stated rounding, expert review | Science reviewer | Y | L |

Additional risks from the India research and first-feature decision (18, 19, 20). Ratings are proposed judgements.

| ID | Risk | L | I | D | Mitigation | Owner | Blocker | Residual |
|---|---|---|---|---|---|---|---|---|
| R-37 | Energy estimate over-read as a guarantee, audit result or compliance statement | M | H | M | ESTIMATED label, fixed limits wording, banned-word test (20 section 5.4, SYN-E15), Gate 10 | Product owner | Y | L |
| R-38 | Simplified method (flat tariff, constant yearly saving, user-entered periods per year) misleads on a plant with demand charges or time-of-day tariffs | M | M | L | Assumptions section in every report, no default for periods per year or load fraction, expert review at Gate 9 | Science reviewer | N | M |
| R-39 | First feature built without evidence that small suppliers want it (frequency UNKNOWN for GL-S01 and GL-S02, 19 section 1) | M | M | L | Reversal triggers and interviews (20 section 4, OQ-15); pilot walk-through before wider release | Product owner | N | M |
| R-40 | Archived or partial source (web.archive.org copy, scanned PDF, listing page) treated as current official text (E-046, E-051, E-064) | M | H | L | Registry entry needs fetched current text and locator (Gate 8); every claim keeps its status word and snapshot date | Regulatory reviewer | Y | L |

## W. Release gates 0 to 10

Each gate needs recorded evidence. Stop before deployment: deployment needs separate approval after Gate 10.

| Gate | Name | Pass condition | Evidence required |
|---|---|---|---|
| 0 | Evidence | Source and competitor research recorded with ids and statuses; unfetched sources listed | 06 evidence register, UNVERIFIED list |
| 1 | Requirement approved | requirements.md reviewed and approved by the owner; open questions that block are closed (16) | Approval record |
| 2 | Design approved | design.md and task plan approved; AWS-changing tasks identified | Approval record |
| 3 | Deterministic implementation | Engine implemented as pure functions with no AI dependency; UNKNOWN propagation | Code review, unit tests passing (observed) |
| 4 | Reference tests | Hand-calculated and, where allowed, published fixtures pass; outlier rules defined | Test results |
| 5 | Security tests | Isolation, abuse, upload, log redaction, AI-failure tests passing | Test results |
| 6 | Accessibility | Keyboard, screen-reader, contrast checks pass on all journeys | Test report |
| 7 | Cost | Measured operation counts priced with verified regional prices; targets met or revised with approval | Cost test report |
| 8 | Source and licence review | Every registry entry in the release bundle has fetched source, locator, licence decision | Registry review log |
| 9 | Expert review | Independent domain expert and legal review of methods, wording, privacy notice | Signed review notes |
| 10 | Wording matches reality | Every public statement is supported by IMPLEMENTED and TESTED capability; coverage register consistent; no "audit-grade", certification or compliance claims | Wording audit, register |

A capability appears in public copy only when its register state is PUBLICLY AVAILABLE (17).
