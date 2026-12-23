# Security services, secrets and cost snapshot

Evidence date: 2026-12-23 (UTC), account 775261844268, us-east-1, SSO profile `wecare-admin`. Read-only: `scripts/audit/secrets_inventory.py`, `security_cost_snapshot.py`. All items below are **verified** unless labelled.

## Security services

| Service | State | Detail |
|---|---|---|
| GuardDuty | **enabled** (detector `c2d0c00d9149aa96c5b7f67b23aa1ae3`) | CloudTrail, DNS, flow logs, S3 data events, EBS malware, Lambda network logs, RDS login, EKS audit on; runtime monitoring and AI protection off. 1 active finding: Policy:IAMUser/RootCredentialUsage sev=2.0 |
| Security Hub | **not subscribed** | `DescribeHub` -> InvalidAccessException (Security Hub CSPM and V2 not enabled) |
| Inspector v2 | **all scan types disabled** | EC2, ECR, Lambda, Lambda code, code repository, AMI all DISABLED |
| AWS Config | **no recorder** | no configuration recorder or delivery channel status |
| AWS Backup | plan `wecare-backup-plan`, vault `wecare-backup-vault` | PITR is also on for all 82 DynamoDB tables. Plan targets/coverage not inspected (**unverified**) |
| WAFv2 | **no web ACLs** | REGIONAL: 0, CLOUDFRONT: 0. `scripts/provision_travel_waf.py` is referenced in code but no ACL exists live |
| CloudTrail | trail `wecare-management-events` | multi-region True, log file validation True, logging True, KMS-encrypted **False**, bucket `wecare-digital-get`. Event selectors (data events) not inspected (**unverified**) |
| Root account | MFA enabled; **1 root access key exists** | `iam get-account-summary`. Owner decision: root key remediation is the final hardening task. GuardDuty's RootCredentialUsage finding (severity low) is consistent with this |

## Budgets and anomaly detection

| Budget | Limit | Actual spend this month |
|---|---|---|
| wecare-all-services-before-credits | 200.0 USD | $308.77 |
| wecare-monthly-gross | 200.0 USD | $160.38 |

Both budgets are monthly cost budgets; `wecare-all-services-before-credits` is already over its $200 limit (**verified**). Whether alert actions are attached to the budgets was not inspected (**unverified**).

Cost Anomaly Detection: monitor `Default-Services-Monitor` (dimensional, per service). Subscriptions: `wecare-cost-anomaly-alerts` daily, threshold 20.0; `Default-Services-Subscription` daily, threshold $100 and 40% (AND).

## Athena and schedules

- Workgroup `wecare-analytics-governed`: enforced configuration **True**, scan cutoff 1073741824 bytes (1 GiB), managed query results True. The `primary` workgroup is not enforced (previously reported).
- EventBridge Scheduler (2 schedules): `wecare-seo-freshness-daily` (default group) ENABLED, `cron(15 2 * * ? *)`, target `live` role `wecare-seo-scheduler-role`; `wecare-cloud-qa-weekly` (group `wecare-cloud-qa`) ENABLED, `cron(0 9 ? * MON *)`, target `project/wecare-cloud-qa`.
- Lambda account concurrency: 1000 total, 966 unreserved (only `wecare-google-mcp` has reserved concurrency among the audited functions).
- CloudWatch: no alarm with prefix `wecare` is currently outside OK.

## Cost, last 30 days (2026-11-23..2026-12-23 (end exclusive))

Gross (credits and refunds excluded): **$379.30**. Net after credits: **$6.63**. The gap is credits, so the real run-rate is the gross number.

| Service | Gross USD |
|---|---|
| AWS Amplify | 71.33 |
| AWS Backup | 0.08 |
| AWS Business Support+ | 27.34 |
| AWS Cost Explorer | 3.39 |
| AWS End User Messaging | 1.96 |
| AWS Key Management Service | 4.16 |
| AWS Lambda | 0.48 |
| AWS Secrets Manager | 7.68 |
| Amazon API Gateway | 3.92 |
| Amazon DynamoDB | 2.69 |
| Amazon EC2 Container Registry (ECR) | 0.22 |
| Amazon GuardDuty | 4.65 |
| Amazon Lightsail | 4.84 |
| Amazon Route 53 | 0.63 |
| Amazon Simple Storage Service | 5.13 |
| AmazonCloudWatch | 11.15 |
| Amplify | 5.62 |
| Claude Sonnet 4.6 (Amazon Bedrock Edition) | 0.01 |
| CloudWatch Events | 0.20 |
| CodeBuild | 27.45 |
| EC2 - Other | 0.05 |
| Kiro | 195.27 |
| Tax | 1.01 |

Two Amplify lines appear (`AWS Amplify` and `Amplify`) because Cost Explorer reports them under different service names (credit application differs). Kiro is the largest single line at $195.27.

## Secrets inventory (metadata and key names only; values never read into output)

All 24 secrets: rotation **disabled** on every one; `wecare/openai-conversions-api` exists: **False**. `LastAccessedDate` is unusable today (this audit read each secret once).

