# WECARE.DIGITAL cloud QA

This on-demand AWS CodeBuild project is deliberately independent of the production release pipeline and any particular developer's Mac.

## Run from any device

1. Sign in to the authorized AWS account using your approved authentication method.
2. Open [CodeBuild project wecare-cloud-qa](https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/wecare-cloud-qa?region=us-east-1).
3. Select the successful active Amplify production job and retrieve its matching private build evidence JSON from the account-owned diagnostics bucket. Start the QA build with only `PUBLIC_QA_EVIDENCE_JSON` set to that JSON via the approved operator start-build interface. Do not add buildspec, role, image or other environment overrides. The QA role remains logs-only. Read the build status and CloudWatch logs.
4. Look for `QA_RESULT`, `OTEL_QA` and `QA_SUMMARY`. The suite's exit status and individual check records distinguish execution failures from reported findings.

The build is manual, limited to one concurrent small Linux build and 15 minutes, with 7-day log retention. It uses no permanent server, no VPC/NAT gateway, no Docker privileged mode, no S3 artifacts, no paid WAF and no production API credentials. The build role can write only to its own log group.

## Scope

- Public site: anonymous, revision-pinned GET-only observations of home and shop on desktop/mobile. Third-party calls and other URLs blocked. Accessibility findings and lab timings are reported, not a full certification.
- Bruno, Lighthouse and k6: isolated synthetic loopback fixture, no load testing of live services.
- Trivy: high/critical dependency findings from public root npm and CI Python manifests for the observed deployed revision. Not a full security audit.
- OpenTelemetry: manual test-operation spans exported to an in-memory exporter and summarized in the QA log. Does not instrument production Lambdas or ship customer data to a telemetry vendor.
- Public package and release downloads are performed only during a build. Selected top-level package versions are pinned; transitive npm resolution is not yet locked in this cloud setup.

CloudFormation source: `cloudformation.json`. The buildspec fetches `run.sh` from the immutable Git commit referenced in the template. To update, review and commit the script, then update that reference and the dedicated stack; never change the production CI or release service role.

CloudWatch logs expire after 7 days. Use your approved internal evidence repository if longer retention is required. This project is a test runner rather than an interactive cloud IDE; source editing continues in GitHub or your chosen development environment.

Compute and log usage can incur AWS charges. Do not schedule or repeatedly run the project without reviewing budget and coverage. Do not use production API credentials or configure production load tests.
