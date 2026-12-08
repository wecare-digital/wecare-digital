# Public accessibility release acceptance

Scope: customer-facing website and owner-checked Vault, including Home, search, forms, legal navigation, checkout and order journeys. Internal staff workspace styling and backend authority are unchanged.

Target WCAG 2.2 AA; not a conformance claim. Preserve brand lime and forest ink. Neutral #52635A defines essential form and search boundaries (5.91:1 on #F3F9E0); forest focus outlines and the existing 24px internal mark supplement the lime active edge. Keep clear error text and non-colour cues, forced colours, and reduced motion.

The complete existing full-acceptance suite must run against the exact merge candidate: Chromium, WebKit and Firefox desktop/phone/tablet/landscape/fold profiles; Chromium hinge/stress; axe; synthetic payment, Auth and responsive interactions. No real OTPs, uploads, payments or private records. The added synthetic code phase validates copy/paste and error focus; the 320 CSS-pixel text-spacing test is an emulation, not actual browser zoom. The skip link, footer accessibility feedback and visibility of focused controls must be checked.

Manual acceptance still required: keyboard-only end-to-end journeys; NVDA with Chrome/Firefox, Narrator/Edge, VoiceOver/Safari and iOS, TalkBack/Android, native WebViews, physical foldable and landscape; actual 200% text resizing and 400% zoom; accessible upload and third-party payment controls; translated names and reading order. Record device/browser/AT versions, exact revision, evidence, failures and remedies. Do not claim a pass for unavailable devices or untested provider flows.

Performance baseline: production Amplify #1223, ded8539866d17d953ba405e15def02832a74c412, private built asset report: 45 routes, 90 assets, no audit issues. Home initial declared JS 205050 gzip bytes, CSS 53375 gzip bytes, font 351777 gzip bytes. These are build-time compressed sizes, not actual network transfer or Core Web Vitals. Existing revision-pinned Production public performance observation workflow measures lab behavior; field LCP/INP/CLS require real-user evidence. Keep future optimizations evidence-led.

Public accessibility statement is on Contact with the existing support email. It does not assert WCAG conformance.
