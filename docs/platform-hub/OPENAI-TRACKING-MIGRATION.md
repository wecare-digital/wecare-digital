# OpenAI Ads tracking: one installer
Live read-only audit of GTM web `GTM-TXZ8JT78` (live version 13) and `https://wecare.digital/`:
| Source | Pixel(s) initialised | Debug | Fires on |
|---|---|---|---|
| GTM tag 32 "OpenAI Ads - Base Pixel" | `SeJnm9pfoyex1LyNkDzsbM` | **true** | 6 triggers (All Pages, DOM Ready, custom event, ...) |
| GTM tag 36 "Openai" | `SeJnm9...` and `RQbAvk8osPsNoQvWJBtJWE` | false | 7 triggers |
| Site `_document.tsx` (committed) | `SeJnm9...` | false | once |
| GTM tag 34 "OpenAI Ads - Page View" | none, sends `page_viewed` | | 6 triggers (several `page_viewed` per page) |
`SeJnm9...` is initialised up to three times per page and `page_viewed` can fire several times. Purchases are measured by
`src/lib/openaiPixel.ts` (`order_created`, event id `purchase:<attemptId>`) and by the server sender (same id), so OpenAI can deduplicate.

## Decision
The **site** stays the single installer: first-party, `debug:false`, deferred, no dependency on GTM, and guarded by
`scripts/check_openai_pixel_single_install.py`. GTM stops initialising pixels. Nothing is deleted: tags are paused so rollback is a republish.
The second pixel `RQbAvk8...` is currently live only through GTM tag 36. It moves to the site with the preserved change
(`refs/preserved/openai-pixel-id-2`, patch in `work/preserved/openai-pixel-id-2.patch`), which adds a second `oaiq("init")` behind the same loader.

## Owner check first (cannot be done from code)
Ads Manager > Conversions: confirm `RQbAvk8...` is a data source you want. If not, skip the preserved patch and pause tag 36 anyway.

## Order (no gap)
1. Merge the preserved site change (second `init`, same loader). Brief overlap: `init` runs from site and GTM. Run `scripts/check_openai_pixel_single_install.py`.
2. Print the exact GTM calls and prove the result offline: `python scripts/platform_hub.py --profile wecare-admin gtm-plan --site-pixel SeJnm9pfoyex1LyNkDzsbM --site-pixel RQbAvk8osPsNoQvWJBtJWE`.
   It pauses tags 32 and 36, sets tag 34 to fire once on the Page View trigger, and simulates the audit: expect only `PAUSED_TAGS`.
3. Apply in a GTM workspace with the write tools (needs `PLATFORM_HUB_WRITES=enabled`, a writer identity with Edit/Publish, and one approval per call).
   Preview in Tag Assistant: one `init` per pixel, one `page_viewed`.
4. `gtm_publish_version` after explicit approval. The result names the previous live version: `gtm_rollback` re-publishes it.
5. Re-run `gtm_audit_tracking` with `site_url`: zero errors. Optionally `python scripts/check_openai_pixel_single_install.py --gtm-audit audit.json`.
Rollback: `gtm_rollback` (version 13) and revert the site commit.

## Server-side conversions (the key does not exist yet)
Secret `wecare/openai-conversions-api` `{"api_key": "<key from Ads Manager > Conversions>"}` is absent, so
`lambda_utils.openai_capi` sends nothing. Create it once, without putting the key on a command line:
```bash
aws secretsmanager create-secret --profile wecare-admin --region us-east-1 --name wecare/openai-conversions-api \
  --kms-key-id arn:aws:kms:us-east-1:775261844268:key/9b5b8734-9968-4464-90a9-329dad12c1a9 --secret-string file:///dev/stdin
# paste {"api_key":"..."} then Ctrl-D
```
`infra/razorpay-webhook-role.yml` lists the secret, but the LIVE role policy (`razorpay-webhook-runtime`) does not: apply that
stack change (see OWNER-ACTIONS.md) or the key will never be readable. Then prove it: `openai_ads_validate_events` with `server_validate: true`
(OpenAI `validate_only`, stores nothing), and one real captured Razorpay purchase. Never send synthetic purchases.
Known gaps in the sender, not changed here because it is on the payment path: no `oppref`/`obref` forwarding, and events go to one pixel only.