| Secret | Last changed | KMS key | Shape | Key names |
|---|---|---|---|---|
| `ecourts-india` | 2026-12-20 | default aws/secretsmanager | raw-string | - |
| `wecare/agent-connector-token` | 2026-12-19 | default aws/secretsmanager | json | `token` |
| `wecare/ai/anthropic` | 2026-12-23 | default aws/secretsmanager | json | `api_key` |
| `wecare/ai/openai` | 2026-12-23 | default aws/secretsmanager | json | `OPENAI_API_KEY` |
| `wecare/amadeus-travel-builder` | 2026-12-19 | default aws/secretsmanager | raw-string | - |
| `wecare/backup/recovery-passphrase` | 2026-12-19 | default aws/secretsmanager | json | `_note`, `cipher`, `created`, `kdf`, `passphrase`, `protects`, `s3` |
| `wecare/bing/api` | 2026-12-19 | customer-managed CMK | json | `api_key`, `authorization_scheme`, `last_updated`, `site_url`, `update_note` |
| `wecare/flow-private-key` | 2026-12-19 | default aws/secretsmanager | raw-string | - |
| `wecare/github/actions-read` | 2026-12-23 | default aws/secretsmanager | json | `note`, `token`* |
| `wecare/google-maps` | 2026-12-19 | default aws/secretsmanager | json | `api_key`, `key_display_name`, `key_restrictions`, `key_uid`, `update_note` |
| `wecare/google/ads` | 2026-12-19 | customer-managed CMK | json | `api_key`, `customer_id`, `customer_name`, `developer_token`, `manager_customer_id`, `manager_name` |
| `wecare/google/cloud` | 2026-12-19 | customer-managed CMK | json | `api_key`, `business_profile_location`, `ga4_property_id`, `key_display_name`, `key_uid`, `play_store_dev_url`, `play_store_developer_url`, `project_id`, `project_name`, `project_number`, `rotated_at`, `rotated_note`, `unified_google_api_key`, `update_note` |
| `wecare/google/mcp-oauth` | 2026-12-23 | customer-managed CMK | json | `client_secret` |
| `wecare/meta-system-user-token` | 2026-12-19 | default aws/secretsmanager | json | `access_token`, `access_token_waba2`, `app_id`, `app_secret`, `app_secret_waba2`, `app_token`, `client_token`, `client_token_waba2`, `last_updated`, `threads_app_id`, `threads_app_secret`, `waba_t_app_id`, `waba_t_app_name`, `waba_t_callback_url`, `waba_t_id`, `waba_t_name`, `waba_t_phone`, `waba_t_phone_meta_id`, `waba_t_sip_hostname`, `waba_t_sip_password`, `waba_t_sip_port`, `waba_t_sip_username`, `waba_t_verify_token` |
| `wecare/meta/payments` | 2026-12-19 | default aws/secretsmanager | json | `_note`, `integration`, `last_updated`, `merchant_category_code`, `purpose_code`, `usage`, `waba_accounts` |
| `wecare/otp/pepper` | 2026-12-19 | default aws/secretsmanager | json | `pepper` |
| `wecare/plivo-answer` | 2026-12-19 | default aws/secretsmanager | json | `token` |
| `wecare/plivo/api` | 2026-12-19 | customer-managed CMK | json | `_architecture_warning`, `account_name`, `account_type`, `application_answer_method`, `application_answer_url`, `application_id`, `application_name`, `application_sip_uri`, `auth_id`, `auth_token`, `kyc_entity`, `last_updated`, `monthly_rental_rate`, `number_alias`, `number_capabilities`, `number_region`, `number_type`, `phone_number`, `phone_number_display`, `subaccounts`, `update_note`, `verified` |
| `wecare/razorpay-webhook` | 2026-12-19 | default aws/secretsmanager | json | `webhook_secret` |
| `wecare/razorpay/api` | 2026-12-19 | default aws/secretsmanager | json | `_note`, `account_id`, `account_name`, `key_id`, `key_secret`, `mid`, `mode`, `verified`, `webhook_secret_location` |
| `wecare/seo/google-oauth` | 2026-12-19 | default aws/secretsmanager | json | `auth_provider_x509_cert_url`, `auth_uri`, `client_email`, `client_id`, `client_secret`, `client_x509_cert_url`, `private_key`, `private_key_id`, `project_id`, `token_uri`, `type`, `universe_domain` |
| `wecare/sinch/rcs` | 2026-12-19 | default aws/secretsmanager | json | `app_id`, `bot_id`, `password`, `project_id`, `username` |
| `wecare/sinch/sms` | 2026-12-19 | default aws/secretsmanager | json | `appid`, `enterprise`, `oauth_host`, `pass`, `userId` |
| `wecare/travel-alerts-pepper` | 2026-12-19 | default aws/secretsmanager | raw-string | - |

`*` = key present with an empty value (only `wecare/github/actions-read.token`). Raw-string secrets hold a single opaque value (no key names). Secrets that carry permanent private material: `wecare/seo/google-oauth` (service account private key, previously reported as owner-role), `wecare/flow-private-key`, `wecare/backup/recovery-passphrase`. `wecare/meta-system-user-token` bundles 23 fields (two apps, Threads, SIP password) in one secret readable by at least 9 of the 16 audited Lambda roles.
