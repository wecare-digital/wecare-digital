# Design: customer alerts over Sinch India SMS and RCS

## Audit of the existing code (origin/wecare.digital 05589695a, 29 Nov 2026)

| Area | What it did before this change |
|---|---|
| `plivo-answer` | IVR greeting + hangup. On hangup (signed) or the answer `completed` pass (token) it could text the caller through `wecare-sms-aws` with key `ivr-default` and an old WDBEEP body. Gated by `POST_CALL_SMS_ENABLED=false` (live v77). No RCS. |
| `whatsapp-calling` | Claims each call event in WebhookDedup, then answers. Sent **no** SMS or RCS ("No automatic WhatsApp, SMS or RCS message is sent to the caller"). The `NOTIF_RCS_TEMPLATE_NAME` set on live v104 is read by nothing in this function. |
| `inbound-whatsapp` | Stores inbound messages after `message_dedup`. No customer alert. |
| `rcs-dlr` | Sinch HMAC-verified; stores DLRs and inbound RCS. No alert. |
| `outbound-whatsapp` | Sends; order-status sends use the approved ORDER_STATUS template. No alert. |
| `comms/dlt.py` | Hard-coded WDBEEP, entity 1201161991108627443, keys `ivr-default`/`wa-alert`/`wd_order`. WDBEEP does not exist in the account. |
| `notifications/` | A connected-call outbox (`PSTN_CONNECTED_NOTIFICATIONS_ENABLED` off) for agent-answered calls. Not used for IVR-only calls. |
| `wecare-notification-worker` | Live v62, no env flags, no SQS trigger, no async failure config. |
| AWS EUM ap-south-1 | Sender WCDIGI registered (Transactional + Promotional). Account tier PRODUCTION. Text spend limit 200 USD. No configuration set, so no SMS delivery events. Opt-out list `Default`. |
| Secrets | `wecare/sinch/rcs` only. No `wecare/sinch/sms` in us-east-1 or ap-south-1. |
| SSM | `/wecare/config/sms-dlt-india` (String, v1) matches the owner's reference exactly, including `\n \n \n` in AlertWA. Has no Sinch chain id. |
| RCS | Live read through `wecare-rcs-send:live`: `wecareivralert` and `smsalert` approved, VERTICAL, SHORT, Sinch-hosted media. |
| Header image | `s3://wecare-digital-get/secure/d/public/whatsapp/wa-tpl/rcs-header.png`, 1440x480 PNG, 391261 bytes. The direct S3 URL returns 403 anonymously (bucket is private). `https://wecare.digital/get/secure/d/public/whatsapp/wa-tpl/rcs-header.png` returns 200 anonymously through CloudFront. |
| WebhookDedup | Key `eventId`; TTL is **disabled** on the table. |
| Provider allow-list | `check_provider_allowlist.py` already reports 17 findings on origin and is not in CI. This change adds none. |
| Python tests | `tests/` and the CI test step were removed in #2595. |

## Architecture

```
webhook Lambda (verified)                         wecare-notification-worker:live
  plivo-answer      hangup/answer-completed  ─┐     action=alert
  whatsapp-calling  connect, USER_INITIATED  ─┤      │ per channel, independently:
  inbound-whatsapp  qualifying message        ├─►  request_alert ──Event──► process_alert
  rcs-dlr           inbound, not own postback ─┤      │ flag → readiness → consent → claim
  outbound-whatsapp LIVE update sent (wamid)  ─┘      │ → cooldown → send → record
                                                      ├─ SMS: sinch_sms adapter (NOT READY)
                                                      └─ RCS: wecare-rcs-send:live (Sinch)
           AlertRetryable → Lambda async retry ×2 → async failure queue + depth alarm
```

`lambda_utils/notifications/alerts.py` holds the registry, producer, processor, store and
qualification rules. `lambda_utils/notifications/sinch_sms.py` is the only Sinch SMS code.

### Template registry

| Intent | Sources | SMS (SSM key) | RCS (env override → default) |
|---|---|---|---|
| `INBOUND_CONTACT` | whatsapp_message, whatsapp_call, plivo_call, rcs_inbound, sms_inbound | `Alert` | `NOTIF_ALERT_RCS_TEMPLATE_INBOUND` → `wecareivralert` |
| `WA_UPDATE_SENT` | whatsapp_update | `AlertWA` | `NOTIF_ALERT_RCS_TEMPLATE_WA_UPDATE` → `smsalert` |

