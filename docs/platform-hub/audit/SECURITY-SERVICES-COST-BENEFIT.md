# Security Hub, Inspector and Config: cost-benefit and enable commands (G-08), 2026-12-24

Current state (read-only checks 2026-12-24): Security Hub not subscribed, Inspector v2 DISABLED, no Config recorder. GuardDuty is on (about $4.65 in the last billing month). Inventory that drives the estimates: 50 Lambda functions, 31 ECR repositories holding 31 images, 0 EC2 instances, 82 DynamoDB tables, 100 IAM roles, 60 S3 buckets. Prices from the AWS Pricing API (us-east-1), 2026-12-24. Nothing was enabled.

| Service | What it finds here | Estimated monthly cost | Verdict |
|---|---|---|---|
| Inspector, Lambda standard scanning | CVEs in the dependencies bundled in 50 Lambda zips (the main code-delivery path) | 50 x 730 h x $0.000417 = **$15.2** | Enable first. Highest value per dollar; 15-day free trial |
| Inspector, ECR scanning | CVEs in 31 images | $0.09 per image first scan = $2.8 once, $0.01 per rescan | Enable with Lambda |
| Inspector, Lambda code scanning | Code-level flaws (injection, secrets) in function code | 50 x 730 h x $0.00084 = $30.7 | Defer; overlaps `semantic_reviewer`/CI checks. Try on a few functions |
| Inspector, EC2 | none (no instances) | $0 | skip |
| Config (recorder + delivery to S3) | Config history and drift for IAM, S3, API Gateway, CloudFront, KMS, security groups; needed by Security Hub CSPM controls | $0.003 per configuration item recorded. Recording only 8 security-relevant types is about 400 initial items ($1.2) plus changes: **roughly $3 to $8**. Recording all types, with Lambda version publishing and IAM churn, is plausibly $15 to $30 (estimate, not measured). Rules: $0.001 per evaluation (first 100k) | Enable with a limited recording group, after Inspector |
| Security Hub (CSPM, FSBP standard) | Pass/fail score for AWS foundational controls, aggregates GuardDuty and Inspector findings | Pricing API lists no per-check rate for CSPM in this account's catalogue view, and the new "Essentials" plan meters per resource (Lambda function $0.000434/h = **$15.8** for 50 functions; image $0.0002894/h = $6.5 for 31 images). **Unverified: confirm in the console cost estimate before enabling.** 30-day free trial | Enable last, after Config, once the estimate is confirmed |
Already-large context: the 30-day gross bill is dominated by Amplify ($71), Support ($27) and CloudWatch ($11), so Inspector Lambda + ECR (about $18) plus limited Config (about $5) adds roughly 15% before credits.

Recommended order: Inspector (Lambda + ECR) now, Config limited recorder next, Security Hub only after the per-resource estimate is confirmed. Rollback for each is the matching `disable`/`delete`/`stop` below, and resources stop billing hourly.

## Enable commands (NOT run)
```bash
export AWS_PROFILE=wecare-admin AWS_REGION=us-east-1
# 1. Inspector: Lambda standard + ECR
aws inspector2 enable --account-ids 775261844268 --resource-types LAMBDA ECR
aws inspector2 batch-get-account-status --query 'accounts[0].resourceState'
aws inspector2 list-findings --filter-criteria '{"severity":[{"comparison":"EQUALS","value":"CRITICAL"}]}' --max-results 20
#    rollback: aws inspector2 disable --account-ids 775261844268 --resource-types LAMBDA ECR

# 2. Config: limited recorder, own bucket
aws s3api create-bucket --bucket wecare-config-775261844268 --region us-east-1
aws s3api put-public-access-block --bucket wecare-config-775261844268 --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
#    bucket policy for config.amazonaws.com (s3:GetBucketAcl on the bucket, s3:PutObject on AWSLogs/775261844268/Config/*,
#    condition aws:SourceAccount=775261844268): see https://docs.aws.amazon.com/config/latest/developerguide/s3-bucket-policy.html
aws iam create-service-linked-role --aws-service-name config.amazonaws.com
cat > /tmp/rg.json <<'J'
{"allSupported": false, "includeGlobalResourceTypes": false, "resourceTypes": ["AWS::IAM::Role","AWS::IAM::Policy","AWS::S3::Bucket","AWS::ApiGatewayV2::Api","AWS::CloudFront::Distribution","AWS::KMS::Key","AWS::EC2::SecurityGroup","AWS::SecretsManager::Secret"]}
J
aws configservice put-configuration-recorder --configuration-recorder name=default,roleARN=arn:aws:iam::775261844268:role/aws-service-role/config.amazonaws.com/AWSServiceRoleForConfig --recording-group file:///tmp/rg.json
aws configservice put-delivery-channel --delivery-channel name=default,s3BucketName=wecare-config-775261844268
aws configservice start-configuration-recorder --configuration-recorder-name default
#    rollback: aws configservice stop-configuration-recorder --configuration-recorder-name default

# 3. Security Hub CSPM with the AWS Foundational Security Best Practices standard only (after Config is recording)
aws securityhub enable-security-hub --no-enable-default-standards
aws securityhub batch-enable-standards --standards-subscription-requests StandardsArn=arn:aws:securityhub:us-east-1::standards/aws-foundational-security-best-practices/v/1.0.0
#    rollback: aws securityhub disable-security-hub
```
