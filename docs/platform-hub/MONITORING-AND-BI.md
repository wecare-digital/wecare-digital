# Platform monitoring and business dashboard

Added 24 Dec 2026. Reuses existing infrastructure. No always-on service, no new paid product, no customer messaging.

## Where things live

| Piece | Location | Runs |
|---|---|---|
| Monitor (read-only checks, alert de-dup, weekly summary) | existing Lambda `wecare-ops-alerts` (`amplify/functions/core/ops-alerts/ops_monitor.py`, logic in `lambda_utils/ops_monitor_core.py`) | EventBridge rule `wecare-ops-monitor`, every 6 hours |
| Weekly business summary | same Lambda | rule `wecare-ops-weekly-summary`, Monday 09:00 IST |
| Alert delivery | existing SNS topic `wecare-alarm-notifications` (its Lambda subscription sends the WhatsApp ops alert, its email subscription sends email) | on publish |
| Dashboard API | `GET /wa-business/ops-dashboard?days=1\|7\|30` in `wecare-whatsapp-business-api` (`lambda_utils/ops_dashboard.py`), reached through the existing `ANY /wa-business/{proxy+}` route | on request |
| Dashboard UI | `/ws` Home, `src/components/ws/home/BusinessDashboard.tsx` | in the browser |

Provision or update the monitor: `python scripts/provision_ops_monitor.py` (dry run), then `--apply`. It adds the separate inline policy `wecare-ops-monitor-read`, keeps the Lambda environment (including the alert recipient) untouched, publishes a version and moves alias `live`.
`scripts/deploy_ops_alerts.py --apply` repackages only `handler.py`; run the provision script again afterwards.

## Checks

| Id | What it reads | Alert rule (defaults) |
|---|---|---|
| `meta.token` | Graph `debug_token` | invalid, missing permission, or expiry within 3 days critical, 14 days warn |
| `whatsapp.phone` | Graph phone numbers: status, quality, messaging limit tier | RED or restricted critical; YELLOW, quality fall, limit fall or non-connected warn |
| `whatsapp.templates` | Graph templates | a template newly REJECTED, PAUSED or DISABLED warns for 48 hours; first run is a baseline |
| `webhook.inbound_whatsapp`, `webhook.razorpay` | CloudWatch Lambda Errors / Invocations, 24 hours | error rate 5% warn, 20% critical, ignored under 10 invocations |
| `provider.errors` | same, provider-facing functions plus API Gateway 5xx | 5% warn, 20% critical, ignored under 20 |
| `razorpay.reconciliation` | Razorpay payments API vs `PaymentsTable`, last 24 hours ending 30 minutes ago; counts and amounts only | Razorpay ahead of ledger critical; ledger ahead warn |
| `ai.spend` | `RateLimitTable` `aiws:budget:all:<UTC day>` vs SystemConfig `ai.budget.dailyMicro` | 80% warn, 100% critical; no limit configured is `unknown` |
| `aws.cost` | AWS Budgets `wecare-monthly-gross` actual and forecast (free API; Cost Explorer is not used) | 80% warn, 100% critical, forecast over limit warn |
| `lambda.drift` | every `wecare-*` function with a `live` alias vs the newest successful `wecare-release-automation` build | alias version published after that build (plus 30 minutes) warns |
| `credential.age` | IAM access key ages and Secrets Manager `LastChangedDate` (metadata only, no secret values) | 90 days warn, 180 critical |

A check that cannot run is `unknown`, never `ok`. It alerts only after 3 consecutive unknown runs.

## Thresholds

SystemConfig item `ops.monitor.thresholds`, field `value`, a JSON object. Any key from `DEFAULTS` in `lambda_utils/ops_monitor_core.py` may be set. Invalid or out-of-range values are ignored. `disabledChecks` lists check ids to skip. Example:

```json
{"tokenWarnDays": 21, "costWarnPct": 0.7, "disabledChecks": ["lambda.drift"]}
```

## Alert de-duplication

State is kept in SystemConfig `ops.monitor.state`. A check alerts once when it turns bad, once on escalation (warn to critical), as a reminder every 24 hours while critical or every 7 days while warn, and once on recovery. A failed SNS publish is retried on the next run. History rows go to SystemEvent (`eventType = ops_monitor_alert`, 90 days).
The latest results the dashboard shows are in `ops.monitor.latest`.

## Dashboard definitions and limits

- Revenue counts payments with status `captured` only. Failed, authorized-only, created and abandoned payments and settlement rows are excluded.
- Refunds come from Razorpay refund webhooks in `RazorpayWebhookLogTable`. A refund made without a webhook is not counted.
- Payment success rate is attempts that reached `PAYMENT_PAID` over attempts created in the window. Open attempts count as not converted.
- WhatsApp delivery and read rates use the latest stored status of outbound rows. Read is a lower bound because read receipts can be switched off by recipients.
- No ad or campaign attribution is shown. Revenue is not attributed to a channel.
- AI spend is today only (the AI ledger keeps three days). Cloud spend is month to date from AWS Budgets and can lag a day.
- Reads are bounded (25 pages or 20,000 rows per source). A cut-off or unreadable source is reported on the page, and its figures show a dash.
- Access: Admin, Operator and Viewer roles. Partner accounts and ungrouped users get 403. Viewers do not see resource names in the credential and drift checks.

## Known gaps

- Drift compares against the newest successful release build, not a per-function released hash. A later no-op build can hide an earlier out-of-band deploy.
- No payment-failure-reason breakdown, no per-campaign revenue, no month-over-month history beyond what the tables retain.
- The Razorpay reconciliation stops above 600 payments in the window and reports `unknown`.
- `infra/whatsapp-business-api-role.yml` gained Scan on four payment tables for the dashboard. The legacy wildcard is still active, so nothing changes at runtime until that template is switched to scoped mode.
