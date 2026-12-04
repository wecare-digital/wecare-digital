# 16 Open questions and name risk (deliverables X, Y)

## X. Open questions (blocking only)

| ID | Question | Blocks | Proposed default if not answered |
|---|---|---|---|
| OQ-1 | Which licensed, redistributable India emission-factor and grid-factor sources will the registry use, and who fetches and reviews them? GHG Protocol (E-030), CPCB (E-028), CCTS (E-029) fetches failed. The 2026-11-30 research pass (18, 19) did not find or read a factor publisher, so OQ-1 is still open. | Any emissions number (Gates 4, 8) | First slice ships energy economics only; emissions UNKNOWN (design in 20 section 5 shows emissions as UNKNOWN) |
| OQ-2 | Is the Stage B first slice approved as "factory energy plus emissions assessment", or energy economics only (see 09)? Update: 20 proposes energy economics only with emissions UNKNOWN as the first edge feature (GL-S01), so the "plus emissions" option depends on OQ-1. Still needs owner approval | Stage B scope | Energy economics first |
| OQ-3 | Default retention for opt-in server sessions, with rationale. | Gate 1, 5 | No server persistence in first release |
| OQ-4 | Browser storage policy (memory only, IndexedDB, or file only) and whether exports offer passphrase encryption. | Journey design | Memory plus explicit file save |
| OQ-5 | Engine implementation language and decimal library, to guarantee one engine for browser and server tests. | Design approval | Decide in design review |
| OQ-6 | Approved isolated workspace for specification artefacts (steering section 9). Stage A files currently live in this repository as untracked files. | Handover | Keep untracked; owner decides commit location |
| OQ-7 | Owner confirmation of cost targets and the INR per USD rate used for evaluation. | Gate 7 | Targets stay "proposed" |
| OQ-8 | Who is the independent domain expert and legal reviewer (Gate 9)? | Gate 9 | None assigned |
| OQ-9 | CONFIRMED by the owner: MatterCount, tagline "Every resource. Every record." (2026-12-04). | Public wording | Replace the public name and URLs; deleted paths use the standard Home fallback with initial HTTP 404 and no individual redirect rules. Trademark clearance remains pending. |
| OQ-10 | CONFIRMED by the owner on 2026-11-30: energy calculator (GL-S01) first edge feature. GL-S02 second remains a plan. Original question (from 18 section 9 and 20): does the owner accept the energy calculator (GL-S01) as the first edge feature and the CBAM supplier pack (GL-S02) as second? The choice rests on technical and claim risk, not demand (20 sections 3 and 4). | First edge feature design and Stage B scope | Energy calculator first, emissions UNKNOWN |
| OQ-11 | PROPOSED (from 18 section 9). Who fetches the consolidated EUR-Lex CBAM text, default values (2025/2621, 2026/1740) and Annexes II to V from a browser, and checks for a post-2025 template version (E-063, E-064, E-069)? | GL-S02 numeric outputs; reversal check in 20 section 4 | GL-S02 stays collect-only and BLOCKED for numbers |
| OQ-12 | PROPOSED (from 18 section 9). Who reads the Water Act and Air Act consent sections, the current CPCB categorisation and the target state SPCB consent forms (E-050, E-052)? | GL-S03 and GL-S04 rule claims | Date arithmetic and user-entered limits only |
| OQ-13 | PROPOSED (from 18 section 9). Who reads SEBI circulars after 12 July 2023 and the BRSR Core annexes (E-035)? | GL-S14 | GL-S14 stays BLOCKED |
| OQ-14 | PROPOSED (from 18 section 9). Who reads the 2022 plastic EPR rules, used oil and tyre rules and e-waste Schedule I (E-054, E-055, E-056)? | GL-S08 | GL-S08 stays BLOCKED |
| OQ-15 | PROPOSED (from 18 section 9 and 19 section 8). Who runs 5 to 10 buyer or supplier interviews, with permission, to learn whether Indian small suppliers are asked for CBAM actual values, what questionnaires they receive, who fills them in, and what language they need (E-071)? | Demand evidence for 20; reversal triggers | Frequency stays UNKNOWN |

OQ-10 was confirmed by the owner on 2026-11-30. OQ-11 to OQ-15 were proposed by the India research pass (18 section 9) and the first-feature decision (20); OQ-11 to OQ-15 are not yet owner-confirmed.

Not blocking, so not listed: selection of malware scanner (uploads simply remain off), hook and steering proposals.

## Y. Name and trademark risk

- SAP offers a product named "Green Ledger", described as a finance solution launched at the end of Q4 2024 that allocates financial and carbon data to profit centres (E-015, secondary mention from the SAP Footprint Management page). SAP's own Green Ledger page returned HTTP 403 to a scripted fetch, so its content is UNVERIFIED.
- WECARE's Green Ledger is a PROPOSED copy-only page (`productChildren.ts:29-46`). The name collision with a vendor product in a closely related field (carbon and finance allocation) is a real risk.
- No trademark search, no legal opinion and no clearance has been performed. Nothing here is a legal conclusion in either direction.
- Mitigations to evaluate: legal trademark search in India and other target markets; use of the name only descriptively with the "Atmos" parent brand; alternative names; avoiding SAP-style claims such as "allocation to profit centres" in copy until cleared.
- Gate: R-31 stays Open and Gate 10 includes a name decision record. Public use beyond the existing proposed copy waits for it.

## Owner naming decision (2026-12-04)

The owner selected **MatterCount** with the tagline **Every resource. Every record.** Retire the five former public routes under `/atmos/green-ledger` without individual redirect rules; the standard missing-URL handler returns HTTP 404 and sends browser visitors to Home. Publish the corresponding `/atmos/mattercount` routes and sitemap entries. Atmos and Nano Climate remain unchanged. Historical specifications, internal module paths, calculation behavior, registry schemas and file formats are retained. This is a name decision, not trademark clearance.
