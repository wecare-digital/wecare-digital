# Emission factor pilot for independent review

## Candidate

Use the 2026 UK Department for Energy Security and Net Zero company reporting factor for direct combustion of natural gas in UK operations. The revised flat workbook entry is `1_100_1004_6_1`, Factors by Category row 83, column J. Its value is `0.18231 kg CO2e/kWh (Gross CV)`. Use the reported aggregate CO2e value. The workbook also lists gas components, which must stay out of the aggregate calculation.

The publisher limits applicability to 2026 UK activities. This candidate covers direct stationary combustion using gross calorific value. It excludes purchased electricity, upstream fuel emissions, net-CV quantities, and sites outside the UK. The [methodology paper](https://assets.publishing.service.gov.uk/media/6a2940543b15d05a7ce3202e/2026-GHG-conversion-factors-methodology-report.pdf) explains the natural-gas gross CV default and the basis for the greenhouse gas conversions.

The [publication](https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026) states the Open Government Licence v3.0 applies except where otherwise specified. A reviewer must confirm that the particular workbook row is covered, check any third-party exception and record the attribution for distribution. Attribute the candidate to the Department for Energy Security and Net Zero, _Greenhouse gas reporting conversion factors 2026_. [Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/)

The [revised workbook](https://assets.publishing.service.gov.uk/media/6a6c9748862aaf18d9c62ac9/ghg-conversion-factors-2026-flat-format-revised.xlsx) retrieved for this proposal had SHA-256 `a9a455ab396dae226d510c7be6233748416d490c41a5d20f3dc7a0c45feecd5e`.

## Acceptance before activation

- Have the reviewer confirm the entry, geography and reporting dates, GWP basis, licence, and attribution. Record reviewer and review date in the versioned registry.
- Compare a UK 2026 example of 1,000 kWh gross with 182.31 kg CO2e (0.18231 t CO2e). Net CV, missing basis, other geographies and periods outside 2026 must stay unknown for this factor. Confirm that the activity form and engine can distinguish gross from net quantities before enabling the factor.
- Keep Scope 2 location-based and market-based totals separate and unchanged by the Scope 1 pilot. Verify that all three Scope 1 and 2 outputs agree between the browser and server for the same input and registry version.

This proposal is pending review. The production registry contains no entry from the pilot.
