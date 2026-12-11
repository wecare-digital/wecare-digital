# MatterCount Scope 1, 2 and 3 workspace release

## Release slice

- Overview is the default tool at /atmos/mattercount/. Explicit legacy tool query links and the Energy-to-Cases handoff remain. Nine internal tools are detail-only, not new shop products. The tab set is three columns on narrow screens.
- In-memory organisation profile: name, reporting dates, default geography, consolidation approach, and included-entity note. Users explicitly copy compatible fields into the Scope 1/2, Scope 3 or resource register. Applying context does not rewrite existing activity rows. Scope 1/2 retains its version-1 schema; the boundary note is recorded in Scope 3, not in the old Scope 1/2 export.
- Overview presents separate last-built Scope 1, Scope 2 location, Scope 2 market and Scope 3 figures with their stated units. Editing an inventory clears its previous summary. No combined corporate total, no false zero.
- Energy calculator retains its arithmetic, input and export formats, and cloud case handoff. Advanced project details and what-if controls are collapsible. Edits invalidate stale results.
- Scope 1/2 keeps the existing reviewed-factor engine and separate location/market methods. Method and instrument details are collapsible.
- Scope 3: all 15 GHG Protocol categories, each with applicability and explanation, a maximum of 200 activity lines, evidence reference and source fields, explicit selection of a reviewed category-specific factor, exact decimal multiplication, kgCO2e-to-tCO2e conversion, factor/source/period/licence trace, category results, duplicate screening, JSON import/export, formula-guarded CSV and print. This is an activity-based screening calculator; category-specific multi-input, hybrid, spend, lifetime and financed-emissions methods are not automatically calculated. The user must supply the applicable activity quantity and document its derivation. A not-applicable decision is user-declared and needs a reason. Exclusions, unassessed categories, incomplete or inconsistent lines block a full total. Exact duplicate screening is not a complete double-counting review.
- Water/waste: browser-only activity register with separate withdrawal, discharge, consumption, reuse, generated waste and treatment activities; validates dates and units, detects exact duplicates, supports JSON roundtrip, CSV and print. It does not calculate a water balance, statutory discharge compliance or waste emissions.
- Methods page shows the real version and status of the registry, with official research links.
- No new AWS infrastructure or storage permissions. Existing authenticated energy case and scan-gated PDF workflow remains intact. New inventory and resource records are local JSON files, not private cloud snapshots; no new evidence upload workflow is enabled.

## Source gates (11 December 2026)

The production registry remains empty. Do not change its status or publish a value until factor-level source documentation, applicable geography, gas/GWP basis, activity boundary, unit and period, licence rights, and independent review are recorded.

- GHG Protocol: https://ghgprotocol.org/scope-3-calculation-guidance-2 lists the 15 categories and detailed calculation guidance. The present feature implements screening data and single-quantity factor arithmetic, not every method in that guidance.
- GHG Protocol: https://ghgprotocol.org/scope-2-guidance describes separate location and market accounting, and reports an ongoing revision process. Existing market-based instrument checks do not verify instrument quality or retirement.
- CEA: https://cea.nic.in/cdm-co2-baseline-view?lang=en&mappingId=234 lists version 22.0. Previous research in stage-b/06-factor-source.md records unresolved reuse permissions, interpreted validity window, and independent review. The grid CO2-only value cannot be silently relabelled as CO2e.
- UK DESNZ: https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026 lists 2026 factors and a July correction to the flat file. UK factors are intended for UK activity; assess each factor's geography, original workbook value, terms and applicable period before use.
- IPCC EFDB: https://www.ipcc-nggip.iges.or.jp/efdb/ explains that database material is not formally IPCC-reviewed; consult original technical references and factor-specific terms. No approval is inferred from publication alone.

New Scope 3 registry entries must use scope='3', the exact category number, an activity_type key scope3/<category>/<activity>, a supported input unit, and kgCO2e or tCO2e output. Only ACTIVE licensed non-synthetic entries are offered in production. No synthetic fixture is packaged in the production registry.

## Acceptance boundaries

The new contract tests cover all 15 category decisions, exact synthetic arithmetic, explicit zero vs UNKNOWN, licence and unit/geography/period rejection, duplicate activity, unsupported gas output, exclusion/unknown category blocking, tampered imports, large decimal values and water/waste validation. Synthetic factors are injected only into isolated tests and cannot enter production registry selection. Existing UI and cloud regression checks remain in force.

Remaining release work: independent factor approvals and genuine factor acceptance; complete Scope 1/2 boundary and method model; advanced category-specific Scope 3 methods; corporate consolidation, emissions intensity and reduction targets; cloud storage and evidence for each additional record type; product footprints, CBAM embedded emissions and BRSR mapping; document extraction, scheduled permit alerts and real customer authentication acceptance. These are not represented as shipped. The current permit tracker already provides an offline calendar export. Do not imply external review, reporting conformity or regulatory acceptance.
