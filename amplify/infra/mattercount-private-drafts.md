# MatterCount private draft storage foundation

This CloudFormation template owns the dedicated `wecare-mattercount` Lambda, on-demand DynamoDB table, runtime IAM role and log group in us-east-1. It does not own or replace the shared Get bucket or any existing API Gateway routes.

## Shared bucket contract

Use `wecare-digital-get/secure/u/mattercount/assessments/v1/`. The path follows the private upload convention used by Drop Docs, but **do not store MatterCount files in the Drop Docs prefix** or change the Drop Docs malware scanner or retention rules.

The live Get bucket policy was extended with exactly these three statement IDs. Preserve all other statements; do not deploy a replacement bucket policy. Use the account-specific ARN returned by the stack's RuntimeRoleArn output when applying the second statement.

- `MatterCountDenyCloudFrontPrivateObjects`: explicit Deny for the cloudfront.amazonaws.com service principal, s3:GetObject and s3:GetObjectVersion on arn:aws:s3:::wecare-digital-get/secure/u/mattercount/*.
- `MatterCountPrivateRuntimeOnly`: explicit Deny for all principals on s3:GetObject, s3:GetObjectVersion, s3:PutObject, s3:PutObjectTagging, and s3:PutObjectVersionTagging on arn:aws:s3:::wecare-digital-get/secure/u/mattercount/assessments/v1/* unless aws:PrincipalArn equals the dedicated runtime role ARN.
- `MatterCountConditionalWrite`: explicit Deny on s3:PutObject in the v1 prefix where s3:ObjectCreationOperation is true and s3:if-none-match is not "*".

Versioning, default encryption, HTTPS-only transport and public-access blocking remain the existing bucket settings. No folder marker or new bucket is necessary; S3 creates the visible prefix on the first saved object.

## Internal contract and release boundary

The Lambda is IAM-invocation-only and rejects HTTP-shaped events. Do not attach API Gateway, a Function URL or any customer-facing invocation permission to this implementation. The ownerSub value is an internal parameter, not an authentication credential. A reviewed customer-auth adapter must derive it from verified identity claims, enforce ownership and request limits, and not accept it from the browser.

Supported internal operations: health, saveDraft, getDraft and listDrafts. Save uses a v4 UUID case ID and snapshot ID, the existing mattercount-case/1 JSON envelope, conditional S3 writes, a SHA-256 digest and an on-demand DynamoDB index. Repeat saves with the same content are idempotent; a changed payload for an existing snapshot conflicts. The index is scoped by hashed owner, with snapshot sort keys. An interrupted save can be retried with the same IDs and content. These are **unverified drafts** only: the calculator's authoritative server recomputation, complete schema validation, malware scanning and binary evidence upload, customer authorization adapter and UI release remain separate work. Do not interpret a stored browser report as verified.

CloudFormation termination protection, DynamoDB deletion protection and point-in-time recovery are enabled; Lambda has reserved concurrency 5 and 14-day log retention. Reuse existing monitoring where possible, add focused error/throttle alarms and assess scoped S3 data-event auditing costs before customer launch.

## Acceptance evidence (11 December 2026 IST)

The stack reached CREATE_COMPLETE and the function was Active. The live template was compared with this tracked JSON template. The following IAM-invoked tests used only synthetic data: save/retrieve exact JSON and digest, list by owner, duplicate retry, conflicting write (409), different owner get (404) and list (empty), rejection of HTTP-shaped event (403), direct S3 read denied. The synthetic object version and index row were removed and their absence verified. Bucket policy read-back preserved the 21 original statements and showed all three added statements. A live CloudFront HTTP request was not exercised. No API integration, public Lambda resource policy, Function URL or frontend change was created.

The cloud-saving UI and customer-facing API are not released by this template.
