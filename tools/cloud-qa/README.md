# WECARE.DIGITAL cloud QA

This on-demand AWS CodeBuild project is deliberately independent of the production release pipeline and any particular developer's Mac.

## Run from any device

1. Sign in to the authorized AWS account using your approved authentication method.
2. Open [CodeBuild project wecare-cloud-qa](https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/wecare-cloud-qa?region=us-east-1).
3. Select **Start build**. Read the build status and CloudWatch logs. Do not add buildspec, role, image or environment overrides.
4. Look for `QA_RESULT`, `OTEL_QA` and `QA_SUMMARY`. The suite's exit status and individual check records distinguish execution failures from reported findings.

The build is manual, limited to one concurrent small Linux build and 15 minutes, with 7-day log retention. It uses no permanent server, no VPC/NAT gateway, no Docker privileged mode, no S3 artifacts, no paid WAF and no production API credentials. The build role can write only to its own log group.

## Scope

- Public site: anonymous, revision-pinned GET-only observations of home and shop on desktop/mobile. Third-party calls and other URLs blocked. Accessibility findings and lab timings are reported, not a full certification.
- Bruno: synthetic loopback API and a read-only GET to the documented public RCS webhook health endpoint; no credentials or write calls.
- Lighthouse: synthetic loopback fixture plus a bounded, offline capture of the actual public homepage and assets. The snapshot lab scores are not live-network or field measurements; external network requests are denied.
- k6: synthetic fixture plus offline homepage/shop snapshot, two virtual users and ten iterations; no live backend load or capacity assertion.
- Trivy: high/critical dependency findings from public root npm, CI Python and docs-scraper Python manifests for the observed deployed revision. Not a full security audit.
- OpenTelemetry: manual test-operation spans exported to an in-memory exporter and summarized in the QA log with trace IDs and duration. Three saved CloudWatch Logs Insights queries (WECARE Cloud QA/Results, Build summaries, OpenTelemetry traces) provide device-independent review. Queries are run on demand; scan charges may apply. Does not instrument production Lambdas or ship customer data to a telemetry vendor.
- Public package and release downloads are performed only during a build. Selected top-level package versions are pinned; transitive npm resolution is not yet locked in this cloud setup.

CloudFormation source: `cloudformation.json`. The buildspec embeds `run.sh` from the immutable Git commit referenced in the template, so deletion of a Git branch does not break the runner itself. To update, review and commit the script, regenerate the inline buildspec and reference, and update the dedicated stack; never change the production CI or release service role.

CloudWatch logs expire after 7 days. Use your approved internal evidence repository if longer retention is required. This project is a test runner rather than an interactive cloud IDE; source editing continues in GitHub or your chosen development environment.

Compute and log usage can incur AWS charges. Do not schedule or repeatedly run the project without reviewing budget and coverage. Do not use production API credentials or configure production load tests.
