# 05 Customer jobs (E: customer-job catalogue)

Retrieval date 2026-11-30. Evidence in [06-evidence-register.md](06-evidence-register.md). Reconciled with the master prompt's 15 scenarios. The earlier candidate list (CBAM exporter, CBAM importer, CCTS, PAT, BRSR, IFRS S2, Scope 1/2, Scope 3, clearance, consent renewals, Verra, Gold Standard, buyer due diligence, supplier request, evidence pack) is replaced. Mapping of old to new: old 1-2 to S2; old 3-4 (CCTS, PAT) have no dedicated scenario and appear only as applicability checks under S1, S12 and S15; old 5-6 to S14; old 7-8 to S6; old 9-10 to S3; old 11-13 to S12; old 14 to S5; old 15 to S13.

## Truth rules for every scenario

- Unknown is UNKNOWN, never zero.
- No factor, threshold, limit, fee or rule appears unless it was fetched and cited. Otherwise the cell reads NOT ESTABLISHED or UNVERIFIED.
- Fetch failures that limit this catalogue: CPCB (E-028), CCTS portal (E-029), GHG Protocol (E-030), Verra (E-031). Gold Standard, MoEFCC, SEBI, BEE were reachable but rules were not read (E-032, E-026, E-027, E-025).
- Outputs are ESTIMATED or SYNTHETIC unless HUMAN_REVIEWED or INDEPENDENTLY_VERIFIED evidence is attached.
- Common "must not claim": that the tool files, certifies, verifies, approves, issues credits, or gives legal or engineering sign-off; "audit-grade"; that any figure is official unless cited.
- Common statutory fee: NOT ESTABLISHED (no fee schedule fetched).
- Common frequency: UNKNOWN (no usage data; no customer study performed).

Field order per scenario: CUSTOMER TRIGGER, CURRENT MANUAL PROCESS, REQUIRED DATA, OPTIONAL DATA, SOURCE OF DATA, CALCULATION/RULE, OUTPUT, NEXT CUSTOMER ACTION, WHAT SOFTWARE CAN DO, WHAT SOFTWARE MUST NOT CLAIM, EXTERNAL PROFESSIONAL NEED, STATUTORY FEE, LIKELY FREQUENCY, DATA QUALITY RISKS, ACCEPTANCE TEST, SOURCE.

## S1 Industrial energy-efficiency project (pump, motor, furnace, compressed air, textile, cold storage)

- CUSTOMER TRIGGER: rising energy bill, lender or buyer request, or a possible energy-audit obligation (applicability NOT ESTABLISHED; BEE PAT/notifications listed at E-025, text not read).
- CURRENT MANUAL PROCESS: spreadsheet of bills and nameplates; vendor quote for a replacement; payback by hand.
- REQUIRED DATA: site, energy carrier, period consumption and unit, tariff, operating hours, equipment type and rating, proposed measure, capex.
- OPTIONAL DATA: metered load profile, production output, maintenance cost, subsidy or loan terms the user supplies.
- SOURCE OF DATA: user bills, meter readings, nameplates, vendor quotes. Factors only from registry.
- CALCULATION/RULE: baseline energy, saving = baseline minus post-measure, cost saving = saving times user tariff, simple payback, optional NPV with user discount rate. Emission change only with a registry factor that is ACTIVE.
- OUTPUT: energy and cost saving estimate with assumptions list, ESTIMATED label, missing-data list.
- NEXT CUSTOMER ACTION: obtain metered baseline or an energy audit; get vendor quotes.
- WHAT SOFTWARE CAN DO: arithmetic, unit conversion, scenario comparison, assumption capture.
- WHAT SOFTWARE MUST NOT CLAIM: guaranteed savings, equipment sizing sign-off, subsidy eligibility, energy-audit compliance.
- EXTERNAL PROFESSIONAL NEED: energy auditor or engineer (certification requirement NOT ESTABLISHED).
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: nameplate vs actual load, unmetered sub-loads, estimated hours, tariff structure (demand charge, time of day) ignored, wrong unit (kWh vs kVAh).
- ACCEPTANCE TEST: reference case with SYNTHETIC inputs reproduces hand-calculated saving to stated rounding; omitting tariff yields UNKNOWN cost saving, not zero.
- SOURCE: E-025 (applicability pointer only); remaining formulae are arithmetic with no external source.

