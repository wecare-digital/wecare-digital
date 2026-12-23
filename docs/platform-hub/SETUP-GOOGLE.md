# Google setup (state as of 2026-12-23)
Project `wecaredigitalbw` (756034744787), existing pool `wecare-platform-pool`, AWS account `775261844268`.
No pool was created and no APIs were enabled here; both existed. No service-account key was created.

## Done (applied, verifiable with the commands in OWNER-ACTIONS.md)
| Item | Value |
|---|---|
| AWS provider | `wecare-platform-pool/providers/aws-lambda`. Condition: `assertion.account=='775261844268' && attribute.aws_role=='wecare-google-mcp-role'` |
| Impersonation | `roles/iam.workloadIdentityUser` on `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` for `principalSet://.../attribute.aws_role/wecare-google-mcp-role` only |
| GitHub provider | `wecare-platform-pool/providers/github-actions`. Condition: repository id `1342943014` + `wecare-digital/wecare-digital` + environment `production` |
| GitHub service account | `wecare-ci-check@...`: **no project roles**. May be impersonated only by that repository id |
| GitHub environment | `production`: required reviewer, deploys only from branch `wecare.digital` |
| GitHub variables | `GCP_WIF_PROVIDER`, `GCP_CHECK_SERVICE_ACCOUNT` (resource names, not secrets) |
| AWS | stack `wecare-google-mcp` (CMK, table, log group, role `wecare-google-mcp-role`); secret `wecare/google/mcp-oauth` holds only `client_secret` |
`scripts/setup_google_wif.sh` records all of the above and is idempotent (`--apply` to re-run).

## Two Google identities, on purpose
* **Reads** use the owner's OAuth consent (`tagmanager.readonly` and the GA4/Search Console/Ads read scopes). The
  owner `wecare.digital.bw@gmail.com` has Publish rights in GTM, but the token can only read.
* **Writes** (off by default) use the WIF service account, never the owner token, with only the one scope each tool needs.

## GTM permissions found (read from the Tag Manager API)
| Identity | Account | Web 261596462 | Server 266564216 |
|---|---|---|---|
| `automation@` (key stored in `wecare/seo/google-oauth`) | **admin** | **publish** | read |
| `wecare.digital.bw@gmail.com` | admin | publish | publish |
| `manish@wecare.digital` | admin | publish | read |
| `wecare-google-mcp@` | **not a user yet** | | |
The stored `automation@` key can publish the live site container. Treat it as high privilege: rotate it, after this project is validated.

## Owner actions in Google (UI only, GTM has no gcloud role)
1. Only if you want WIF reads or writes: tagmanager.google.com > Admin > User management > add
   `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com`: Account **User**, containers `GTM-TXZ8JT78` and `GTM-NPR6TB98` **Read**.
   Raise to Edit/Publish only for the minutes a write runs.
2. OAuth consent screen: add scope `https://www.googleapis.com/auth/tagmanager.readonly` (a sensitive scope; it needs listing even for an owner-only app in Testing).
3. OAuth client `WECARE.DIGITAL`: authorised redirect URI `https://wecare.digital/api/integrations/google/oauth/callback` (already registered).
