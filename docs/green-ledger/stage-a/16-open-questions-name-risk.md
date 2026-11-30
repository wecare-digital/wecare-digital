# 16 Open questions and name risk (deliverables X, Y)

## X. Open questions (blocking only)

| ID | Question | Blocks | Proposed default if not answered |
|---|---|---|---|
| OQ-1 | Which licensed, redistributable India emission-factor and grid-factor sources will the registry use, and who fetches and reviews them? GHG Protocol (E-030), CPCB (E-028), CCTS (E-029) fetches failed. | Any emissions number (Gates 4, 8) | First slice ships energy economics only; emissions UNKNOWN |
| OQ-2 | Is the Stage B first slice approved as "factory energy plus emissions assessment", or energy economics only (see 09)? | Stage B scope | Energy economics first |
| OQ-3 | Default retention for opt-in server sessions, with rationale. | Gate 1, 5 | No server persistence in first release |
| OQ-4 | Browser storage policy (memory only, IndexedDB, or file only) and whether exports offer passphrase encryption. | Journey design | Memory plus explicit file save |
| OQ-5 | Engine implementation language and decimal library, to guarantee one engine for browser and server tests. | Design approval | Decide in design review |
| OQ-6 | Approved isolated workspace for specification artefacts (steering section 9). Stage A files currently live in this repository as untracked files. | Handover | Keep untracked; owner decides commit location |
| OQ-7 | Owner confirmation of cost targets and the INR per USD rate used for evaluation. | Gate 7 | Targets stay "proposed" |
| OQ-8 | Who is the independent domain expert and legal reviewer (Gate 9)? | Gate 9 | None assigned |
| OQ-9 | Name decision for the product (see Y). | Public wording | Keep "Green Ledger" as proposed only |

Not blocking, so not listed: selection of malware scanner (uploads simply remain off), hook and steering proposals.

## Y. Name and trademark risk

- SAP offers a product named "Green Ledger", described as a finance solution launched at the end of Q4 2024 that allocates financial and carbon data to profit centres (E-015, secondary mention from the SAP Footprint Management page). SAP's own Green Ledger page returned HTTP 403 to a scripted fetch, so its content is UNVERIFIED.
- WECARE's Green Ledger is a PROPOSED copy-only page (`productChildren.ts:29-46`). The name collision with a vendor product in a closely related field (carbon and finance allocation) is a real risk.
- No trademark search, no legal opinion and no clearance has been performed. Nothing here is a legal conclusion in either direction.
- Mitigations to evaluate: legal trademark search in India and other target markets; use of the name only descriptively with the "Atmos" parent brand; alternative names; avoiding SAP-style claims such as "allocation to profit centres" in copy until cleared.
- Gate: R-31 stays Open and Gate 10 includes a name decision record. Public use beyond the existing proposed copy waits for it.