## S2 Steel or industrial exporter preparing CBAM information

- CUSTOMER TRIGGER: EU buyer asks for embedded emissions data; definitive CBAM regime applicable from 1 January 2026 (E-023).
- CURRENT MANUAL PROCESS: email chains and spreadsheets of CN codes, production and emissions.
- REQUIRED DATA: CN code, goods description, installation identity, production quantity, direct and indirect emissions data with measurement method, precursor inputs, verification status.
- OPTIONAL DATA: monitoring plan, laboratory results, electricity source documents.
- SOURCE OF DATA: plant records, supplier declarations, verifier statements, official EU default values where applicable.
- CALCULATION/RULE: versioned CBAM method from official EU text. Method details, thresholds and default values NOT ESTABLISHED (not fetched). No value is stated here.
- OUTPUT: data-pack draft listing each field with source and status; gaps list.
- NEXT CUSTOMER ACTION: send pack to importer or verifier; fill gaps.
- WHAT SOFTWARE CAN DO: structure and validate fields, flag missing, version method.
- WHAT SOFTWARE MUST NOT CLAIM: CBAM declaration filed, verified emissions, certificate liability, authorised-declarant status.
- EXTERNAL PROFESSIONAL NEED: accredited verifier where the regulation requires it (requirement detail NOT ESTABLISHED), customs or trade adviser.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN (reporting cadence NOT ESTABLISHED).
- DATA QUALITY RISKS: wrong CN code, system-boundary mismatch, mixing default and actual values, stale method version, precursor double counting.
- ACCEPTANCE TEST: every output figure links to a source or is marked MISSING; changing method version produces a new report revision, never an overwrite.
- SOURCE: E-023.

## S3 Pollution-control or environmental permit renewal

- CUSTOMER TRIGGER: consent or permit expiry approaching (CPCB and state board rules UNVERIFIED, E-028).
- CURRENT MANUAL PROCESS: paper files, diary reminders, consultant prepares application.
- REQUIRED DATA: permit identifier, issuing body, validity dates, conditions text, site, process list.
- OPTIONAL DATA: past monitoring reports, inspection letters.
- SOURCE OF DATA: user-uploaded permit documents. No external rule source used.
- CALCULATION/RULE: date arithmetic from user-supplied dates; checklist of items the user's own permit mentions.
- OUTPUT: renewal timeline and document checklist drawn only from the uploaded permit and cited rules.
- NEXT CUSTOMER ACTION: prepare application with consultant, submit through the authority's channel.
- WHAT SOFTWARE CAN DO: reminders, checklist, document index.
- WHAT SOFTWARE MUST NOT CLAIM: that a renewal is due, valid, granted, or that lead times are statutory.
- EXTERNAL PROFESSIONAL NEED: environmental consultant or lawyer.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN (cycle per authority NOT ESTABLISHED).
- DATA QUALITY RISKS: scanned-document misreads, superseded permit versions, wrong site.
- ACCEPTANCE TEST: no date appears that is not user-supplied or cited; ambiguous OCR is shown as UNCONFIRMED.
- SOURCE: E-026, E-028 (both insufficient).

## S4 Permit limit monitoring and corrective action

