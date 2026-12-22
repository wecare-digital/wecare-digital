# Amplify Gen 3 cut-over and rollback

Status 22 Dec 2026: Gen 3 site and front door are built and verified on the test hostname `gen3.wecare.digital`.
Production `wecare.digital` still runs on classic Amplify Hosting (app `d22dm4b0jn71jw`, branch `wecare.digital`).
Nothing in this runbook has been run against the apex.

## What exists

| Piece | Name / id | Notes |
|---|---|---|
| Gen 3 app | `wecare-digital` (us-east-1), envs `preview`, `production` | Config in `amplify.jsonc` (Node 24 build, output `out`, four dastavez 301 routes). `production` has never been deployed. |
| Gen 3 preview | `https://preview-7dgj--wecare-digital.amplify.app` | Built with `NEXT_PUBLIC_API_BASE=https://gen3.wecare.digital/api`. |
| Gen 3 variables | `aws amplifygen3 var list --app wecare-digital -e production` | All `NEXT_PUBLIC_*` copied from the classic branch. `NEXT_PUBLIC_GOOGLE_BROWSER_KEY` is a secret. `preview` points at `gen3.wecare.digital`, `production` at `wecare.digital`. The classic branch's `WECARE_GITHUB_ACTIONS_READ_TOKEN` was not copied. |
| Front door stack | `wecare-gen3-front-door`, template `amplify/infra/gen3-front-door.json` | CloudFront, 6 CloudFront Functions, 2 cache policies, 1 response headers policy, 404 Lambda behind an origin group, Route 53 alias for the test hostname. PriceClass_200. Regenerate with `python3 tools/gen3-front-door/generate.py > amplify/infra/gen3-front-door.json`. |
| Certificate | `arn:aws:acm:us-east-1:775261844268:certificate/f75d0db0-d476-443a-b787-96c4931862d2` | Existing, DNS validated, covers `wecare.digital` and `*.wecare.digital`. Used by classic and by the front door. No new certificate. |
| Zone | `Z03939753QJGZ6ZD6BXO8`, DNSSEC `SIGNING` | Apex A/AAAA are alias records (no TTL, Route 53 uses 60 s for alias answers) to `d2av2go6w170k.cloudfront.net` (classic). |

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

## Release automation after the cut-over

Gen 3 publishes no deployment event. EventBridge has only CloudTrail-based `aws.amplifygen3` schemas, nothing like `Amplify Deployment Status Change` (checked in the `aws.events` schema registry). So `wecare-release-automation-amplify` and `wecare-amplify-build-failed` keep matching only the classic app.

- **Keep classic as the trigger during the soak (recommended, no change needed).** Do not disconnect Git from `d22dm4b0jn71jw`. It still builds every commit on `wecare.digital` and emits the events, so both rules, the trigger Lambda, `check_amplify` and `verify_live_frontend` keep working. Costs classic build minutes. Gap: backend release is gated on the classic build and on `https://wecare.digital/` answering HTML, not on the Gen 3 deployment of the same commit.
- **Close that gap before removing classic.** `amplifygen3` has `ListDeploymentsForEnvironment` and `GetDeployment` (boto3 service `amplifygen3`). Change `latest_successful_job()`/`job_commit()` in `amplify/infra/release-automation-trigger.py`, and `check_amplify()`/`check_live_commit()` in `scripts/require_release_ci.py` and `scripts/auto_release.py`, to read the production environment's newest successful deployment and its commit; give `ReleaseRole` and `TriggerRole` the matching `amplifygen3:Get*`/`List*` on the app; drive the trigger from the existing `ReconcileRule` (every 15 minutes) instead of the rule. Replace `wecare-amplify-build-failed` with a check in the same reconcile that emails `wecare-alarm-notifications` when the newest deployment is `FAILED`. Ship it as its own PR with the dedup tests extended, and execute the stack change set by hand like #3955.
- Do not delete `wecare-release-automation-amplify` or `wecare-amplify-build-failed` until that PR is live.

## Watch for 24 hours

- Distribution `5xx` and `4xx` rate (`AWS/CloudFront`, region us-east-1, dimension `DistributionId`), `OriginLatency` for the `/api` behaviours.
- Existing alarms stay as they are: payment, invoice, order, vault, DLQ, backup, API 5xx, WhatsApp, CloudFormation.
- Razorpay webhooks and WhatsApp callbacks if their configured URL is `https://wecare.digital/api/...`: they now pass through the front door (POST, all headers except Host are forwarded, no caching).
- `__Host-wecare-connect` cookie issuance and OTP success rate; Cognito sign-in errors.
- `wecare-release-automation` builds (must stay green), `wecare-gen3-front-door-prod-not-found` Lambda errors, Gen 3 deployment status.
- Google Maps on `/atmos/nano-climate/` (the key is baked at build; the referrer restriction must include `wecare.digital`).

## Rollback

**A. Serve classic through the same front door (about 2 minutes, measured on the test host).** DNS and the alias stay as they are; only the site origin changes. The classic branch URL keeps serving because the app is still Git-connected:
```bash
aws cloudformation update-stack --stack-name wecare-gen3-front-door-prod --use-previous-template --capabilities CAPABILITY_IAM \
  --parameters ParameterKey=SiteOriginDomain,ParameterValue=wecare-digital.d22dm4b0jn71jw.amplifyapp.com \
               ParameterKey=Hostname,UsePreviousValue=true ParameterKey=AttachAlias,UsePreviousValue=true \
               ParameterKey=CreateDnsRecord,UsePreviousValue=true ParameterKey=ViewerOriginRewrite,UsePreviousValue=true
aws cloudformation wait stack-update-complete --stack-name wecare-gen3-front-door-prod
```
Check `curl -s https://wecare.digital/ | grep -o 'buildId":"[^"]*'` equals the classic build id. Flip back with the Gen 3 host. Headers, redirects, `/api`, `/r`, `/auth` and `/get` behave the same on both origins (tested).

**B. Give the apex back to classic Amplify.** Use only if the front door itself is the problem:
1. `aws amplify create-domain-association --app-id d22dm4b0jn71jw --domain-name wecare.digital --sub-domain-settings prefix=,branchName=wecare.digital --certificate-settings type=CUSTOM,customCertificateArn=arn:aws:acm:us-east-1:775261844268:certificate/f75d0db0-d476-443a-b787-96c4931862d2` (the same settings as `domain.json` from the backup). The alias is still on our distribution, so first remove it: `update-stack ... AttachAlias=false`.
2. `until aws amplify get-domain-association --app-id d22dm4b0jn71jw --domain-name wecare.digital --query domainAssociation.domainStatus --output text | grep -q AVAILABLE; do sleep 15; done`; the time this takes is not measured, plan on minutes.
3. UPSERT the apex A and AAAA aliases back to `d2av2go6w170k.cloudfront.net` (value from `domain.json`; Amplify may assign a new distribution name, use the one it reports) with hosted zone id `Z2FDTNDATAQYW2`.

A is the first move. B costs an outage of its own.

## After 7 clean days

Remove the classic domain-less app's Git connection, retire the two classic EventBridge rules (after the release rewiring PR), delete the `wecare-gen3-front-door` test stack and the `gen3` record, and delete app `wecare-gen3-compatibility`. Keep `wecare-digital` (Gen 3) and `wecare-gen3-front-door-prod`.
