# Private environmental records
Adds owner-scoped immutable snapshots for exported Scope 1/2, Scope 3, water/waste, permit and CBAM records. Existing energy cases remain unchanged.

- Sign in explicitly in Cases. Choose a valid local JSON export (up to 1 MB), enter a title, optionally prepare up to five PDF references, and save a new record or a new version of a selected record of the same type. Download the saved report JSON and import it in its original tool to edit. No automatic cloud writes.
- The server rebuilds records from the shared validated input parsers and ignores imported results. Registry-backed calculations still require approved factors; a rebuild is not verification or assurance.
- Record index keys use a separate ~record# prefix, S3 records live under the existing owner assessment prefix, attachments under the existing owner evidence prefix. Existing JWT/GetUser authentication, conditional S3 puts, content checksums, scanner-only tag updates and clean-only downloads remain enforced. No additional runtime access is required.
- PDFs are separately uploaded after the immutable reference is saved. The bytes must match the recorded SHA-256 and length. Clean scan means a malware scan found no threats; not document authenticity or approval. No automatic document extraction.
- A snapshot's reference date is preserved. Permit reminders can be regenerated in the original register and exported as calendar events. Scheduled notifications are not implemented here.
- Release tests use synthetic fixtures only. Existing authenticated browser/OTP acceptance remains a separate test.

## Release evidence - 11 December 2026

- Native CodeBuild b35748d4-9b6f-4a20-b5f7-2e6371714f32 passed record tests, TypeScript, UI regression and release contracts; package SHA-256: 205c256b55bdb2c878eb0a68c2e98b5c2e4dc60a7a11a3b4f069892f45a2be9b. The Lambda package is pinned to the source commit and immutable S3 version in the stack template. Temporary single-artifact write permission was removed after packaging.
- CloudFormation change set mattercount-records-3d348e7 completed with no replacements; Lambda code digest matches package. Existing authentication, table, bucket policies, scanner and API route remain unchanged.
- Live IAM-only synthetic acceptance: all five record kinds save and reopen; tampered Scope 3 result discarded, same-snapshot retry 200, changed content 409, cross-owner reads 404, other-owner list empty, legacy energy-case list unaffected. A wrong PDF was rejected, matching PDF upload returned 202, pending download returned 409, and clean download returned 200 with matching SHA-256. Cross-owner PDF read returned 404. A malformed CBAM fixture checksum was rejected; correct schema-aware checksum passed.
- Cleanup of the isolated synthetic acceptance fixtures was not executed because the tool safety check blocked the cleanup operation. No real customer records were used. Synthetic subjects are incompatible with the public Cognito UUID requirement. A real signed-in browser/OTP flow is not verified.
