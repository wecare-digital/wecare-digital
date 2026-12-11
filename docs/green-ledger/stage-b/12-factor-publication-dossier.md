# Factor publication dossier - 11 December 2026

The registry remains empty. No person has independently signed off a new factor. Do not treat a source link, an AI-generated assessment or an owner request to implement the software as an approval.

## Updated source and rights research

- The official CEA website policy list is now reachable at https://cea.nic.in/websitePolicy?lang=en. A read-only browser inspection of its copyright policy (https://cea.nic.in/api/websitepolicy/pdf/view/en/2, browser audit https://agent.tinyfish.ai/runs/6b4a049f-f3d4-49f9-9110-5df612a87a64) indicates reproduction requires prior email permission, accurate representation and attribution; third-party material requires its own permission. Commercial reuse and the CO2 baseline database are not expressly authorised. The separate PDF retrieval through web search was unavailable; the browser inspection is not legal clearance. The earlier research in 06-factor-source.md remains the pinned value/method dossier. Obtain written permission expressly covering redistribution, commercial use and derivative calculations, then confirm the FY 2025-26 window and second-person review.
- IPCC general copyright: https://www.ipcc.ch/copyright/ allows personal non-commercial use with limits; other uses need permission unless a specific licence applies. The EFDB https://www.ipcc-nggip.iges.or.jp/efdb/ says its supporting material has not undergone formal IPCC review; inspect the original source of each candidate. Do not infer a blanket commercial redistribution licence.
- UK 2026 factors: https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026; updated 31 July 2026 for erroneous zero entries in the flat file. GOV.UK terms https://www.gov.uk/help/terms-conditions and OGL v3 https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/ provide a promising reuse route for covered Crown material, not third-party exceptions. The publisher describes applicability to UK operations. Exact workbook rows, attribution, method, gas/GWP and activity-year window still need review. No UK factor is assumed valid for India.
- US EPA 2025 hub https://www.epa.gov/climateleadership/ghg-emission-factors-hub and data licence https://edg.epa.gov/EPA_Data_License.html: EPA-produced data generally public domain subject to source exceptions. Check each underlying reference, especially IPCC GWP and other third-party data. Do not assume US factors represent India.
- Supplier / EPD and CBAM entries need product-specific and rule-specific checks.

## Release gate

For every proposed registry entry (including historical or restricted rows), a matching approvals.json entry is required, keyed by factor id and version and hashCanonical of the entire factor object. The manifest includes a distinct actual human preparer and reviewer, source artifact digest and locator, licence evidence, attribution, reviewed date, validity decision and all eight review checks. The release test checks consistency and presence, not the truth of a person's assertion or legal permission; the repository maintainer must verify the actual evidence and review before merging. Do not add fictitious approvals. Do not put unlicensed factor values in the public repository even as inactive entries.

When factors are activated, rebuild the browser and the pinned Lambda package from the same registry. Repeat actual-factor acceptance with a known reference calculation. Never present CO2-only as CO2e or project margins as gross Scope 2.

## Draft permission request (not sent)

Subject: Permission to reuse CEA CO2 Baseline Database for environmental accounting software

WECARE.DIGITAL requests written clarification whether we may include the grid-average emission rate and required source attribution from the CEA CO2 Baseline Database in our public, commercial-capable MatterCount software, distribute the factor metadata and calculated outputs, and use it in derivative unit conversions and corporate Scope 2 location-based CO2 estimates. Please specify any licence, attribution, third-party restrictions and whether the stated fiscal year is the intended activity-data validity period. We will preserve source version, gas basis and methodology, and will not imply CEA endorsement. Please also identify the appropriate contact for formal permission if necessary.

This request has not been sent. Send from an authorised company mailbox to the verified designated CEA contact; retain the actual response for review.
