# Website services: production evidence, 2026-12-02

## Read-only provider evidence

AWS CodeBuild build `wecare-payflow-source-gate-20261102:f9ede6e0-e1a5-44a9-8039-474cdc5e271e` verified the actual Meta FLOW_JSON using the bounded, no-redirect CDN reader in `scripts/check_drop_docs_published_flow_live.py`, pinned to WhatsApp Business API v454 and source commit `40f08eec56858d68dc537c576cf7219fac137957`. Build succeeded and the temporary IAM policy used for the pinned readback was removed. No live provider write or charge was performed.

- F008 referral 1933489271340286: semantic SHA-256 `a16d6e2aa1ef52ff5e4444f332745873cc82dad6f336fe6d2116344249e63a66`. Screens REFER, REVIEW, CONFIRMATION. Terminal marker `wd_f008_referral`, schema 1. Fields: referred_name, referred_whatsapp, referral_details, permission_confirmed. Exact published attestation: "I confirm this person agreed to share their details with WECARE.DIGITAL for this referral." The OptIn is required. The native website now uses this attestation, the published phone and details labels, and retains the explanatory restriction against marketing or automatic messaging. The consent version is bumped to `F008-website-sharing-consent-v2`; the v1 approval and client payload must fail closed. Backend field length validation is retained.
- Pickup 2988393421499259: semantic SHA-256 `2b2e5c17b3de13de9a783bc842421f258c3cfadfc21e281407c2697473bfc212`. Actual terminal marker is still `wd_f004_submit_request`, schema 1, fields submission_id, reference_number and note; it does not contain the required pickup fields. It does not match the reviewed corrected JSON in flows/published/request-pickup.json (source raw SHA-256 `9d37ad0dce3cecb09f6788ab54295d954287dad849fd5f2fe220759482c7c6ca`). A published Flow cannot be edited in place.

## Production baseline

Amplify #1003 succeeded. Checkout live 362 and commerce live 245 share the exact ZIP hash `96e7766dba93a9117b3c84d828aaab1f7c125e66833442d345e45b6c705005e3`. The readback build assembled and tested that exact package against the offline native referral/pickup/nonpayment suite. Dues initiation and recovery, Drop Docs upload/payment/publication, F002, F006 and GuardDuty scanning/tagging were rechecked. This is not an authenticated paid capture acceptance.

## Revised channel-specific release policy

The website is an independent native form surface. It never starts the defective WhatsApp Pickup Flow, and its form is not a Meta approval submission.

1. F008: use the exact native consent copy and require the customer to actively check permission for the referred person's details. The deployment approval of the versioned disclosure is an operator action, not the customer's consent. No default-checked input, marketing consent, automatic message, or new third-party contact. The current F008 approval flag only records website disclosure revision v2; no runtime Meta dependency.
2. Website Pickup: independently enable `WEBSITE_PICKUP_ENABLED=PICKUP-website-v1` on the native commerce endpoints and the compatible internal paid-completion receiver only after exact-package acceptance and an authorized paid end-to-end test on an isolated account. The dedicated quote/prepare route proves an authenticated owner and captured original order, and passes the website contract as a server-only argument. Neither a generic cart nor a client-supplied field can select the native rail. A compatible internal completion handshake, frozen server price, provider capture, duplicate/replay guards and original-order receipt remain required.
3. WhatsApp Pickup: leave `PICKUP_SERVICE_ENABLED` and `PICKUP_PUBLISHED_ASSET_SHA_PREFIX` unset until the separate Meta replacement and its independent paid acceptance are verified. Existing historical Meta references remain intact. Fixing or publishing the Meta asset is NOT a blocker for native website Pickup. Already-captured website attempts must still recover and complete even when initiation is disabled.
4. No live provider charge, courier booking, customer message, security change or Meta mutation is implied by this policy. Keep Dues, F003, F002 and F006 live gates unchanged.

Sources: [PR 2765](https://github.com/wecare-digital/wecare-digital/pull/2765), [PR 2766](https://github.com/wecare-digital/wecare-digital/pull/2766), [readback logs](https://console.aws.amazon.com/cloudwatch/home?region=us-east-1#logsV2:log-groups/log-group/$252Faws$252Fcodebuild$252Fwecare-payflow-source-gate-20261102/log-events/f9ede6e0-e1a5-44a9-8039-474cdc5e271e).
