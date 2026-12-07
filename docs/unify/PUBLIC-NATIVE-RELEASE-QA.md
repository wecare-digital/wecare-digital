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
