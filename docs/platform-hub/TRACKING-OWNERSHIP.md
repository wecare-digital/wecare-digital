# Tracking ownership

Verified read-only on 23 Dec 2026. Nothing was published to GTM.

## What is live

| Evidence | Finding |
|---|---|
| `curl https://wecare.digital/` | One OpenAI loader and one `oaiq("init",{pixelId:"SeJnm9pfoyex1LyNkDzsbM",debug:false})` in the HTML head. One Meta `fbq('init')`. |
| Public `https://www.googletagmanager.com/gtm.js?id=GTM-TXZ8JT78` (published container, `version` 14) | Tags 29 (Google tag), 30 (GA4 event), 32 (OpenAI base) and 34 (OpenAI page view) are `__paused`. Active: tag 3 (Google tag `AW-18396505964`) and tag 36 (Custom HTML). |
| Tag 36 body | `window.oaiq&&(oaiq("init",{pixelId:"RQbAvk8osPsNoQvWJBtJWE",debug:!1}),oaiq("measure","page_viewed",{...}))`. It has no loader and does nothing when `window.oaiq` is missing. |
| GTM API | Not readable from this session: the available gcloud token lacks Tag Manager scopes (403 `insufficientPermissions`). The public `gtm.js` is the published version only; workspace drafts are not visible. |

The duplicate reported earlier (`SeJnm9…` initialised in tags 32 and 36 and in `_document.tsx`, plus `debug:true` in tag 32) is already gone from the published container: version 14 has no `SeJnm9…` init and tag 32 is paused. Every pixel ID is now initialised once.

## Decision

The site source owns the OpenAI loader. GTM owns nothing that loads a script.

| Piece | Owner | Why |
|---|---|---|
| `oaiq` loader and `init` of `SeJnm9…` (primary pixel) | `src/pages/_document.tsx` | Loads before any GTM tag, so early `measure` calls queue. Tag 36 depends on `window.oaiq`. OpenAI says to install the SDK once and `init` each pixel. |
| `init` of `RQbAvk8…` and the `page_viewed` event | GTM tag 36 | Already live. Keeping it there avoids a second source of the same init. |
| Commerce events (`contents_viewed`, `items_added`, `order_created`) | `src/lib/openaiPixel.ts` through `metaPixel.ts` | Fired from app state, not from page loads. |
| Server purchase (Conversions API) | `razorpay-webhook` + `lambda_utils/openai_capi.py` | Captured payments only, id `purchase:<paymentAttemptId>`. |

**The source-side loader was not removed.** Removing it would stop tag 36 from firing, because the tag is guarded by `window.oaiq`. `scripts/check_openai_pixel_single_install.py` still passes (one loader, distinct pixel IDs, `debug:false`).

## Why there is no source change

A source change would add `RQbAvk8…` or delete the loader. The first would double-initialise it while tag 36 is live, and the second would break tag 36. Both need a GTM publish, which needs the owner.

## Risks to settle with the owner

1. **Which pixel is primary.** Browser `measure` calls go to every initialised pixel. The server sender posts to one pixel (`SeJnm9…`). OpenAI dedupes on pixel ID + event name + id, so `RQbAvk8…` receives browser `order_created` with no server twin. If both pixels feed one campaign, purchases can be counted twice in Ads Manager. If only `SeJnm9…` should count purchases, change `measure` in `openaiPixel.ts` to `measureSingle` for it. That is a source change and is not made here until the owner confirms the pixel roles.
2. **Consent.** See `CONSENT-GOVERNANCE.md`. The Meta and OpenAI pixels load only after Advertising consent from the banner (24 Dec 2026).
3. **Server key.** `wecare/openai-conversions-api` does not exist and the webhook role needs `GetSecretValue` on it. Until then no server purchase is sent. See `OPENAI-TRACKING-MIGRATION.md`.
4. **GA4 is paused.** Tags 29 and 30 are paused, so GA4 receives no data today.

## GTM actions for the owner

Nothing in the live container is wrong enough to need a change today. Do these only if the owner wants them:

1. In the GTM workspace, confirm tag 36 fires once per page load. Preview in Tag Assistant and confirm one `init` per pixel and one `page_viewed` per page.
2. Delete the paused tags 32 and 34 (they are redundant with tag 36 and with the source loader). Creating a new version and publishing it needs explicit owner approval. Keep version 14 for rollback.
3. If the owner prefers one place for all OpenAI initialisation, the alternative is: add `oaiq("init",{pixelId:"RQbAvk8osPsNoQvWJBtJWE"})` to `_document.tsx`, and in the same release window pause tag 36's init. That must be sequenced (source deploy and GTM publish together), so it is not done here.
4. Reconnect GA4 now that the consent UI exists, when the owner is ready (tags 29 and 30 are paused; with every consent signal denied the Google tag sends nothing anyway).

## Guards

- `scripts/check_openai_pixel_single_install.py` runs in PR checks when `_document.tsx` changes.
- `scripts/check_legal_acceptance_contracts.cjs` asserts `debug:false` in the source.
- Never put the Conversions API key, the Meta dataset ID, or any secret in browser code.
