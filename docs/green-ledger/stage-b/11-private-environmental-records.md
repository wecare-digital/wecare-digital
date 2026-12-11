# Private environmental records
Adds owner-scoped immutable snapshots for exported Scope 1/2, Scope 3, water/waste, permit and CBAM records. Existing energy cases remain unchanged.

- Sign in explicitly in Cases. Choose a valid local JSON export (up to 1 MB), enter a title, optionally prepare up to five PDF references, and save a new record or a new version of a selected record of the same type. Download the saved report JSON and import it in its original tool to edit. No automatic cloud writes.
- The server rebuilds records from the shared validated input parsers and ignores imported results. Registry-backed calculations still require approved factors; a rebuild is not verification or assurance.
- Record index keys use a separate ~record# prefix, S3 records live under the existing owner assessment prefix, attachments under the existing owner evidence prefix. Existing JWT/GetUser authentication, conditional S3 puts, content checksums, scanner-only tag updates and clean-only downloads remain enforced. No additional runtime access is required.
- PDFs are separately uploaded after the immutable reference is saved. The bytes must match the recorded SHA-256 and length. Clean scan means a malware scan found no threats; not document authenticity or approval. No automatic document extraction.
- A snapshot's reference date is preserved. Permit reminders can be regenerated in the original register and exported as calendar events. Scheduled notifications are not implemented here.
- Release tests use synthetic fixtures only. Existing authenticated browser/OTP acceptance remains a separate test.
