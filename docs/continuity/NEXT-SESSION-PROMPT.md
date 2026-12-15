# Next-session prompt — WECARE.DIGITAL shared-platform closure

Copy the block below into a new session. It reflects `PENDING-AUDIT-20261215.md`.

---

Continue WECARE.DIGITAL shared-platform closure. Repository: `~/wecare-aws/repo`, production branch `wecare.digital`. AWS account 775261844268, us-east-1, via the AWS MCP tools. Read `docs/continuity/PENDING-AUDIT-20261215.md` first. It is the current source of truth for open items. Another agent may be working in the same checkout and account, so check `git status`, open PRs and recent CloudTrail events before changing anything.

Rules:
- Do not rotate, revoke or create credentials, keys or secrets, change non-root connector access, or rewrite Git history. These are deferred by the owner.
- Do not start website redesign or work on the 33 registered projects.
- Make small, reversible PRs. Run `scripts/check_release_contracts.py` before opening each PR. It needs `npm ci`, then `node scripts/guard_braces_depth.cjs && node scripts/guard_minimatch_preprocess.cjs`, and a venv with `requirements-ci.txt`.
- Do not use mocked results as live acceptance. Record PASS, PARTIAL, FAIL, BLOCKED or DEFERRED with evidence in `docs/continuity/`.

Work in this order:
1. **CQ-1:** triage the 52 open high CodeQL alerts (`gh api repos/wecare-digital/wecare-digital/code-scanning/alerts?state=open`), starting with the 28 clear-text-logging alerts in `amplify/functions/`, the DOM XSS in `src/components/TemplateSender.tsx` and the 2 weak-hashing alerts. Fix real leaks with regression checks, and dismiss false positives with a written reason per alert (`scripts/triage_codeql_logging.py`).
2. **P0.4:** confirm the latest Amplify job for `wecare.digital` succeeded. Then confirm a `wecare-cloud-qa` build passed with `QA_EVIDENCE revision=` equal to that job's commit, including the scheduled 03:30 UTC run.
3. **S-2:** probe the unauthenticated PUT, PATCH and DELETE routes on API `zllr9lrg7j` with no credentials and an empty body. Record status codes only. Any 2xx on a non-public route is a defect to fix in its handler.
4. **I-1:** move the first low-risk function group off `wecare-digital-lambda-role` with `scripts/migrate_lambda_scoped_role.py`, one function per PR, verifying the function after each move.
5. Update `PENDING-AUDIT-20261215.md` (or a dated successor) and `SESSION-HANDOFF.md`.

Owner decisions still open: `wecare-user` admin access without MFA (I-2), the account password policy (I-5), the Sinch RCS signing secret (S-3), Security Hub, deleting the 5 orphan CodeBuild roles, the Support plan, Kiro capacity, the Lightsail voice bot, and test accounts, sandbox and recipients for the Cognito, Vault, Razorpay and messaging acceptance. Ask about these. Do not act on them without a yes.

---
