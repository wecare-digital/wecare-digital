# WECARE.DIGITAL cloud QA and operations

The on-demand and daily AWS CodeBuild project is separate from the production release pipeline. It needs no local workstation.

- Open [wecare-cloud-qa](https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/wecare-cloud-qa?region=us-east-1) and select **Start build** for manual tests.
- EventBridge Scheduler runs one daily build at 09:00 Asia/Kolkata. It uses a dedicated role with only codebuild:StartBuild on the QA project and no automatic retries.
- The runner uses a small Linux build, one concurrent build, a 15-minute timeout, no privileged mode, and seven-day CloudWatch log retention. The runner is embedded in CloudFormation, not fetched from a temporary branch.
- Review `QA_RESULT`, `QA_SUMMARY`, `OTEL_QA`, `PUBLIC_INVENTORY`, `PUBLIC_BROWSER_SMOKE` and `LIGHTHOUSE_DIAGNOSTICS` logs. Failure alarms use the existing operations notification topic. The existing platform health dashboard has QA and disaster recovery metrics.
- Public inventory: registered routes at the deployed revision, bounded HTTP GET checks including Orders. Anonymous mobile browser smoke on non-gated routes only. Home/shop desktop and mobile axe and lab measurements remain separate. Individual blog articles and authenticated workspace flows are not covered.
- Bruno: local fixture and documented public RCS health GET. Lighthouse: offline homepage snapshot, with external requests blocked; lab scores are not real-user performance. k6: isolated loopback/snapshot load only. Trivy: selected public npm and Python dependency manifests. OpenTelemetry: QA span summaries in CloudWatch, not full production application tracing.
- Production CI/CD files, application traffic and access controls are not changed by this stack. Never pass production credentials or execute load tests against live APIs.
- Build compute, logs, queries and alarms can incur charges. No permanent servers, paid WAF, new database or paid observability subscription is required for this QA environment.

The deployed stack sources are `cloudformation.json` (embedded QA runner) and `operations-cloudformation.json` (scheduler, restricted role and alarms). Update through CloudFormation after review. The dashboard is the existing `wecare-platform-health` dashboard, expanded in place; no second dashboard was created.

Backup copy failure notifications do not repair the destination account. Confirm the destination is authorized and in the same organization, and verify its backup vault, service-linked role and KMS policies before testing a copy. Never disable primary backups or weaken vault policies as a workaround.
