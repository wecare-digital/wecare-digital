# AWS cost analysis (account 775261844268, us-east-1)

Read on 2026-12-23 with Cost Explorer (profile `wecare-admin`). Budget `wecare-all-services-before-credits`
is $200/month. Gross spend (credits and refunds excluded) is **$379.30 over 30 days**; credits of
$380.56 bring the net to about $6.63. Month to date gross is about $308.77, already over the budget.

## Where the money goes (30 days, gross)

| $ | Line | What it is | Controllable from this repo or AWS? |
|---:|---|---|---|
| 201.72 | Kiro, `KiroEnterprise-Power` (FlatRateSubscription) | Per-seat IDE subscription, not infrastructure | No. Seat count is an owner/billing decision. It is 53% of the gross total. |
| 59.90 | Amplify `BuildDuration` | Gen 3 build minutes | Yes, by building less often (see A1). |
| 11.72 | Amplify `DataTransferOut` | Site egress through Amplify | Partly (A2). |
| 5.62 | Amplify Gen3 Pro | Plan fee | No, needed. |
| 27.34 | AWS Business Support+ | Support plan, a percentage of spend | Owner decision (A5). |
| 25.09 + 2.88 | CodeBuild `g1.small` / `g1.medium` | `wecare-release-automation` (812 builds in 30 days, 4,092 min, 40 failed), `wecare-cloud-qa` (78 builds, 339 min), `wecare-docs-scraper-image-build` (133 builds, 225 min, medium) | Yes (A3). |
| 9.06 + 2.09 | CloudWatch alarms / metrics | 89 metric alarms, all in OK state (34 Lambda errors, 20 custom `WECARE.DIGITAL`, 9 SQS, 7 Events) | Yes, but each alarm is a control. Review, do not bulk delete (A4). |
| 7.68 | Secrets Manager | 24 secrets at $0.40 | No unused secret is provable (see below). |
| 4.13 | KMS | 5 customer-managed keys at $1 each, plus requests | Low value (A6). |
| 4.87 | Lightsail 0.5 GB bundle | One small instance | Check whether it is still used (A7). |
| 4.01 | API Gateway HTTP requests | Real traffic | No. |
| 3.40 | Cost Explorer API | Each API request costs $0.01; the dashboards and audit scripts call it | Yes, cache results (A8). |
| 3.60 + 1.06 | GuardDuty | Paid events and S3 data events | Keep. Security control. |
| 5.14 | S3 | Requests tier 1 $2.39, Batch Operations $2.00 | Check for a recurring batch job (A9). |
| 1.96 | End User Messaging toll-free number | Fixed monthly number fee | Keep while WhatsApp/SMS uses it. |

Everything else is under $3.

## Waste check results

* **Log groups.** 89 groups hold 0.39 GB in total, so storage is not a cost driver (about $0.01/month).
  Before this change 2 groups never expired (both empty). The daily `wecare-log-retention-enforcer` and
  `scripts/provision_log_retention.py` already cover the `wecare-*` Lambda family; the two missed groups
  were a Lambda@Edge replica group and a console-created Lambda.
  The largest group is `/aws/apigateway/wecare-digital-api-access` (270 MB, 14 days), the only one worth watching.
* **Lambdas.** 81 functions, 78 on python3.15. The only one at or above 1 GB is `wecare-docs-scraper` (2 GB).
  Lambda charges round to $0.00 in the 30-day report, so right-sizing saves nothing measurable.
* **Secrets.** `LastAccessedDate` is the same day for all 24 secrets (a daily scan reads them all), so no secret
  can be shown unused from it. No deletion is recommended.
* **Idle resources.** No unattached EIPs, NAT gateways or load balancers show up as cost lines.

## Live changes applied (CloudWatch Logs retention only, no behaviour change, reversible)

| Log group | Before | After | Reason |
|---|---|---|---|
| `/aws/lambda/us-east-1.wecare-get-miss-redirect` | never expire | 30 days | Lambda@Edge replica, matches repo standard |
| `/aws/lambda/wecare-dastavez-sonnet-Draft-updnGsllz0DD` | never expire | 30 days | Console-created function, 0 bytes stored |
| `/aws/lambda/wecare-razorpay-webhook` | 30 | 365 | Payment log, below the 365-day floor |
| `/aws/lambda/wecare-razorpay-abandoned-checkout` | 14 | 365 | Payment log |
| `/aws/lambda/wecare-razorpay-shipping-info` | 14 | 365 | Payment log |
| `/aws/lambda/wecare-payments-read` | 14 | 365 | Payment log |
| `/aws/lambda/wecare-billing` | 14 | 365 | Billing log |

The five payment/billing groups hold about 1.4 MB combined, so lengthening them costs under $0.001/month.
No log group was deleted or shortened. Undo any row with
`aws logs put-retention-policy --log-group-name <name> --retention-in-days <before>`
(or `delete-retention-policy` for "never expire").

Not changed, for the owner to judge: 35 groups retain only 3 days and 22 only 14 days (`wecare-blog-public` 3 days,
`wecare-whatsapp-business-api` 14 days). If any of those is an audit trail, raise it; run
`aws logs describe-log-groups --query "logGroups[?retentionInDays<=\`14\`].[logGroupName,retentionInDays]" --output text`.

## Recommended changes, not applied

Estimates are monthly and approximate, from the 30-day figures above.

* **A1. Amplify build minutes, save about $30 to $45.** $59.90 at about $0.01/min is roughly 6,000 build minutes.
  Auto-merge plus a release train produces one build per merged PR. Batch docs-only and test-only PRs
  (add `[skip-cd]`-style path filters to the release trigger) or lower build frequency.
  Check the trigger: `aws amplify list-jobs --app-id <appId> --branch-name wecare.digital --max-results 50`.
