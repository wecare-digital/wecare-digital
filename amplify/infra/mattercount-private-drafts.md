# MatterCount private cloud cases

## Deployment ownership

The us-east-1 `wecare-mattercount` stack owns the dedicated Lambda, on-demand DynamoDB index, runtime IAM role, log group, customer JWT authorizer, integration and POST /mattercount/v1 route on the existing HTTP API. It does not own the shared API, stage, Get bucket, or customer/staff pools. The staff authorizer and existing customer authentication remain unchanged.

The function is Node.js 24 arm64 (512 MB, 20 s timeout, reserved concurrency 5); logs expire after 14 days. Table encryption, point-in-time recovery, deletion protection and Retain policies are enabled. The template's historical description is retained from the original stack; its resources are the current deployed contract.

## Shared bucket and scanning contract

Use the existing versioned, encrypted, public-access-blocked `wecare-digital-get` bucket:
- `secure/u/mattercount/assessments/v1/{hashed-owner}/{case-uuid}/versions/{snapshot-uuid}.json`
- `secure/u/mattercount/evidence/v1/{hashed-owner}/{case-uuid}/{snapshot-uuid}/{hashed-evidence-id}.pdf`

The owner hash is derived from the validated customer Cognito subject. Do not use the Drop Docs folder for MatterCount data. No folder marker or new bucket is needed.

`mattercount-bucket-policy-statements.json` records the ten live MatterCount-specific Deny statements. **Merge these statements by Sid into the existing policy; never replace the shared policy with this fragment.** Preserve all unrelated statements. CloudFront cannot read any MatterCount object. The AWS Backup service role is included only in the assessment-read exception; assessment writes remain runtime-only and malware-scanning evidence protections remain unchanged. The runtime can only write conditionally, cannot forge scan tags, and cannot retrieve a PDF without the clean GuardDuty tag. Only the existing scanner role can change its scan tags; the scanner is allowed to read evidence for inspection.

The existing `wecare-f003-drop-docs-malware` stack was updated in place to scan the MatterCount evidence prefix as well as its original Drop Docs prefix. No plan replacement, no separate scanner or new bucket.

## Customer contract

All six operations use POST /api/mattercount/v1 with a customer access token. The API checks the customer JWT issuer, app client, and required scope. Lambda also checks the exact route, access-token claims and live Cognito GetUser result before deriving the owner; a request-supplied owner is never trusted. The internal synthetic acceptance namespace cannot represent a customer UUID.

- saveDraft: validates a mattercount-case/1 file, recomputes each energy estimate with the shared engine, verifies the input hash, replaces submitted results, writes an immutable snapshot, and returns its summary. Case and snapshot IDs are client-generated UUIDv4s; identical retries succeed and conflicting writes return 409.
- listDrafts / getDraft: owner-scoped index query (20 items per page) and integrity-checked read.
- uploadEvidence: PDF only, up to 1 MB, matching a saved evidence reference's exact size and SHA-256.
- evidenceStatus / downloadEvidence: pending or blocked files cannot be downloaded; a clean download is checksum-verified.

Case JSON is capped at 2 MB and calculation work is bounded. All snapshots remain estimates, not independently reviewed reports; evidence notes and confirmation states remain customer assertions. No public links or document extraction are enabled.

The Cases workspace keeps offline calculator and local file workflows available. Cloud actions require explicit connection after existing customer sign-in. Save a local version before storing a snapshot. PDF upload is a separate explicit action. Disconnect/account change clears private cloud data from the tab. Download the local case before leaving if edits must be retained. Public UI uses shared controls.

## Package provenance

Source: `amplify/functions/core/mattercount/index.mjs`, commit `697ab4cc59d613c4080de3b03138621bc0a69b02`. Package the exact 18 source blobs at that commit with esbuild 0.28.2 (node24 ESM; external AWS SDK packages). Do not reimplement the energy engine. Native CodeBuild project `wecare-mattercount-release-20261211`, build `fef31691-a3e4-4759-96a8-451046b0bb49`, succeeded with pinned blob verification. Artifact is the versioned S3 object referenced in the CloudFormation template. ZIP SHA-256: `79f3c7e9606f965e5d06ba1271da0a688a3c1ef01acfec1e1219e4ad8ad1841f`. Lambda code digest matched the package. Do not pass binary ZIP bytes through a text-only connector.

## Acceptance evidence (11 December 2026 IST)

Both CloudFormation stack updates completed. The existing malware plan is ACTIVE with both prefixes. All 24 pre-existing shared-bucket statements were preserved when adding six evidence protections (30 total). The native build and live Lambda health checks passed. Live synthetic tests checked shared-engine recalculation (INR 200,000 annual saving fixture), manipulated result replacement, altered hash rejection, save/list/reopen, same-ID retry, conflicting write rejection, and cross-owner denial. A 609-byte synthetic PDF uploaded successfully, was denied before clearance, became CLEAN, then downloaded with the original hash. Both synthetic S3 versions and index rows were removed and absence verified.

HTTP smoke build `54355844-2004-483a-84b5-608d7c71dcc1` succeeded: absent and invalid bearer tokens returned 401 on both the existing direct HTTP API and website /api route. A real customer WhatsApp-OTP browser session was not exercised. Do not treat this as a full positive-path sign-in acceptance test. A route-specific throttle update was rejected due to an unrelated stale ANY /mcp stage setting; the existing stage settings were not changed. Lambda reserved concurrency still limits this runtime.

Frontend publication follows the existing GitHub Verify and Amplify release pipeline. The source contract check `scripts/check_mattercount_cloud.mjs` is included in its release runner.

## Immutable live alias release
The customer integration uses the stack-managed `live` alias. `LiveVersion` publishes the immutable code digest already deployed. A subsequent release must update the version-pinned S3 code artifact and `LiveVersion.Properties.CodeSha256` together; for configuration-only releases use a new version logical ID or change its Description to publish a fresh version. Review the change set and keep prior published versions for rollback. The original unqualified route permission is retained for rollback only; the public route remains JWT-protected and the alias permission is restricted to the exact same stage, verb and path. No storage, runtime role, customer pool or scanner changes are included.

## Packaging project retired (23 December 2026)
The one-off CodeBuild project `wecare-mattercount-release-20261211`, its role and its empty log group were deleted (owner decision; nothing started it after 11 December). They were never part of stack `wecare-mattercount`, which is unchanged. The project definition, buildspec and the 18-blob pinned manifest are kept in `amplify/infra/mattercount-release-buildspec.json`. The released artifact stays in S3 as referenced by the stack.
