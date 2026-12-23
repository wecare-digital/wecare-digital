> **Status update, 23 Dec 2026:** the published GTM container is now version 14. Tags 32 and 34 are paused and tag 36 inits only `RQbAvk8…`, so the triple init below no longer exists live, and step 3 (removing the `_document.tsx` bootstrap) must NOT be done: tag 36 is guarded by `window.oaiq` and needs that loader. Current decision and owner actions: `TRACKING-OWNERSHIP.md`.

# OpenAI Ads tracking: single-initialisation migration
Findings from the live read-only audit (GTM web `GTM-TXZ8JT78`, live version 13, `https://wecare.digital/`):

| Source | Pixel(s) initialised | Debug |
|---|---|---|
| GTM tag 32 "OpenAI Ads — Base Pixel" | `SeJnm9pfoyex1LyNkDzsbM` | **true** |
| GTM tag 36 "Openai" | `SeJnm9pfoyex1LyNkDzsbM` and `RQbAvk8osPsNoQvWJBtJWE` | n/a |
| Site HTML (`src/pages/_document.tsx`) | `SeJnm9pfoyex1LyNkDzsbM` | false |
| GTM tag 34 "OpenAI Ads — Page View" | none, sends `page_viewed` | n/a |

`SeJnm9…` is therefore initialised three times, `RQbAvk8…` once. No browser or GTM purchase event exists in GTM.
Purchases come from `src/lib/openaiPixel.ts` (`order_created`, event id `purchase:<attemptId>`) and the server sender
(`openai_capi.py`, same id, pixel `SeJnm9…`). OpenAI deduplicates on pixel id + event type + id.

## Owner checks first (cannot be done from code)
In OpenAI Ads Manager > Conversions, confirm which pixel is the active source and whether `RQbAvk8…` receives
or is expected to receive events. Do not install both unless Ads Manager shows both are needed.

## Order (no gap, no double init)
1. GTM workspace change (approval-gated, dry-run first via `gtm_*` write tools):
   - tag 32: set `debug:false`, keep as the one canonical initialiser for `SeJnm9…`; fire once on All Pages.
   - tag 36: pause (its `SeJnm9…` init is redundant). Keep `RQbAvk8…` init only if Ads Manager says it is needed, by moving it into tag 32.
   - tag 34 stays (page_viewed).
   - Preview in Tag Assistant; confirm one `init` per pixel and no double `page_viewed`.
2. Publish the GTM version (explicit approval). Keep the previous version id for rollback (`rollback`).
3. Remove the pixel bootstrap from `_document.tsx` (leave `openaiPixel.ts` purchase calls, they only measure). Deploy normally.
   The loader already returns when `window.oaiq` exists, so during the short overlap the second `init` is the only duplicate.
4. Re-run `scripts/check_openai_pixel_single_install.py` and `audit_tracking`: expect zero errors.

Rollback: re-publish the previous GTM version (step 2 id) and revert the `_document.tsx` commit.

## Server-side conversions
Secret `wecare/openai-conversions-api` JSON `{"api_key": "<official key>"}` does not exist yet. The key must come from
OpenAI Ads Manager. Create it with a customer-managed KMS key, never in a shell history:
```bash
aws secretsmanager create-secret --name wecare/openai-conversions-api --kms-key-id <wecare CMK arn> \
  --secret-string file:///dev/stdin   # paste {"api_key":"..."} then Ctrl-D
```
`infra/razorpay-webhook-role.yml` now lets `wecare-razorpay-webhook-role` read only that secret. Validate with a real captured
Razorpay purchase after deployment; never send synthetic purchases.
