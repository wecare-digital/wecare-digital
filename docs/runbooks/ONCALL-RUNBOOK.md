# On-call runbook (AWS account 775261844268, us-east-1 only)

## Release path
GitHub `wecare.digital` -> Amplify Gen 3 app `wecare-digital`, environment `production` (deploy on push; the apex has been served by Gen 3 since 07:56 UTC 22 Dec 2026) -> `wecare-release-automation-trigger` (reconcile every 15 minutes reads the Gen 3 production deployments; the classic app d22dm4b0jn71jw still emits events until it is retired after 29 Dec) -> CodeBuild `wecare-release-automation` (builds carry `RELEASE_SHA`; coverage is exact-SHA only). Max 3 automatic attempts per failure fingerprint; a new SHA or UTC midnight never resets the budget. Clear an exhausted budget only by a reviewed manual delete of its RetryLedger item.
Emergency stop: disable EventBridge rules `wecare-release-automation-amplify` (classic events, until retired), `-daily`, `-reconcile`. Re-enable after the cause is fixed.
Deploy of the release stack itself: create a change set from `amplify/infra/release-automation.json`, review that it only changes intended resources, then execute.

## Rollback
Lambda: repoint alias `live` to the previous published version. Frontend: promote the previous good Gen 3 deployment, see `ONCALL-RELEASE-RUNBOOK.md` section 3 (about a minute, rebuilds nothing). Stack: re-apply the previous template through a change set.

## Alarms
- `wecare-inbound-dlq-depth`: a message is parked on purpose (for example IdentityConflict after a customer number change). Review the contact mapping, then replay once or discard. Never purge or bulk redrive. Retention is 14 days.
- Daily QA: CodeBuild `wecare-cloud-qa`, scheduled 09:00 IST. CloudFormation reports its schedule as DELETED; this is a known false positive (PROTECTED_EXCEPTION). Verify with `scheduler get-schedule`.

## Catalogue artwork
Artwork lives in the versioned bucket `wecare-digital-get` under `secure/d/public/catalog-deploy/catalog/products/`. If `/api/catalog-media/<file>` returns 404 and the S3 key shows a delete marker as latest, remove that delete marker version to restore the object. Superseded files (sehat, vayulok, puja-guidance, diy-puja-kit) are deleted on purpose.

## Retired routes
Retired paths return 404 with a trailing slash. Slashless variants return 301 then 404 because the hosting layer adds the slash before Amplify custom rules run; Amplify rules cannot change this (tested 18 Dec 2026). Accepted exception unless the hosting layer changes.

## Retired services
ESG pilot (stack `wecare-esg-materiality`) was retired 18 Dec 2026. Source is in git history before the retirement commit; the Lambda code zip is in the CDK assets bucket under `esg/lambda/`.
