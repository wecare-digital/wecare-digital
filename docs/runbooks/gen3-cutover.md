# Amplify Gen 3 cut-over and rollback

Status 22 Dec 2026 (end of day): **the apex `wecare.digital` has been served by Amplify Gen 3 since 07:56 UTC 22 Dec 2026**, through the front door stack `wecare-gen3-front-door-prod` (CloudFront `E3S985W8REDBY8`, origin `wecare-digital.amplify.app`, apex A and AAAA aliases in zone `Z03939753QJGZ6ZD6BXO8`). Gen 3 `production` has 14+ SUCCEEDED deployments, deploy on push is on (`SourceConfig.GitSource` branch `wecare.digital`, trigger `PUSH`, auto-promote on, `ALL_AT_ONCE`), and release automation reads Gen 3 (#3981, #3988). The classic app `d22dm4b0jn71jw` was deleted on 23 Dec 2026; rollback is Gen 3 `aws amplifygen3 deployment promote` (see `ONCALL-RELEASE-RUNBOOK.md` section 3). The temporary `wecare-gen3-compatibility` app is gone. `gen3.wecare.digital` (stack `wecare-gen3-front-door`) still exists as a test hostname.
The sections "Before the cut-over day" and "Cut-over" are the plan that was executed; keep them as history. The current procedures are "Release automation now" and "Rollback" (Gen 3 only). Everything below that names the classic app is history: it was deleted on 23 Dec 2026.
## What exists

| Piece | Name / id | Notes |
|---|---|---|
| Gen 3 app | `wecare-digital` (us-east-1), envs `preview`, `production` | Config in `amplify.jsonc` (Node 24 build, output `out`). `production` serves the apex (14+ deployments since 22 Dec). |
| Gen 3 preview | `https://preview-7dgj--wecare-digital.amplify.app` | Built with `NEXT_PUBLIC_API_BASE=https://gen3.wecare.digital/api`. |
| Gen 3 variables | `aws amplifygen3 var list --app wecare-digital -e production` | All `NEXT_PUBLIC_*` copied from the classic branch. `NEXT_PUBLIC_GOOGLE_BROWSER_KEY` is a secret. `preview` points at `gen3.wecare.digital`, `production` at `wecare.digital`. The classic branch's `WECARE_GITHUB_ACTIONS_READ_TOKEN` was not copied. |
| Front door stack | `wecare-gen3-front-door`, template `amplify/infra/gen3-front-door.json` | CloudFront, 6 CloudFront Functions, 2 cache policies, 1 response headers policy, 404 Lambda behind an origin group, Route 53 alias for the test hostname. PriceClass_200. Regenerate with `python3 tools/gen3-front-door/generate.py > amplify/infra/gen3-front-door.json`. |
| Certificate | `arn:aws:acm:us-east-1:775261844268:certificate/f75d0db0-d476-443a-b787-96c4931862d2` | Existing, DNS validated, covers `wecare.digital` and `*.wecare.digital`. Used by classic and by the front door. No new certificate. |
| Zone | `Z03939753QJGZ6ZD6BXO8`, DNSSEC `SIGNING` | Apex A/AAAA are alias records (no TTL, Route 53 uses 60 s for alias answers) to the production front door (`d31szmma6lxrm2.cloudfront.net`, `E3S985W8REDBY8`) since the cut-over. |

What the front door reproduces from classic: `/api/*` to API Gateway `zllr9lrg7j` stage `prod` with `/api` stripped, `/r/*` to the same API with the path kept, `/auth/state` and `/auth/step` to `rcjr7v32bd`, `/get/*` to `d1kf2rchz7yras` with `/get` stripped, the four dastavez 301s, the slash redirect (`/shop` to `/shop/`, query kept), an HTML 404 page with status 404, and the `customHttp.yml` headers per path. `tools/gen3-front-door/test_generate.py` runs the CloudFront Function code under node against these rules.

## Known differences from classic (decide before cut-over)

1. **CSP on API error responses.** CloudFront refuses a response-headers-policy CSP over 1783 bytes; the live CSP is 1846. The two CSP headers are therefore set by CloudFront Functions, and CloudFront does not run viewer-response functions on origin 4xx/5xx. API Gateway 4xx/5xx (`/api`, `/r`, `/auth`) carry no CSP or CSP-Report-Only; the other six headers are present. Page 404s are fine (the 404 Lambda sets them). Quota increase requested: Service Quotas `L-E9944CCE` to 4000, support case `179791433200614`. When approved, put `Content-Security-Policy` into `SecurityHeaders` in `tools/gen3-front-door/generate.py` (`rhp()`), keep the variants in the function, regenerate, update the stack.
2. **POST to a page** (static HTML) returns 403 from CloudFront; classic answers 200. The origin group needed for the HTML 404 allows GET, HEAD and OPTIONS only. No page POST exists in the site code.
3. **API CORS**: API Gateway allows only `https://wecare.digital`. Same-origin calls are unaffected. Only relevant to the test host, which presents `Origin: https://wecare.digital` to the API (see below).
4. Gen 3 production build must be a separate `deploy -e production` because `NEXT_PUBLIC_API_BASE` and `NEXT_PUBLIC_APP_URL` are inlined per environment.

Test-hostname only: stack parameter `ViewerOriginRewrite=https://wecare.digital` makes the proxy function rewrite `Origin: https://gen3.wecare.digital` (and a `Referer` on that host) to the production origin, because `website-auth`, `customer-web-auth` and others accept only `https://wecare.digital`. No Lambda was changed. At cut-over the parameter is empty.

## Evidence on the test hostname (22 Dec 2026)

- `python3 tools/gen3-front-door/compare_hosts.py https://wecare.digital https://gen3.wecare.digital`: 37 of 40 identical. The three differences: API 404 and `/auth/step` GET 404 lack the CSP pair (item 1), and one content-hashed vendor CSS file that exists only in the live build.
- `python3 scripts/verify_deployed_headers.py --url https://gen3.wecare.digital/`: PASS.
- `/api` GET (1.35 MB blog list, identical md5), POST (404 JSON, 401 `VERIFICATION_REQUIRED`), `/auth/state` 200 with a host-only `__Host-wecare-connect` cookie, `/auth/step` 400 `invalid_request`, `/r/*` 302, `/get/o/...` 200 and 206, all identical to the apex.
- `node tools/gen3-front-door/verify_signin_wiring.mjs` (customer cookie and staff Cognito, synthetic credentials): ok.
- `scripts/verify_public_browser.mjs` (chromium, 371 viewport results): the same 113 results fail on the apex and on the test host, plus one flaky `/anew/` result on each side (timing assertion). Nothing is specific to the front door.
- `scripts/verify_checkout_fixture.mjs` with `PUBLIC_QA_FRONT_DOOR_ORIGIN=https://gen3.wecare.digital/`: chromium and firefox pass (69 scenes, synthetic only). WebKit fails identically on the apex ("download" event in the 390 px profile scene), so it is not a front-door effect.
- Rollback rehearsal on the test host: origin flipped to classic in 66 s (`UPDATE_COMPLETE`), the test host then served the classic build id, and the flip back took 98 s.
- Not exercised: a real Razorpay payment (would create a real order), a real OTP (would message a real customer), a real staff login (no credentials).

## Before the cut-over day

1. Merge the PR containing this runbook. Confirm the two latest release-automation builds succeeded (staging runs there since #3971).
2. Deploy the production Gen 3 environment from a clean checkout of the exact production SHA. This is the only `-e production` deploy and it does not touch DNS:
   ```bash
   git fetch origin '+refs/heads/wecare.digital:refs/remotes/origin/wecare.digital'
   git worktree add --detach /tmp/gen3-prod origin/wecare.digital && cd /tmp/gen3-prod
   aws amplifygen3 deploy --app wecare-digital -e production --logs
   aws amplifygen3 env get --app wecare-digital --env production    # note the leader host, expected wecare-digital.amplify.app
   ```
   The build fetches the blog list from `https://wecare.digital/api`, so classic must be serving the apex. Build time is about 4 minutes.
3. Pre-stage the production front door without the alias (it is reachable on its `*.cloudfront.net` name only):
   ```bash
   B=cdk-hnb659fds-assets-775261844268-us-east-1
   aws s3 cp amplify/infra/gen3-front-door.json s3://$B/wecare-gen3-front-door/prod-template.json
   aws cloudformation create-stack --stack-name wecare-gen3-front-door-prod --region us-east-1 \
     --template-url https://$B.s3.us-east-1.amazonaws.com/wecare-gen3-front-door/prod-template.json \
     --capabilities CAPABILITY_IAM \
     --parameters ParameterKey=Hostname,ParameterValue=wecare.digital \
                  ParameterKey=SiteOriginDomain,ParameterValue=wecare-digital.amplify.app \
                  ParameterKey=AttachAlias,ParameterValue=false ParameterKey=CreateDnsRecord,ParameterValue=false \
                  ParameterKey=ViewerOriginRewrite,ParameterValue=
   ```
   (This exact create worked on 22 Dec with the preview origin, then was deleted.) Then
   `python3 tools/gen3-front-door/compare_hosts.py https://wecare.digital https://<DistributionDomain>`.
4. Back up the current classic domain settings: `aws amplify get-domain-association --app-id d22dm4b0jn71jw --domain-name wecare.digital > domain.json`, and the apex records: `aws route53 list-resource-record-sets --hosted-zone-id Z03939753QJGZ6ZD6BXO8`. Upload both under `s3://wecare-digital-get/secure/d/internal/operations/gen3-cutover/` (object puts only; never change that bucket's policy or lifecycle).
5. Pick a low-traffic window, tell the owner, and make sure nobody merges to `wecare.digital` during it (a classic build and release run would start).

## Cut-over

The apex alias is held by the classic app's CloudFront distribution in an AWS-managed account, so it cannot be on two distributions. `aws cloudfront list-conflicting-aliases --distribution-id <ours> --alias wecare.digital` shows that conflict today. The apex is down from step 1 until step 3 completes. Plan for 10 to 15 minutes; the CloudFront update measured 66 to 98 s, the time Amplify needs to release the alias is not measured.

1. `aws amplify delete-domain-association --app-id d22dm4b0jn71jw --domain-name wecare.digital` (classic keeps building and serving at `https://wecare-digital.d22dm4b0jn71jw.amplifyapp.com`).
2. Poll until no conflict remains:
   `until [ "$(aws cloudfront list-conflicting-aliases --distribution-id <prod dist id> --alias wecare.digital --query ConflictingAliasesList.Quantity --output text)" = 0 ]; do sleep 10; done`
3. Attach the alias: `aws cloudformation update-stack --stack-name wecare-gen3-front-door-prod --use-previous-template --capabilities CAPABILITY_IAM --parameters ParameterKey=AttachAlias,ParameterValue=true ParameterKey=Hostname,UsePreviousValue=true ParameterKey=SiteOriginDomain,UsePreviousValue=true ParameterKey=CreateDnsRecord,UsePreviousValue=true ParameterKey=ViewerOriginRewrite,UsePreviousValue=true` and wait for `UPDATE_COMPLETE`.
4. Point DNS at it (same hosted zone, same alias type, so DNSSEC needs no change: Route 53 signs the new records itself and the DS record at the registrar is untouched):
   ```bash
   cat > /tmp/apex.json <<E
   {"Changes":[
    {"Action":"UPSERT","ResourceRecordSet":{"Name":"wecare.digital.","Type":"A","AliasTarget":{"HostedZoneId":"Z2FDTNDATAQYW2","DNSName":"<DistributionDomain>.","EvaluateTargetHealth":false}}},
    {"Action":"UPSERT","ResourceRecordSet":{"Name":"wecare.digital.","Type":"AAAA","AliasTarget":{"HostedZoneId":"Z2FDTNDATAQYW2","DNSName":"<DistributionDomain>.","EvaluateTargetHealth":false}}}]}
   E
   aws route53 change-resource-record-sets --hosted-zone-id Z03939753QJGZ6ZD6BXO8 --change-batch file:///tmp/apex.json
   ```
   Alias answers carry a 60 s TTL; resolvers hold the old answer for at most that long. Leave MX, TXT, `www` and every other record alone.
5. Verify (about 5 minutes):
   ```bash
   python3 scripts/verify_deployed_headers.py --url https://wecare.digital/
   curl -sI https://wecare.digital/ | head -20 ; curl -s https://wecare.digital/api/seo-tools/blog-public | md5
   node tools/gen3-front-door/verify_signin_wiring.mjs   # QA_BASE defaults to the test host; set QA_BASE=https://wecare.digital/
   PUBLIC_QA_BASE=https://wecare.digital/ node scripts/verify_public_browser.mjs
   ```
   Then one owner-run real payment in Razorpay live mode with a small amount and one staff sign-in; nothing automated can do these safely.
6. Turn on deploy-on-push for Gen 3 only after step 5 and after the release rewiring below:
   `aws amplifygen3 app edit --app wecare-digital --git https://github.com/wecare-digital/wecare-digital --git-branch wecare.digital`, then `aws amplifygen3 env get --app wecare-digital --env production`.

## Release automation now
Gen 3 publishes no deployment event (EventBridge has only CloudTrail-based `aws.amplifygen3` schemas), so the release automation polls.
- `wecare-release-automation-trigger` reconcile (rule `wecare-release-automation-reconcile`, every 15 minutes) reads `ListDeploymentsForEnvironment`, `GetAlias` and `GetDeployment` on `wecare-digital`/`production`. It releases the newest SUCCEEDED deployment's commit only while the `production` alias routes 100% to a SUCCEEDED deployment of that exact commit from this repository (#3981, #3988). One claim per deployment id. The same run emails once per FAILED deployment.
- `scripts/require_release_ci.py` and the release build run the same alias gate; `scripts/release_exact_commit.py` and `scripts/commerce_release_audit.py` read Gen 3 as well. Cloud QA pins the Gen 3 production commit (`tools/cloud-qa/run.sh`).
- The classic rule `wecare-release-automation-amplify`, the classic `build-evidence.json` lookup in Cloud QA and the QA role's classic `amplify:ListJobs` were removed from the templates when the classic app was deleted on 23 Dec 2026. Cloud QA reads the build id from the Gen 3 deployment URL. The out-of-template rule `wecare-amplify-build-failed` still has to be removed by hand (`aws events remove-targets`, then `delete-rule`).
## Watch for 24 hours

- Distribution `5xx` and `4xx` rate (`AWS/CloudFront`, region us-east-1, dimension `DistributionId`), `OriginLatency` for the `/api` behaviours.
- Existing alarms stay as they are: payment, invoice, order, vault, DLQ, backup, API 5xx, WhatsApp, CloudFormation.
- Razorpay webhooks and WhatsApp callbacks if their configured URL is `https://wecare.digital/api/...`: they now pass through the front door (POST, all headers except Host are forwarded, no caching).
- `__Host-wecare-connect` cookie issuance and OTP success rate; Cognito sign-in errors.
- `wecare-release-automation` builds (must stay green), `wecare-gen3-front-door-prod-not-found` Lambda errors, Gen 3 deployment status.
- Google Maps on `/atmos/nano-climate/` (the key is baked at build; the referrer restriction must include `wecare.digital`).

## Rollback
**C. Promote the previous Gen 3 deployment (first move, about a minute, rebuilds nothing).** Procedure, rehearsed on 22 Dec 2026 (promote 4 s, apex served the target build 8 s after the command, 22 s with auto-promote disabled; details in `docs/runbooks/ONCALL-RELEASE-RUNBOOK.md` section 3):
```bash
export CI=true
aws amplifygen3 deployment list --app wecare-digital --env production --output json    # pick the target; `Active: true` marks the serving one
aws amplifygen3 env edit --app wecare-digital --env production --auto-promote disable
aws amplifygen3 deployment promote --app wecare-digital --env production --id <target>
curl -s https://wecare.digital/ | grep -o '"buildId":"[^"]*"'                          # equals the buildId at https://<target>--wecare-digital.amplify.app/
# to undo: promote the original id again, then
aws amplifygen3 env edit --app wecare-digital --env production --auto-promote enable
aws amplifygen3 env get --app wecare-digital --env production --output json            # ActiveDeployment is the id you expect
```
While auto-promote is disabled, merges are built but not live and the release automation refuses to release (alias gate). Re-enable it as soon as the revert PR has deployed. A deployment shown as `EXPIRED` cannot be promoted: revert through a PR instead.
**A. Serve classic through the same front door. No longer possible: the classic app was deleted on 23 Dec 2026 and the front door stack parameter `SiteOriginDomain` accepts only Gen 3 hosts.** Historical record of the procedure:
```bash
aws cloudformation update-stack --stack-name wecare-gen3-front-door-prod --use-previous-template --capabilities CAPABILITY_IAM \
  --parameters ParameterKey=SiteOriginDomain,ParameterValue=wecare-digital.d22dm4b0jn71jw.amplifyapp.com \
               ParameterKey=Hostname,UsePreviousValue=true ParameterKey=AttachAlias,UsePreviousValue=true \
               ParameterKey=CreateDnsRecord,UsePreviousValue=true ParameterKey=ViewerOriginRewrite,UsePreviousValue=true
aws cloudformation wait stack-update-complete --stack-name wecare-gen3-front-door-prod
```
Check `curl -s https://wecare.digital/ | grep -o 'buildId":"[^"]*'` equals the classic build id. Flip back with the Gen 3 host `wecare-digital.amplify.app`.
**B. Give the apex back to classic Amplify. No longer possible (classic deleted 23 Dec 2026).** Historical record: Use only if the front door itself is the problem, and only before classic is retired. Steps: (1) `update-stack ... AttachAlias=false`; (2) `aws amplify create-domain-association --app-id d22dm4b0jn71jw --domain-name wecare.digital --sub-domain-settings prefix=,branchName=wecare.digital --certificate-settings type=CUSTOM,customCertificateArn=arn:aws:acm:us-east-1:775261844268:certificate/f75d0db0-d476-443a-b787-96c4931862d2`; (3) poll `get-domain-association` until `AVAILABLE` (time not measured); (4) UPSERT apex A and AAAA aliases to the distribution Amplify reports, hosted zone id `Z2FDTNDATAQYW2`. B costs an outage of its own.
## Classic retirement checklist (history: classic deleted 23 Dec 2026)
The owner deleted the classic app on 23 Dec 2026 (step 6, ahead of the original plan). The code change for step 3 removed every classic read (release trigger and rule, Cloud QA lookup, `amplify.yml`, `check_amplify_revision.py`). Still open by hand: step 4 (rule `wecare-amplify-build-failed` and any alarms or dashboards naming the classic app) and step 5.
1. Confirm 7 clean days: Gen 3 deployments all SUCCEEDED, `wecare-release-automation` builds green, Cloud QA green with `QA_EVIDENCE` lines.
2. Move the private build evidence into the Gen 3 build (`amplify.jsonc`/build gates), or accept the Gen 3 URL fallback in Cloud QA (`QA_EVIDENCE_MISSING`).
3. PR: remove classic reads. `amplify/infra/release-automation-trigger.py` (`latest_classic_job`, `classic_job_commit`, the `amplify` client) and `release-automation.json` (classic `amplify:*` grants, rule `wecare-release-automation-amplify`); `tools/cloud-qa/run.sh` and `tools/cloud-qa/cloudformation.json` (classic `ClassicBranchJobsUntilRetirement` statement and the `aws amplify list-jobs` evidence lookup); `scripts/check_amplify_revision.py` and `amplify.yml` if they still assume `AWS_COMMIT_ID`/`AWS_JOB_ID`. Change sets by hand for each stack (describe, check only intended changes, execute).
4. Only now, by hand, remove the target of the still ENABLED rule `wecare-amplify-build-failed` (`aws events remove-targets`) and delete the rule. It is in no template. Then delete the CloudWatch alarms or dashboards that name the classic app.
5. Take the test hostname down: stack `wecare-gen3-front-door` and the `gen3.wecare.digital` records (after Rollback A is no longer needed).
6. Disconnect Git from the classic app, wait one day, then `aws amplify delete-app --app-id d22dm4b0jn71jw` (no domain association remains; the branch URL stops serving). Irreversible.
