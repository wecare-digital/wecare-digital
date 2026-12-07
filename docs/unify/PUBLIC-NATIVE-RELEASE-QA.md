# Public native release acceptance (separate from web)

**Release blocked** until a distinct approved public app ID matches both compiled app identities, the secure native authentication origin is verified, and real-device tests pass. Current checked-in projects identify Stack CRM; the separate public config is not proof of a distinct binary. Do not reuse CRM IDs, credentials or signing. QA compiles only debug/unsigned simulator artifacts.

The public config bundles out/ in a local WebView. Customer challenge/session requests are relative to the web origin. Prove actual Android WebView and WKWebView reach the approved server with correct cookie/CSRF handling; do not add permissive CORS, copy session cookies, weaken ownership or bypass OTP. No real OTP/payment or customer records in QA.

## Acceptance checklist
- Set the approved WECARE_PUBLIC_APP_ID and WECARE_PUBLIC_IOS_SCHEME, prepare independent platform identities, pass identity preflight and inspect compiled APK/iOS Info.plist. Verify association files.
- Install exact public APK on dedicated isolated emulator, set WECARE_NATIVE_QA_ISOLATED=yes, run python scripts/verify_android_public_webview.py. Repeat with physical Android; retain OS/WebView version, IME, Back, screenshots and launch metrics.
- Attach native/qa/ios/PublicWebViewUITests.swift to the public UI-test target/scheme. Run xcodebuild test in an isolated iPhone simulator; repeat on physical iPhone. Retain xcresult, screenshots and launch measurements. No production provider requests.
- Test phone/tablet/landscape, split screen, fold cover/unfold/real hinge, safe areas, keyboard, active search and expanded menus, hardware Back, cold/warm app links, Share and clipboard. Verify VoiceOver, TalkBack, reduced motion, focus, 200% text and 44px targets where applicable.
- Use synthetic accounts on isolated QA backend: interrupted/slow login, explicit retry, retained form/selection, expiry/logout/account switch, exact menu return, checkout ownership, contribution, failed/malformed grant and no duplicate payment.
- Run at least 3 clean launches per device, Android am start -W plus first visible content and iOS XCTest launch metrics. Record revision/device/OS and median. Actual native device, field performance and Auth evidence remain separate from a green build or browser emulation.
- Keep this PR on hold until evidence is complete. Do not sign, distribute or publish.

The new route validator preserves query/fragment hints for known public routes. Existing Auth/order/checkout parsers remain authoritative. Android Back closes existing menu/share overlays only. Current CRM link handling is retained for known CRM IDs. Unknown native identities do not get public or CRM URL dispatch.

## Independent native project recovery (draft)

The installed CLI does not support `cap sync --config`. The corrected public commands create a fresh external project with the supplied ID and label, use the public configuration as the standard cwd config, and never edit or copy the checked-in CRM project. The CI-only `digital.wecare.publicqa.ci` is restricted to QA (the earlier `digital.wecare.public.ci` is not a valid Android namespace because `public` is a Java keyword). The requested permanent Android application ID and iOS bundle ID are both `wcare.digital` (exact spelling, without the e). The website and existing customer authentication origin remain `https://wecare.digital`. Store availability, signing associations and actual native release approval are not established by choosing this identifier. The local mode retains the approved bundled static export and is **not yet a connected authenticated app**. New native launcher icons and signing/association review remain required.

The separate connected QA prototype uses ordinary platform WebViews on one exact HTTPS origin, never a remote Capacitor bridge. It preserves the existing server-owned cookie/CSRF model without changing Auth, pricing or customer ownership. Synthetic HTTPS origin testing exercises challenge, wrong CSRF, HttpOnly cookies, session and logout. The connected preview is CI-only, debug-only and deliberately blocks off-origin resources. It is **not** an approved replacement for the bundled public shell: production architecture, external payment/provider links, full native features, deep links, actual Auth on isolated service backend, app-store review and physical devices still require approval and verification. No real OTP or payment in QA. Never use a QA CA in a release binary. No signing or distribution.

### Selected identity (2026-12-07)

Use `WECARE_PUBLIC_APP_ID=wcare.digital` and `WECARE_PUBLIC_IOS_SCHEME=App` for the independent public project, with `WECARE_PUBLIC_NATIVE_QA` unset or `no`. Existing CRM and the CI-only package remain unchanged. A mismatching environment ID is rejected. The Android and Apple association files remain untouched until the actual signing certificate and Apple team are verified; do not publish placeholder associations or redirect the authentication origin to the bundle ID.