- CUSTOMER TRIGGER: a measured value approaches or exceeds a permit condition.
- CURRENT MANUAL PROCESS: lab report in email, spreadsheet comparison, ad hoc corrective note.
- REQUIRED DATA: permit condition (parameter, limit, unit, averaging period) entered or confirmed by the user, measurement value, unit, date, method, lab.
- OPTIONAL DATA: sampling point, instrument calibration record.
- SOURCE OF DATA: permit text and lab reports from the user.
- CALCULATION/RULE: compare value to user-confirmed limit after unit conversion; averaging only as the user's permit states. No limit is supplied by the tool.
- OUTPUT: PASS, EXCEEDANCE, UNKNOWN (missing unit or limit) per parameter; corrective-action record.
- NEXT CUSTOMER ACTION: investigate cause, record corrective action, notify authority if the permit requires (software does not decide).
- WHAT SOFTWARE CAN DO: compare, flag, track action status and evidence.
- WHAT SOFTWARE MUST NOT CLAIM: compliance, non-compliance in law, that reporting to the authority is or is not required.
- EXTERNAL PROFESSIONAL NEED: environmental consultant, accredited laboratory.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: unit mix (mg/L vs mg/Nm3), detection-limit values, wrong averaging, transcription error.
- ACCEPTANCE TEST: value with unit mismatch returns UNKNOWN with reason; value over the user's limit returns EXCEEDANCE and creates a CorrectiveAction in OPEN state.
- SOURCE: none external (user permit).

## S5 Supplier sustainability questionnaire

- CUSTOMER TRIGGER: a buyer sends a sustainability questionnaire to an MSME supplier, or a company asks its suppliers.
- CURRENT MANUAL PROCESS: Excel questionnaire, email back and forth.
- REQUIRED DATA: question set, supplier identity, answers, attachment per answer.
- OPTIONAL DATA: certificates the supplier chooses to share.
- SOURCE OF DATA: supplier self-report and documents.
- CALCULATION/RULE: completeness check, expiry of attached documents (dates from the document), consistency checks between answers. No scoring formula is invented.
- OUTPUT: completed response package with evidence state per answer.
- NEXT CUSTOMER ACTION: send to requester, correct flagged items.
- WHAT SOFTWARE CAN DO: reuse previous answers, flag gaps, store evidence.
- WHAT SOFTWARE MUST NOT CLAIM: that answers are verified or that the supplier is compliant or sustainable.
- EXTERNAL PROFESSIONAL NEED: verifier if the buyer requires assurance.
- STATUTORY FEE: NOT ESTABLISHED (none expected; unconfirmed).
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: falsified or stale attachments, copy-paste answers, mismatch with site data.
- ACCEPTANCE TEST: answer without evidence stays SELF_REPORTED; expired attachment moves to a data-expired state (error catalogue E-SUP-EXP).
- SOURCE: none external.

## S6 Corporate GHG inventory

- CUSTOMER TRIGGER: investor, buyer or voluntary request for Scope 1 and 2, possibly Scope 3.
- CURRENT MANUAL PROCESS: spreadsheets with factor lookups.
- REQUIRED DATA: organisational boundary choice, period, fuel and electricity quantities, units, refrigerant top-ups.
- OPTIONAL DATA: Scope 3 activity data per category, supplier-specific data.
- SOURCE OF DATA: bills, fuel registers, purchase records; factors from registry only.
- CALCULATION/RULE: activity times factor, with GWP basis recorded. GHG Protocol text was not fetched (E-030 UNVERIFIED), so no rule is asserted as GHG Protocol requirement. Method text NOT ESTABLISHED until a fetched official version is registered.
- OUTPUT: ESTIMATED inventory with factor id and version per line; categories not supplied shown as UNKNOWN, never zero.
- NEXT CUSTOMER ACTION: fill gaps, obtain review or verification where needed.
- WHAT SOFTWARE CAN DO: calculate, version, reconcile, export.
- WHAT SOFTWARE MUST NOT CLAIM: GHG Protocol conformance, verification, audit-grade, complete Scope 3.
- EXTERNAL PROFESSIONAL NEED: verifier or sustainability consultant for assurance.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN (annual typical but unconfirmed).
- DATA QUALITY RISKS: wrong boundary, missing months, wrong GWP set, grid factor for wrong year or geography.
- ACCEPTANCE TEST: SYNTHETIC reference inventory reproduces by hand; expired or unlicensed factor blocks calculation with explicit error.
- SOURCE: E-030 (UNVERIFIED).

## S7 Product carbon footprint

