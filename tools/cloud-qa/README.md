# Cloud QA and operations (Phase 3)

The AWS CodeBuild project wecare-cloud-qa is separate from production CI/CD. Use the [CodeBuild project](https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/wecare-cloud-qa?region=us-east-1) from any authorized device; it also has a daily 09:00 Asia/Kolkata schedule.

## Scope and safeguards

- One small Linux build at a time; 15-minute timeout, 7-day QA log retention, no privileged mode and no permanent server. The QA role only writes its own logs. Scheduler role only starts this project; no automatic retries.
- Registered public routes: anonymous read-only HTTP and mobile browser smoke. Home/shop desktop/mobile axe checks, public API health, selected dependency manifests, bounded offline Lighthouse and k6 fixtures. Not authenticated live testing, full WCAG certification, field performance, or backend capacity testing.
- Business regression: download source at the observed deployed revision, extract a bounded set of public source files, install hash-pinned Python CI dependencies, and run selected website auth/ownership/legal/checkout/payment/request fixtures with simulated AWS/provider clients. Use dummy credentials, disable metadata and credential files, and deny external Python socket operations and subprocess audit events. Allow local socket creation and ephemeral loopback bind only for runtime capability checks. This is a trusted-fixture guard, not an OS-level sandbox. Never use actual customer tokens, payment credentials, OTPs, or messages.
- OpenTelemetry spans cover QA operations and summarize to CloudWatch. Existing production X-Ray is separate; this QA project does not install runtime instrumentation in production functions.
- Read `QA_SUMMARY`, `QA_RESULT`, `OTEL_QA`, `BUSINESS_REGRESSIONS`, `PUBLIC_INVENTORY`, `PUBLIC_BROWSER_SMOKE` and `LIGHTHOUSE_DIAGNOSTICS` log markers. Saved Logs Insights queries are on demand; no continuously refreshed paid log-query dashboard.
- Lighthouse reports an offline controlled snapshot and a 90+ performance target. A successfully executed audit does not mean the target passed. Per-asset unused-resource findings are candidates for measured source-level optimization, not authorization to delete CSS or JS.

## Deployment

The readable source is `run.sh`. The CloudFormation template embeds the same script as deterministic gzip/base64 plus SHA-256 validation because CodeBuild limits inline buildspec size. The runner is not dependent on a temporary branch or workstation. For each update, review and test source first, regenerate the compressed payload and checksum, and update the dedicated stack. The operations template includes scheduled QA, restricted role, build-failure, scheduler-delivery and backup-copy-failure alerts using existing notifications. Existing platform health dashboard is reused.

No production workflow files, production Lambda environment, backup permissions, API access rules, or live application code are modified by these QA stacks. Actual production end-to-end provider tests require a dedicated test tenant and test credentials. AWS usage remains metered; do not raise the concurrency, schedule frequency, or timeout without reviewing cost and coverage.
