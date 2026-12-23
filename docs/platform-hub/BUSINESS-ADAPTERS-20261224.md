# Business adapters, 24 Dec 2026
Code: `ph_comms.py` (shared send guard), `ph_sinch.py`, `ph_plivo.py`, `ph_amadeus.py`, `ph_ecourts.py`, `ph_vcs.py` (GitHub and GitLab), `ph_seo_tools.py`, mounted by `ph_business.py` from `ph_hub.build_gateway(extra_services=True)`. The owner MCP mount leaves `extra_services` off, so nothing here is live there. Tests: `tests/python/platform_hub/test_platform_hub_business.py`, `test_platform_hub_seo_tools.py`. Nothing in these tests or in the probes sends a message, places a call or mutates a remote service.
## Tools
| Tool | Risk | Notes |
|---|---|---|
| `sinch_rcs_message_status` | read | `GET {rcs_api_base}/{project}/messages/{id}` |
| `sinch_rcs_send_text` | write | RCS only, never SMS fallback |
| `sinch_sms_send` | write | only with `PLATFORM_HUB_DIRECT_SMS=enabled` |
| `plivo_account`, `plivo_list_numbers`, `plivo_list_calls` | read | numbers masked, `limit` 1..20 |
| `plivo_list_messages`, `plivo_send_sms` | read, write | only with `PLATFORM_HUB_DIRECT_SMS=enabled` |
| `amadeus_airlines`, `amadeus_locations`, `amadeus_nearest_airports` | read | reference data |
| `amadeus_flight_search` | read | max 3 legs, 10 offers, 330 days ahead, 20 searches per container per hour; billed upstream |
| `ecourts_case_status` | read | always refuses: contract unknown |
| `indexnow_verify_key` | read | fetches `https://wecare.digital/<key>.txt` and compares |
| `indexnow_submit` | write | now refuses unless the hosted key file matches the stored key |
| `schema_generate_jsonld` | read | Organization, Product, BreadcrumbList; validated with the same rules as `schema_audit_url` |
| `seo_audit_site` | read | robots.txt, sitemap(s), up to 20 sampled URLs; status, redirect, noindex, canonical |
| `github_list_repos`, `github_list_pulls`, `github_get_pull`, `github_list_workflow_runs`, `github_list_workflow_files`, `github_get_workflow_file` | read | owners limited to `GITHUB_ALLOWED_OWNERS` |
| `github_create_issue`, `github_comment` | write | dry-run default |
| `gitlab_list_projects`, `gitlab_list_merge_requests`, `gitlab_list_pipelines`, `gitlab_get_ci_file` | read | exact projects from `GITLAB_ALLOWED_PROJECTS`; fails closed |
| `gitlab_create_issue`, `gitlab_comment` | write | dry-run default |
Every write tool is registered only when hub writes are enabled and needs the gateway's signed one-use approval. Sends additionally need a `consent` object, default to `dry_run: true`, and go live only to a number in `PLATFORM_HUB_SEND_ALLOWLIST` (empty = refused).
## Configuration (names only)
Provider hosts and secret ids are configuration, not code, so `scripts/check_provider_allowlist.py` finds nothing new (272 findings before and after).
`SINCH_SMS_SECRET`, `SINCH_RCS_SECRET`, `SINCH_SMS_URL`, `SINCH_RCS_AUTH_URL`, `SINCH_RCS_API_BASE`, `PLIVO_SECRET`, `AMADEUS_SECRET`, `AMADEUS_GATEWAY_URL`, `GITHUB_TOKEN_SECRET`, `GITHUB_ALLOWED_OWNERS`, `GITLAB_TOKEN_SECRET`, `GITLAB_ALLOWED_PROJECTS`, `GITLAB_BASE_URL`, `PLATFORM_HUB_SEND_ALLOWLIST`, `PLATFORM_HUB_DIRECT_SMS`.
## Policy conflict, decided conservatively
`scripts/provider_allowlist.py` limits Sinch SMS to the customer-alert workflow, keeps Plivo off the SMS path ("voice resources only") and sends all other SMS through AWS End User Messaging. The task asked for Sinch SMS and Plivo SMS tools, so they exist and are tested, but they are **off unless `PLATFORM_HUB_DIRECT_SMS=enabled`**. Turning that on is an owner policy decision. The Plivo `Number` read is not in the gate's voice-resource list either; it is an inventory read and is left on.
## Findings from the live checks
- Bing Webmaster: `GetUrlSubmissionQuota` and `GetFeeds` returned HTTP 200 with `siteUrl=https://wecare.digital/` (and the www, scheme-less and slash-less spellings). The "failing" probes were never implemented: `probe_bing` only ran `GetUserSites`, so `url_submission_quota` and `sitemaps` could not pass. They are implemented now. Daily quota 100, monthly 900. Bing lists only `https://wecare.digital/` as a site; its feed list still points at `www.wecare.digital/pages-sitemap.xml`.
- Sinch RCS: the password-grant token exchange returned HTTP 200 and `GET .../messages/<unknown id>` returned HTTP 404 with the stored credential. The 401 in gap G-15 did not reproduce on these two calls, so it likely comes from another path (for example the access API used for templates). A 404 here cannot distinguish "route exists, id unknown" from "route unknown"; confirm with a real message id after the next approved test send.
## Blockers
- eCourts: no API contract in the repo (the secret is a bare key; the only other reference is a public link). `ecourts_case_status` validates the CNR and refuses with "contract unknown". Needed from the owner: base URL, auth scheme, request and response fields.
- GitLab: no credential, project list or base URL exists.
- GitHub hub tools: no token secret exists for the hub (operators use the `gh` keyring).
- Webhook signature checks for Sinch, Plivo and Razorpay stay untrusted until those secrets are rotated; no new code verifies one.
## Owner commands
```bash
# 1. Direct SMS tools (policy decision; default off)
#    set PLATFORM_HUB_DIRECT_SMS=enabled and PLATFORM_HUB_SEND_ALLOWLIST=+91XXXXXXXXXX on wecare-google-mcp
# 2. GitHub read/write tools: create a fine-grained token (read-only, repo scope wecare-digital), then
aws secretsmanager create-secret --name wecare/github-mcp-token --secret-string '{"token":"<paste>"}' --profile wecare-admin
#    set GITHUB_TOKEN_SECRET=wecare/github-mcp-token
# 3. GitLab: name the projects, the API base and the token secret
#    set GITLAB_ALLOWED_PROJECTS=group/project GITLAB_BASE_URL=https://<host>/api/v4 GITLAB_TOKEN_SECRET=<secret id>
# 4. IndexNow: create the key, host the file, store the secret, then verify
#    https://wecare.digital/<key>.txt must contain exactly the key; secret wecare/indexnow {"key": "<key>"}; call indexnow_verify_key
# 5. Re-run the read-only probes
SSL_CERT_FILE=$(python -c "import certifi;print(certifi.where())") python scripts/platform_hub.py --profile wecare-admin probe --service bing-webmaster --service plivo --service sinch --service amadeus
```