- CUSTOMER TRIGGER: customer or tender requests a product-level carbon figure.
- CURRENT MANUAL PROCESS: consultant study or rough spreadsheet.
- REQUIRED DATA: product, functional unit, system boundary, bill of materials with quantities, energy and transport per unit, waste.
- OPTIONAL DATA: supplier-specific factors, allocation basis.
- SOURCE OF DATA: BOM, production records, supplier data, registry factors.
- CALCULATION/RULE: sum of material, energy, transport and end-of-life items per functional unit under a named, versioned method. Method standard choice NOT ESTABLISHED (no standard text fetched).
- OUTPUT: PCF estimate per functional unit with boundary statement and hotspot ranking.
- NEXT CUSTOMER ACTION: refine data, seek third-party review for external claims.
- WHAT SOFTWARE CAN DO: compute, rank contributions, compare scenarios.
- WHAT SOFTWARE MUST NOT CLAIM: ISO or PAS conformance, EPD, third-party verified footprint, product labelling eligibility.
- EXTERNAL PROFESSIONAL NEED: LCA practitioner or verifier for public claims.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: boundary error, missing inputs, double counting, allocation choice, mass vs unit mismatch.
- ACCEPTANCE TEST: SYNTHETIC two-material product matches hand calculation; missing BOM line produces UNKNOWN total flagged incomplete.
- SOURCE: none fetched.

## S8 Packaging and EPR assessment

- CUSTOMER TRIGGER: producer, importer or brand owner asks whether packaging EPR obligations apply.
- CURRENT MANUAL PROCESS: read rules, tabulate packaging by hand.
- REQUIRED DATA: packaging items, material category, weight, quantities placed on market, jurisdiction.
- OPTIONAL DATA: recycled content, supplier declarations.
- SOURCE OF DATA: product and packaging records. Rules from official notifications. India plastic EPR rules were NOT fetched; only the existence of SAP's EPR module is evidenced (E-010).
- CALCULATION/RULE: tonnage by category from user data. Targets, categories and obligations NOT ESTABLISHED.
- OUTPUT: packaging inventory and an applicability question list (not a determination).
- NEXT CUSTOMER ACTION: confirm applicability with an adviser; register on the official portal if needed.
- WHAT SOFTWARE CAN DO: inventory and unit totals.
- WHAT SOFTWARE MUST NOT CLAIM: EPR obligation met, target achieved, registration done.
- EXTERNAL PROFESSIONAL NEED: EPR consultant or lawyer.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: wrong material class, pack weight variance, unit mix.
- ACCEPTANCE TEST: no obligation or target text appears without a registered rule source; category without rule returns APPLICABILITY_UNKNOWN.
- SOURCE: E-010 (competitor feature only).

## S9 Water balance and discharge monitoring

- CUSTOMER TRIGGER: audit request, permit condition, or cost reduction.
- CURRENT MANUAL PROCESS: meter readings in logbooks.
- REQUIRED DATA: sources and volumes in, uses, recycled volumes, discharge volumes, units, period; discharge quality results if monitored.
- OPTIONAL DATA: meter calibration, storage change.
- SOURCE OF DATA: meters, bills, tanker records, lab reports.
- CALCULATION/RULE: mass balance: inflow minus outflow minus storage change equals unaccounted; unaccounted shown, never forced to zero. Discharge limits only from the user's permit.
- OUTPUT: balance table with unaccounted volume and a data-quality flag.
- NEXT CUSTOMER ACTION: fix metering, investigate unaccounted flow.
- WHAT SOFTWARE CAN DO: balance, trend, compare to user limits.
- WHAT SOFTWARE MUST NOT CLAIM: discharge compliance, water-positive status.
- EXTERNAL PROFESSIONAL NEED: environmental engineer, accredited lab.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: unmetered streams, evaporation estimates, units (kL vs m3 vs L).
- ACCEPTANCE TEST: SYNTHETIC balance with known 5 percent gap reports the gap; missing outflow yields UNKNOWN.
- SOURCE: none external.

## S10 Waste inventory and recovery

