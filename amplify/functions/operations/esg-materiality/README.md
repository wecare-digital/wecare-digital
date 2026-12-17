# wecare-esg-materiality (source mirror)

This directory mirrors the code deployed behind `wecare-esg-materiality:live`
(published version 2, handler `cloud.live.lambda_handler`, python3.12,
CodeSha256 `SZyqzI86ji961Q6OO+uuEXZwIs7sDvwIxllslPwcTkk=`).
`domain.py` and `cloud/live.py` are byte-identical to the files in that
artifact, which contains only those two files.

The function is **not** in `scripts/deploy_all_lambdas.py` `SPECS` or the
delegated list, so release automation does not package or deploy it. Any change
here must be deployed deliberately, and `scripts/check_deployed_source.py` should
be extended to cover it at the same time.

## Open hardening items (not implemented here)

- ESG-specific Cognito groups.
- Evidence ownership metadata, and Admin/Operator-only evidence downloads.
- Per-actor draft quota, with the counter rolled back when the Bedrock call fails.
- Audit rows for evidence upload, evidence download and draft generation.
- Route throttle for `GET /esg/v1/health`.
- Remove dead code in `domain.py`.
