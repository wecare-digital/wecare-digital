# AWS WAF for CloudFront E3S985W8REDBY8 (G-06), 2026-12-24

Distribution `E3S985W8REDBY8` (alias `wecare.digital`, `d31szmma6lxrm2.cloudfront.net`, PriceClass_200) is owned by stack `wecare-gen3-front-door-prod` (`amplify/infra/gen3-front-door.json`). `aws wafv2 list-web-acls` returns none for CLOUDFRONT or REGIONAL scope. Not deployed.

## Template: `infra/cloudfront-waf.yml`
Web ACL `wecare-front-door`, scope CLOUDFRONT (deploy in us-east-1), default Allow. Rules, in order:
| Priority | Rule | In `COUNT` mode | In `BLOCK` mode |
|---|---|---|---|
| 10 | `AWSManagedRulesAmazonIpReputationList` | count | block |
| 20 | `AWSManagedRulesKnownBadInputsRuleSet` | count | block |
| 30 | `AWSManagedRulesCommonRuleSet` | count | block |
| 40 | rate-based, per client IP, 1,000 / 5 min (parameter), scoped to URI path starting `/api/` | count | block |
Parameter `Mode` defaults to `COUNT` (managed groups use `OverrideAction: Count`, the rate rule `Action: Count`). Total capacity 929 WCU (`aws wafv2 check-capacity`, rule JSON accepted by the live API), under the default 1,500. Traffic: 108,551 CloudFront requests in the 30 days to 2026-12-23 (CloudWatch `Requests`), so 1,000 per 5 min per IP is far above normal use.
Note: `/razorpay-webhook` and `/webhook/*` are not CloudFront behaviours (`/api/*`, `/r/*`, `/auth/*`, `/get/*`, `/_next/static/*`), so this ACL does not sit in front of provider webhooks. The `/api/*` origin is `zllr9lrg7j.execute-api.us-east-1.amazonaws.com/prod`.

## Cost (AWS pricing page and Pricing API, retrieved 2026-12-24; us-east-1, same worldwide)
- Through 2027-01-31: web ACL $5.00/mo + $1.00/mo per rule + $1.00/mo per managed rule group added + $0.60 per million requests. With 3 managed groups + 1 rate rule that is $9.00 to $12.00/mo (depending on whether a managed group counts once or as rule plus group) + 0.109M x $0.60 = $0.07. **About $9.1 to $12.1 per month.**
- From 2027-02-01 (announced model): $0.01/hour per protected resource (about $7.30/mo) + $0.60 per million requests; web ACL, rule and capacity charges are removed. **About $7.4 per month** at today's traffic. Non-premium managed groups are included. CAPTCHA/Challenge and premium groups (Bot Control targeted, ATP, ACFP, API security) are not used here.
- Request charges scale with traffic (about $0.65 per 1M extra requests), and WAF logging to CloudWatch Logs is not enabled (500 MB per 1M requests is included in the new model).

## Rollout
1. Create the stack (no attachment, no traffic effect; billing starts at creation):
   ```bash
   export AWS_PROFILE=wecare-admin AWS_REGION=us-east-1
   aws cloudformation deploy --stack-name wecare-front-door-waf --template-file infra/cloudfront-waf.yml
   aws cloudformation describe-stacks --stack-name wecare-front-door-waf --query 'Stacks[0].Outputs[0].OutputValue' --output text   # web ACL ARN
   ```
2. Attach through the owning stack so CloudFormation does not revert it. Patch `amplify/infra/gen3-front-door.json` (protected path, owner review): add Parameter `WebAclArn` (String, default `""`), Condition `HasWebAcl: {"Fn::Not":[{"Fn::Equals":[{"Ref":"WebAclArn"},""]}]}`, and in `Distribution.Properties.DistributionConfig` add `"WebACLId": {"Fn::If":["HasWebAcl",{"Ref":"WebAclArn"},{"Ref":"AWS::NoValue"}]}`. Then:
   ```bash
   aws cloudformation create-change-set --stack-name wecare-gen3-front-door-prod --change-set-name waf-count \
     --template-body file://amplify/infra/gen3-front-door.json --capabilities CAPABILITY_NAMED_IAM \
     --parameters ParameterKey=WebAclArn,ParameterValue=<ARN> \
       ParameterKey=Hostname,UsePreviousValue=true ParameterKey=SiteOriginDomain,UsePreviousValue=true \
       ParameterKey=CertificateArn,UsePreviousValue=true ParameterKey=HostedZoneId,UsePreviousValue=true \
       ParameterKey=ViewerOriginRewrite,UsePreviousValue=true ParameterKey=AttachAlias,UsePreviousValue=true \
       ParameterKey=CreateDnsRecord,UsePreviousValue=true
   aws cloudformation describe-change-set --stack-name wecare-gen3-front-door-prod --change-set-name waf-count  # only Distribution modified
   aws cloudformation execute-change-set --stack-name wecare-gen3-front-door-prod --change-set-name waf-count
   ```
3. Stay in COUNT for at least 7 days. Review per rule: CloudWatch `AWS/WAFV2` `CountedRequests` (dimensions `WebACL=wecare-front-door`, `Region=Global`, `Rule=wecare-waf-common` etc.) and `aws wafv2 get-sampled-requests --scope CLOUDFRONT --web-acl-arn ... --rule-metric-name wecare-waf-common --time-window StartTime=...,EndTime=... --max-items 100`. Look for staff screens and the AI chat posting long text or HTML (Core rule set `SizeRestrictions_BODY`, `CrossSiteScripting_BODY`) before enforcing; exclude those rules via `RuleActionOverrides` rather than lowering the whole group.
4. Enforce: `aws cloudformation deploy --stack-name wecare-front-door-waf --template-file infra/cloudfront-waf.yml --parameter-overrides Mode=BLOCK`. Check the 4xx rate and `BlockedRequests` for an hour.

## Rollback
Fast: set `Mode=COUNT` (same command with `Mode=COUNT`), effective in minutes. Full: update the front-door stack with `WebAclArn=""` (CloudFront propagation takes a few minutes), then `aws cloudformation delete-stack --stack-name wecare-front-door-waf`.
