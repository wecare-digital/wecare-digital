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

## Tested release package
- CodeBuild `2c05caff-c7b4-4b2f-b13f-50dc793af2fa`: SUCCEEDED; guided matching, corporate and document tests, factor evidence contract, record rebuilding tests, TypeScript, all 56 MatterCount UI checks and the complete repository release contract suite.
- Lambda package source `1e4e235840c60f538abd46af56b9db44c95972bd`; SHA-256 `cdae9ed387120304ec0287beb749636f8118a3299b4d1d9fa7c096125a7f1782`; encrypted immutable S3 object version `aBwkL34178Udp5o.LweiFajYUM7pJfOV`.
- The CloudFormation change set modifies only the existing function code/tags and dependent integration URI, with no replacements. Temporary build artifact write permission was removed.
- Release checks caught and were corrected for documentation punctuation, a PDF.js API option and use of the shared checkbox. No release gate was disabled.