* **A2. Egress $11.72.** Confirm the CloudFront distribution `E3S985W8REDBY8` fronts the heavy assets so
  they are cached with the long `s-maxage` rules already in the front-door function. Estimated save $3 to $6.
* **A3. CodeBuild, save about $8 to $12.** `wecare-release-automation` ran 812 times; 40 failed.
  Skip runs when nothing under its watched paths changed, and move `wecare-docs-scraper-image-build`
  (133 builds, medium compute) to build on tag or on Dockerfile change only (save about $2.50):
  `aws codebuild update-project --name wecare-docs-scraper-image-build --environment type=LINUX_CONTAINER,image=<same image>,computeType=BUILD_GENERAL1_SMALL` after confirming the build fits.
* **A4. Alarms, save up to $4.** 34 Lambda error alarms at $0.10 could become a few alarms on the sum of
  `AWS/Lambda Errors` using metric math (one composite per service group). Do this only with a person
  deciding which functions need a dedicated alarm.
* **A5. Business Support+ $27.34.** A percentage-of-spend plan. Cutting spend reduces it. Whether to keep it is the
  owner's call: `aws support` plan changes are made in the console under Support, Change plan.
* **A6. KMS, save $1 per unused key.** Five CMKs. Key `761820db-9a97-49ca-9658-ada857a0d3ff` has no description;
  find what uses it (`aws kms list-grants`, CloudTrail `kms:Decrypt`) before scheduling deletion with a 30-day wait.
* **A7. Lightsail $4.87.** `aws lightsail get-instances --query 'instances[].[name,state.name,createdAt]'`.
  If the instance is not in use: snapshot it, then `aws lightsail delete-instance --instance-name <name>`.
* **A8. Cost Explorer $3.40.** Every `GetCostAndUsage` call costs $0.01. Cache results in the dashboards and
  audit scripts, about $3 saved.
* **A9. S3 Batch Operations $2.00.** About 8 jobs a month at $0.25 each. Find them with
  `aws s3control list-jobs --account-id 775261844268 --job-statuses Complete`; if they are a recurring
  schedule, remove it.
* **A10. Kiro seats, $201.72.** The largest line. Review seat count in the Kiro/IAM Identity Center admin console.

A realistic target without touching security controls is about $50 to $70 off the 30-day gross by A1, A3, A4 and A8,
which still leaves the Kiro subscription above the $200 budget on its own.

## Verification commands

```
AWS_PROFILE=wecare-admin aws ce get-cost-and-usage --time-period Start=$(date -v-30d +%F),End=$(date -v+1d +%F) \
  --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE \
  --filter '{"Not":{"Dimensions":{"Key":"RECORD_TYPE","Values":["Credit","Refund"]}}}'
```

## www.wecare.digital

Read-only inspection, nothing changed:

* Route 53 zone `Z03939753QJGZ6ZD6BXO8` has A/AAAA alias records for the apex only. There is no `www` record,
  so `www.wecare.digital` does not resolve.
* CloudFront `E3S985W8REDBY8` has the single alias `wecare.digital`; viewer-request function
  `wecare-gen3-front-door-prod-site-request` handles the trailing-slash redirect.
* ACM certificate `f75d0db0-d476-443a-b787-96c4931862d2` (us-east-1, ISSUED) covers `wecare.digital` and
  `*.wecare.digital`, so `www` needs no new certificate.

Minimal fix, with no new service: add `www` as a second alias on the same distribution, point a Route 53 alias
at it, and have the existing viewer-request function answer `www` with a 301 to the apex.

1. In the repo, in `amplify/infra/gen3-front-door.json`, add `www.wecare.digital` to the distribution aliases and
   put this at the top of the request function's `handler`, before the trailing-slash logic:
   ```js
   if (host === 'www.wecare.digital') {
     return { statusCode: 301, statusDescription: 'Moved Permanently',
              headers: { location: { value: 'https://wecare.digital' + uri + qs(request) } } };
   }
   ```
   Redeploy the front-door stack through the normal route (a person must review changes under `amplify/infra`).
2. DNS (Route 53 alias to CloudFront uses the fixed hosted zone ID `Z2FDTNDATAQYW2`):
   ```
   aws route53 change-resource-record-sets --hosted-zone-id Z03939753QJGZ6ZD6BXO8 --change-batch '{"Changes":[
    {"Action":"UPSERT","ResourceRecordSet":{"Name":"www.wecare.digital.","Type":"A","AliasTarget":{"HostedZoneId":"Z2FDTNDATAQYW2","DNSName":"d31szmma6lxrm2.cloudfront.net.","EvaluateTargetHealth":false}}},
    {"Action":"UPSERT","ResourceRecordSet":{"Name":"www.wecare.digital.","Type":"AAAA","AliasTarget":{"HostedZoneId":"Z2FDTNDATAQYW2","DNSName":"d31szmma6lxrm2.cloudfront.net.","EvaluateTargetHealth":false}}}]}'
   ```
   Apply this step only after step 1 is live, otherwise CloudFront rejects the host with a 403.
3. Verify: `curl -sI https://www.wecare.digital/contact/` returns `301` with `location: https://wecare.digital/contact/`.

Cost: about $0. Route 53 alias queries to CloudFront are free, the certificate already covers the name,
and function invocations are billed at the same $0.10 per million as today. The Bing adapter now matches either form (see `ph_bing.site_host`), so it does not depend on this. Do not use Cloudflare.