The old keys `ivr-default` and `rcsmenu` are no longer used by any alert path; `ivr-default`,
`wa-alert` and `wd_order` are deleted from `comms/dlt.py`.

### State per channel (row in WebhookDedup)

Key `alert:v1:{intent}:{channel}:{template}:{source}:{sourceEventId}`. Fields: processingStatus
(`CLAIMED` → `ACCEPTED | SKIPPED | FAILED | RETRYABLE | RECONCILIATION_REQUIRED`), templateId,
provider, providerMessageId, deliveryStatus (`UNKNOWN_NO_RECEIPTS` for SMS,
`PENDING_RECEIPT` for RCS), callId, conversationId, customerId, correlationId, phoneMasked,
phoneHash, attempts, leaseUntil. Only `RETRYABLE` can be retaken. A `CLAIMED` row past its
lease becomes `RECONCILIATION_REQUIRED`.

Cooldown key `alertcooldown:v1:{intent}:{channel}:{sha256(phone)[:24]}`, owned by the claim
key, released when the send definitely failed.

### Failure classification

| Outcome | SMS adapter | RCS via rcs-send |
|---|---|---|
| ACCEPTED | transport ACCEPTED | 200 + success |
| RETRYABLE | transport RETRYABLE | 429/502/503/504; 500 "authenticate"; invoke error that is not a timeout |
| RECONCILIATION_REQUIRED | transport raised / timeout | 500 other (urlopen timeout); FunctionError; unreadable payload; invoke timeout |
| FAILED | transport FAILED | other 4xx |

### IAM

New customer-managed policy `wecare-notification-alerts` (`infra/notification-alerts-iam.yml`)
on `wecare-digital-lambda-role`: `lambda:InvokeFunction` on
`wecare-notification-worker:live`, `ssm:GetParameter` on the one parameter. DynamoDB, MessagesTable
and `wecare-rcs-send` invoke are already allowed (checked with `simulate-principal-policy`).
No Secrets Manager grant until `wecare/sinch/sms` exists.

`infra/async-failure-destinations.yml` gains `OnFailureNotificationWorker` (2 retries, 1 h max
age, existing queue). No new alarm; the existing queue-depth alarm covers it.

### Provider policy

`scripts/provider_allowlist.py`: Sinch purpose extended to "India DLT text SMS for the
customer-alert workflow only"; vault prefix `wecare/sinch/sms`; provider id `sinch-sms`;
transport scope adds `lambda_utils/notifications/sinch_sms.py` and
`lambda:wecare-notification-worker`. All other SMS stays on AWS.

### Provider readiness matrix

| Item | State | Evidence |
|---|---|---|
| RCS auth, send endpoint | Ready | existing `wecare-rcs-send`, live template read 200 |
| `wecareivralert`, `smsalert` | Approved | live read 29 Nov 2026 |
| `*_v2` with S3 header | Prepared, not submitted | `rcs/templates/proposed/` |
| Header image public | Yes via CloudFront URL; no via direct S3 URL | curl 200 / 403 |
| Sinch ingestion of the header | Unverified | needs a submit + read-back |
| Sinch SMS API contract | Implemented to Push API v3.7 Single JSON (`push3.aclgateway.com/v1/enterprises/messages.json`) | Sinch-supplied PDF, 29 Nov 2026 |
| Sinch SMS credential | **Missing** | `wecare/sinch/sms` absent; keys `appid`, `userId`, `pass` (+ optional `subappid`) |
| WCDIGI on Sinch, entity, template bindings, chain 1715471547870811008 | **Unverified on Sinch** | registered in AWS EUM only |
| Sinch SMS delivery callbacks | Contract known (Push DLR GET/POST, section 8.1); endpoint not built | needs a URL registered with Sinch |
| Source-IP whitelisting for Push | **Ask Sinch** | Lambda has no fixed egress IP; a NAT gateway with an Elastic IP would add monthly cost |
| Sinch quota / pricing for 100,000/month | Unverified | planning estimate only |

## Decisions and trade-offs

- **Worker, not a new queue.** Async invoke of the existing worker with Lambda's built-in
  retry and the existing failure queue. A dedicated SQS queue would add rate control but is
  more infrastructure; current call volume is far below 10 SMS/s.
- **Claims in WebhookDedup**, not the connected-call outbox tables: same strict conditional
  writes, no new table.
- **Not-ready channel takes no claim or cooldown**, so enabling SMS later does not leave
  customers suppressed by phantom claims.
- **Processing status is the default qualifying-status exclusion** for AlertWA because it is
  emitted automatically at capture.
