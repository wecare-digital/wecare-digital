# Amplify Gen 3 hosting and rollback
The apex `wecare.digital` has been served by Amplify Gen 3 since 07:56 UTC 22 Dec 2026, through the front door stack `wecare-gen3-front-door-prod` (CloudFront `E3S985W8REDBY8`, origin `wecare-digital.amplify.app`, apex A and AAAA aliases in zone `Z03939753QJGZ6ZD6BXO8`). The classic Amplify app was deleted on 23 Dec 2026 and the test stack `wecare-gen3-front-door` (hostname `gen3.wecare.digital`) was removed after the cut-over proved stable. The cut-over plan, the test-host evidence and the classic rollbacks are in git history (before the commit that introduced this text).
## What exists
| Piece | Name / id | Notes |
|---|---|---|
| Gen 3 app | `wecare-digital` (us-east-1), envs `preview`, `production` | Config in `amplify.jsonc` (Node 24 build, output `out`). `production` serves the apex. `aws amplifygen3` cannot delete an environment, so `preview` stays; do not deploy to it. |
| Gen 3 variables | `aws amplifygen3 var list --app wecare-digital -e production` | `NEXT_PUBLIC_*`. `NEXT_PUBLIC_GOOGLE_BROWSER_KEY` is a secret. |
| Front door stack | `wecare-gen3-front-door-prod`, template `amplify/infra/gen3-front-door.json` | CloudFront, 6 CloudFront Functions, 2 cache policies, 1 response headers policy, 404 Lambda behind an origin group, apex Route 53 aliases. Regenerate with `python3 tools/gen3-front-door/generate.py > amplify/infra/gen3-front-door.json`. |
| Certificate | `arn:aws:acm:us-east-1:775261844268:certificate/f75d0db0-d476-443a-b787-96c4931862d2` | DNS validated, covers `wecare.digital` and `*.wecare.digital`. |
| Zone | `Z03939753QJGZ6ZD6BXO8`, DNSSEC `SIGNING` | Apex A/AAAA alias to the production front door (`d31szmma6lxrm2.cloudfront.net`). |
The front door routes `/api/*` to API Gateway `zllr9lrg7j` stage `prod` with `/api` stripped, `/r/*` to the same API with the path kept, `/auth/state` and `/auth/step` to `rcjr7v32bd`, `/get/*` to `d1kf2rchz7yras` with `/get` stripped, adds the slash redirect (`/shop` to `/shop/`, query kept), serves an HTML 404 page with status 404, and applies the `customHttp.yml` headers per path.
## Known differences
1. **CSP on API error responses.** CloudFront refuses a response-headers-policy CSP over 1783 bytes; the live CSP is longer. The two CSP headers are set by CloudFront Functions, which do not run on origin 4xx/5xx. API Gateway 4xx/5xx (`/api`, `/r`, `/auth`) carry no CSP; the other six headers are present. Page 404s are fine (the 404 Lambda sets them).
2. **POST to a page** (static HTML) returns 403 from CloudFront. No page POST exists in the site code.
3. `NEXT_PUBLIC_API_BASE` and `NEXT_PUBLIC_APP_URL` are inlined per environment at build time.
## Changing the front door
Edit `tools/gen3-front-door/generate.py` or `customHttp.yml`, regenerate the template, merge, then deploy by change set (never a direct update):
```bash
B=cdk-hnb659fds-assets-775261844268-us-east-1
aws s3 cp amplify/infra/gen3-front-door.json s3://$B/wecare-gen3-front-door/prod-template.json
aws cloudformation create-change-set --stack-name wecare-gen3-front-door-prod --change-set-name chg-$(date +%Y%m%d%H%M) \
  --template-url https://$B.s3.us-east-1.amazonaws.com/wecare-gen3-front-door/prod-template.json --capabilities CAPABILITY_IAM \
  --parameters ParameterKey=Hostname,UsePreviousValue=true ParameterKey=SiteOriginDomain,UsePreviousValue=true ParameterKey=AttachAlias,UsePreviousValue=true ParameterKey=CreateDnsRecord,UsePreviousValue=true ParameterKey=ViewerOriginRewrite,UsePreviousValue=true
aws cloudformation describe-change-set ...   # expect only function code / header changes
aws cloudformation execute-change-set ...
python3 scripts/verify_deployed_headers.py --url https://wecare.digital/
```
`ViewerOriginRewrite` is only for a test hostname (the proxy function rewrites that host's `Origin` and `Referer` to `https://wecare.digital`); keep it empty in production.
## Release automation now
Gen 3 publishes no deployment event (EventBridge has only CloudTrail-based `aws.amplifygen3` schemas), so the release automation polls, plus one log-based fast trigger.
- Fast trigger: CloudWatch Logs subscription filter `wecare-release-automation-gen3-promote` on `/aws/amplifygen3/wecare-digital/build` matches `GEN3 GATES PASSED` (last line of `scripts/gen3_build.sh`, seconds before the service promotes) and invokes the trigger Lambda; it waits for the alias to serve that deployment and releases like reconcile. CloudTrail cannot be used: Gen 3 records no event when it auto-promotes, only `CreateDeployment` at push time. Do not reword or move that line without changing the filter in `amplify/infra/release-automation.json`.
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
Promote the previous Gen 3 deployment (about a minute, rebuilds nothing). Procedure, rehearsed on 22 Dec 2026 (promote 4 s, apex served the target build 8 s after the command, 22 s with auto-promote disabled; details in `docs/runbooks/ONCALL-RELEASE-RUNBOOK.md` section 3):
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

