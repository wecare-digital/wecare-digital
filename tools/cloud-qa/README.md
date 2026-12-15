# WECARE.DIGITAL daily cloud QA

The existing daily schedule runs at 09:00 Asia/Kolkata. Use normal manual StartBuild for a one-off check; do not override role, image, buildspec or evidence.

The runner selects the latest successful Amplify production job, reads its exact private build-evidence.json (ten-digit zero-padded job ID), verifies full commit and Next build ID, then strips AWS credentials before installing dependencies and running tests. All four live revision checks verify Home's build identity. Before downloading tools, a credential-free GET preflight checks the same private build identity with bounded propagation retries. A mismatch, malformed identity or unavailable Home fails closed with a categorical reason; it is not reported as a passed QA run. Subsequent checks retain their identity guard and report only a safe categorical identity reason. Never restore the removed public revision endpoint.

Only the QA role has the narrowly scoped read-only branch ListJobs, build-evidence object GetObject and S3-context-limited KMS decrypt permissions, in addition to its existing log permissions. No production writes, Secrets Manager, customer-table permissions or general S3 reads. All 12 checks, the daily schedule and failure notification remain enabled. Anonymous browser checks are read-only; Lighthouse/k6 snapshots and offline business regressions use local synthetic fixtures, not live payments or real customer logins.

The CloudFormation template embeds run.sh and checks its SHA-256. Keep the source and deployed template aligned; use a normal CloudFormation update and check the actual runner digest. Log retention is seven days. Full CodeBuild success is distinct from template validation and does not replace authenticated/provider acceptance.
