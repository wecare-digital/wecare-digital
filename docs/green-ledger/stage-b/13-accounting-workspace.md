# MatterCount accounting workspace, next release

## Implemented
- Explicit private snapshot preparation from Scope 1/2, Scope 3, water/waste, permits, CBAM and consolidated reports. No automatic upload. Reopening replaces the selected tool only after confirmation. Disconnect clears cloud-opened tools and dependent consolidated reports.
- Factor source readiness and publication evidence gate; zero approved production factors until actual rights and independent review are obtained.
- Reviewed-factor guided matching, duplicate market instrument checks, Scope 3 activity derivations for freight, passenger distance, treatment share, energy share and lifetime/processing electricity.
- Consolidated report from explicitly selected facility inventories, with boundary/coverage checks, separate Scope 2 methods, intensity denominator and declared reduction baseline/target. CO2-only is not represented as CO2e; unknown is not zero. JSON, CSV and browser print output; disclosure evidence notes are not a complete BRSR filing.
- Local PDF text quantity candidates, no automatic data entry, OCR or external document service. Bounded file/page/text limits, checksum and raw passage.

## Release boundaries
Production emission factors remain blocked by source rights and human review. A full GHG inventory requires appropriate factors and complete inputs. Product-footprint lifecycle and definitive-phase CBAM calculation engines, full BRSR mapping, XLSX output, scheduled notifications, scanned-document OCR, live authenticated browser acceptance, and isolated test-record cleanup are not completed by this release. Existing permit calendar exports remain available. Do not present this product as independently assured or regulator-approved.

Uses the existing MatterCount Lambda, private snapshot prefix, DynamoDB table and evidence scanning; no new always-on resources. A registry change must be packaged for both frontend and Lambda before release.