- CUSTOMER TRIGGER: regulatory return, customer ask, or cost review.
- CURRENT MANUAL PROCESS: manifests and registers in files.
- REQUIRED DATA: waste stream, category as the user's authorisation states, quantity, unit, date, disposal or recovery route, receiving party.
- OPTIONAL DATA: manifest numbers, recovery certificate.
- SOURCE OF DATA: user registers and manifests.
- CALCULATION/RULE: totals by stream and route; recovery share = recovered mass over total mass where both known. Waste categories and legal classes NOT ESTABLISHED (no rule fetched).
- OUTPUT: inventory with recovery share and unknowns.
- NEXT CUSTOMER ACTION: reconcile manifests, file returns through the authority (outside the tool).
- WHAT SOFTWARE CAN DO: inventory, totals, document index.
- WHAT SOFTWARE MUST NOT CLAIM: correct hazardous classification, authorised disposal, legal return filed.
- EXTERNAL PROFESSIONAL NEED: environmental consultant.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: misclassification, density conversion, missing manifest.
- ACCEPTANCE TEST: stream without quantity is UNKNOWN and excluded from the share, with a count of excluded streams shown.
- SOURCE: none external.

## S11 Renewable-energy feasibility

- CUSTOMER TRIGGER: considering rooftop solar or open-access purchase.
- CURRENT MANUAL PROCESS: vendor proposal and spreadsheet payback.
- REQUIRED DATA: site load profile or monthly consumption, tariff, roof area, location, capex quote, O&M.
- OPTIONAL DATA: meter interval data, export policy terms the user supplies.
- SOURCE OF DATA: bills, vendor quote, user-supplied irradiance or generation estimate with its source (no irradiance dataset is registered in Stage A).
- CALCULATION/RULE: generation estimate times tariff, degradation if user supplies, simple payback and NPV. Net-metering or banking rules NOT ESTABLISHED.
- OUTPUT: ESTIMATED savings, payback and sensitivity.
- NEXT CUSTOMER ACTION: obtain site survey and vendor tender.
- WHAT SOFTWARE CAN DO: scenario arithmetic.
- WHAT SOFTWARE MUST NOT CLAIM: guaranteed yield, grid approval, subsidy eligibility, REC or renewable claims.
- EXTERNAL PROFESSIONAL NEED: solar engineer, DISCOM process.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: shading, tariff changes, overstated yield.
- ACCEPTANCE TEST: yield missing yields UNKNOWN payback, not infinite or zero.
- SOURCE: none fetched.

## S12 Carbon-project methodology screening (rice AWD, biogas, agriculture, forestry, industrial efficiency)

- CUSTOMER TRIGGER: project owner asks whether a project could earn credits. Only where official methodologies support screening.
- CURRENT MANUAL PROCESS: consultant emails.
- REQUIRED DATA: project type, location, start date, baseline description, scale.
- OPTIONAL DATA: land documents, existing registrations.
- SOURCE OF DATA: user description; methodology text from registry (Verra E-031 UNVERIFIED, Gold Standard E-032 rules not read, India CCTS E-025 titles only).
- CALCULATION/RULE: checklist of methodology applicability conditions copied from a registered, fetched methodology. Where no methodology is registered the result is NOT SUPPORTED, not "eligible".
- OUTPUT: screening notes: conditions met, not met, unknown, and what documents are needed.
- NEXT CUSTOMER ACTION: engage a validation and verification body and registry.
- WHAT SOFTWARE CAN DO: list conditions and gaps.
- WHAT SOFTWARE MUST NOT CLAIM: eligibility, credit volume, price, issuance, registry acceptance.
- EXTERNAL PROFESSIONAL NEED: validation and verification body, project developer.
- STATUTORY FEE: NOT ESTABLISHED (registry fees not fetched).
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: additionality misunderstanding, outdated methodology version, double counting.
- ACCEPTANCE TEST: project type without a registered methodology returns NOT_SUPPORTED; no tonnage or credit number is shown.
- SOURCE: E-025, E-031, E-032.

## S13 Verification-readiness evidence pack

