# Splitting `wecare-digital-lambda-role`

Status: plan only. No IAM change has been made.

## Evidence (read 2026-11-30, account 775261844268, us-east-1)
- 48 of 68 Lambdas run as `wecare-digital-lambda-role`; the other 20 already have their own role.
- The role carries 8 managed and 17 inline policies. Every function inherits all of them.
- IAM Access Advisor (service level) shows these services used: social-messaging, sns,
  apigateway, comprehend, mobiletargeting, polly, bedrock, health, support, sms-voice,
  cognito-idp, ec2, s3, ssm, cloudwatch, dynamodb, kms, lambda, logs, secretsmanager, sqs,
  translate, xray. `ses` is granted and never used.
- Account-wide (`Resource: '*'`) statements: dynamodb:ListTables, cloudwatch:PutMetricData
  (conditioned), sms-voice, health, support, polly, plus parts of `ExtraPermissions`,
  `wecare-cognito-auth-read`, `wecare-digital-lambda-permissions`, `wecare-site-language`.

## Why this is not applied in the same change
A missing permission fails a live function. Access Advisor is service level only, so it
cannot say which function needs which action. Splitting needs per-function evidence.

## Phases
1. Evidence: per function, collect the AWS calls it makes (CloudTrail by role session name is
   not available for a shared role, so derive from code with `scripts/secrets_access_matrix.py`
   style static scans plus X-Ray service graph).
2. Highest value first: `wecare-razorpay-webhook`, `wecare-invoice-engine`,
   `wecare-whatsapp-business-api`, `wecare-partner-onboarding`, `wecare-system-cleanup`
   (payments, WhatsApp token, destructive actions). One role each, same pattern as
   `wecare-checkout-role` / `wecare-secure-files-role`.
3. Move one function per release, verify with its smoke check, keep the old role attached
   as the rollback (`update-function-configuration --role`).
4. Remove `ses` and unused account-wide statements from the shared role once nothing needs them.
5. Remaining low-risk functions in batches.

Do not skip step 3's rollback. Do not edit the shared role's policies and the split in one release.