- CUSTOMER TRIGGER: verifier, auditor or buyer requests supporting evidence.
- CURRENT MANUAL PROCESS: folder of files and spreadsheets.
- REQUIRED DATA: list of figures reported, source documents per figure, calculation logs.
- OPTIONAL DATA: prior verification reports.
- SOURCE OF DATA: user files; calculation logs from the tool.
- CALCULATION/RULE: completeness mapping between figures and evidence; evidence state per figure (SELF_REPORTED, SOURCE_ATTACHED, SYSTEM_VALIDATED, HUMAN_REVIEWED, INDEPENDENTLY_VERIFIED). Verifier requirements NOT ESTABLISHED.
- OUTPUT: evidence manifest with hashes and gaps.
- NEXT CUSTOMER ACTION: hand pack to verifier.
- WHAT SOFTWARE CAN DO: index, hash, flag missing evidence.
- WHAT SOFTWARE MUST NOT CLAIM: "audit-ready", "verified", "assured" (cf. competitor claim E-001, marketing-only).
- EXTERNAL PROFESSIONAL NEED: accredited verifier or auditor.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: evidence not matching figure, edited documents, stale files.
- ACCEPTANCE TEST: every number in a report links to an evidence item or shows MISSING; manifest hash changes if any file changes.
- SOURCE: E-001, E-009 (competitor positioning only).

## S14 BRSR/ESG applicability and data preparation

- CUSTOMER TRIGGER: listed company or value-chain partner needs BRSR data (SEBI circulars not read, E-027).
- CURRENT MANUAL PROCESS: collating from departments.
- REQUIRED DATA: entity details, indicators requested, data per indicator.
- OPTIONAL DATA: prior year submissions.
- SOURCE OF DATA: internal records; the indicator list must come from a fetched circular.
- CALCULATION/RULE: indicator mapping only. Applicability thresholds NOT ESTABLISHED. IFRS S2 effective date (annual periods from 1 January 2024) is documented at E-024; local adoption NOT ESTABLISHED.
- OUTPUT: data-preparation sheet mapped to indicators, with unknown applicability stated as such.
- NEXT CUSTOMER ACTION: confirm applicability with auditor or secretarial adviser, complete assurance if required.
- WHAT SOFTWARE CAN DO: map and collect data.
- WHAT SOFTWARE MUST NOT CLAIM: BRSR filed or compliant, IFRS S2 conformance.
- EXTERNAL PROFESSIONAL NEED: auditor or assurance provider, company secretary.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: inconsistent definitions, boundary mismatch.
- ACCEPTANCE TEST: applicability returns UNKNOWN unless a registered rule decides; no indicator appears that is not in a registered source.
- SOURCE: E-024, E-027.

## S15 Financial carbon reconciliation

- CUSTOMER TRIGGER: finance asks to tie carbon figures to cost centres, purchases or carbon-related spend.
- CURRENT MANUAL PROCESS: manual allocation spreadsheet.
- REQUIRED DATA: carbon records by period and entity, allocation basis, cost-centre list, finance totals the user supplies.
- OPTIONAL DATA: internal carbon price, credit purchase records.
- SOURCE OF DATA: tool records and user finance exports. Competitor reference: SAP Green Ledger allocation (E-015, secondary mention; page 403, UNVERIFIED).
- CALCULATION/RULE: allocation of totals by an explicit, user-chosen rule; reconciliation difference must be zero or explained (design in 08, 10, 11 files).
- OUTPUT: allocation and reconciliation report with differences listed.
- NEXT CUSTOMER ACTION: review with finance and auditor.
- WHAT SOFTWARE CAN DO: allocate, post carbon journal entries, reconcile.
- WHAT SOFTWARE MUST NOT CLAIM: financial accounting compliance, tax treatment, credit ownership, SAP compatibility.
- EXTERNAL PROFESSIONAL NEED: chartered accountant.
- STATUTORY FEE: NOT ESTABLISHED.
- LIKELY FREQUENCY: UNKNOWN.
- DATA QUALITY RISKS: rounding, double counting across periods, allocation not reconciling.
- ACCEPTANCE TEST: allocation run whose parts do not sum to the total fails with an explicit imbalance error and posts nothing.
- SOURCE: E-015.
