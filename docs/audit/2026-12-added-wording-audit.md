# Added wording audit (2026-12)

Scope: user-visible strings in `src/` and `content/` that differ between the pre-V6 production commit `0ef924902` and `6fd6b56ad` (HEAD of `fix/public-page-compliance` before this change). Method: every quoted string and JSX text node in `.ts` and `.tsx` files at HEAD was compared with the set of strings present anywhere in `src/` and `content/` at `0ef924902`; each hit was then traced with `git log -S`. Line numbers refer to `6fd6b56ad`. Rule applied: revert to the pre-V6 wording or remove. Shared components add glyph and state only. Icon-only aria-labels keep minimal wording (Copy, Close, Clear).

`content/` and `src/content/` contain no added strings. Strings named in the request that are already absent at `6fd6b56ad` (the Vault labels "Download failed, try again", "Cart has other items, review cart", "Cart changed, retry checkout") were removed by earlier merges and are not present anywhere in `src/`, `scripts/` or `tests/`.

"Nothing has been charged" appears 12 times in `CartPage.tsx`, `GetPage.tsx` and `PayFlow.tsx`. Each was present at `0ef924902` (same counts), so those are original and kept. The one added use, in `LegalAcceptanceStep.tsx`, is listed below.

## Removed legal strings (V13 legal acceptance)

The step now shows only "I agree to the Terms", "I acknowledge the Privacy Policy" (each with its document link) and the button label. Gate logic is unchanged. Introduced by #3104 (`047bdd34d`), #3115 (`1908cf9eb`), #3118 (`12581d915`).

| File:line (6fd6b56ad) | String | Introduced | Action |
|---|---|---|---|
| `src/components/LegalAcceptanceStep.tsx:12` | We use these details to verify your identity, manage your account and provide services. | #3115 | Removed (`PrivacyNotice` component deleted) |
| `src/components/LegalAcceptanceStep.tsx:13` | We use these details only to handle this request and contact you about it. | #3115 | Removed |
| `src/components/LegalAcceptanceStep.tsx:14` | We use these details to process your order and support you. Read our Privacy Policy. | #3115 | Removed |
| `src/components/LegalAcceptanceStep.tsx:51` | Your session has expired. Sign in again to continue. | #3104 | Removed (generic "Try again") |
| `src/components/LegalAcceptanceStep.tsx:54` | The Terms or Privacy Policy changed. Reload this page and review them again. | #3104 | Removed (generic "Try again") |
| `src/components/LegalAcceptanceStep.tsx:56` | Complete your customer details first. | #3104 | Removed (generic "Try again") |
| `src/components/LegalAcceptanceStep.tsx:57` | We could not record this. Nothing has been charged. Try again. | #3104 | Removed (generic "Try again") |
| `src/components/LegalAcceptanceStep.tsx:63` | Review Terms and Privacy (heading) | #3104 | Removed |
| `src/components/LegalAcceptanceStep.tsx:64-67` | Step list rendered from `CHECKOUT_LEGAL_STEPS` | #3104 | Removed |
| `src/lib/legalDocuments.ts:22-28` | Sign in / Complete required customer information / Review Terms and Privacy / Record acceptance / Continue to your service | #3104 | Constant deleted |
| `src/components/LegalAcceptanceStep.tsx:69-72` | Read the Terms and Privacy Policy, then confirm to continue. | #3104 | Removed (links moved into the two checkbox labels) |
| `src/components/LegalAcceptanceStep.tsx:75` | I agree to the Terms. | #3115 | Kept as "I agree to the Terms" (no period) |
| `src/components/LegalAcceptanceStep.tsx:79` | I acknowledge the Privacy Policy. | #3115 | Kept as "I acknowledge the Privacy Policy" (no period) |
| `src/components/LegalAcceptanceStep.tsx:81` | Agreeing to the Terms is your consent to the contract. Acknowledging the Privacy Policy confirms you have read the notice; it is not consent to optional processing. | #3115 | Removed |
| `src/components/LegalAcceptanceStep.tsx:84` | Accept and continue | #3104 | Kept (button label) |
| `src/components/LegalAcceptanceStep.tsx:85` | Not now | #3104 | Replaced by the existing "Cancel" |
| `src/components/cart/CartPage.tsx:1305` | Review and accept the Terms and Privacy Policy to continue. | #3104 | Removed (notice cleared) |
| `src/components/cart/CartPage.tsx:1986` | Terms and Privacy accepted. Choose Checkout to continue. | #3104 | Removed |
| `src/components/orders/WebsiteNonpaymentJourney.tsx:85` | Review and accept the Terms and Privacy Policy to continue. | #3104 | Removed |
| `src/components/orders/WebsiteNonpaymentJourney.tsx:110` | Terms and Privacy accepted. Submit again to continue. | #3104 | Removed |
| `src/components/cart/CartPage.tsx:1994`, `src/pages/auth.tsx:366`, `src/components/public/AuthCustomerProfileReview.tsx:73`, `src/components/public/AppointmentPlanner.tsx:198`, `src/components/orders/WebsiteNonpaymentJourney.tsx:116` | `<PrivacyNotice />` paragraph placements | #3115 | Removed |

Docs and contract updated to match: `docs/design/foundation/acceptance/v13-legal-acceptance.md`, `scripts/check_legal_acceptance_contracts.cjs`.

## Other added strings

| File:line (6fd6b56ad) | String | Introduced | Action |
|---|---|---|---|
| `src/components/orders/OrdersPage.tsx:591` | Search loaded orders (label) | #3118 | Now "Search" |
| `src/components/orders/OrdersPage.tsx:592` | Order number or status (loaded orders) (placeholder) | #3118 | Removed |
| `src/components/orders/OrdersPage.tsx:607` | No loaded orders match your search. Load more orders to search older ones. / No orders yet. | #3118 | Removed (table default) |
| `src/components/orders/OrdersPage.tsx:741` | Orders pages (pagination aria-label) | #3118 | Component default "Pagination" |
| `src/components/ContactLocation.tsx:601` | Interactive map unavailable + Trying the basic map. You can retry the interactive map. | #3127 (`8113b8d8f`) | Original message "Map could not load. Trying the basic map." |
| `src/components/ui/ContextualFeedback.tsx:8-11` | Saved successfully / Processing request / Retry request / Copy order number; subtitles Success, In progress, Action required, Copied, Information, Notice | #3098, #3102 | Defaults are the pre-V6 action texts ("Done.", "Processing…", "Couldn't complete. Try again."); subtitles removed |
| `src/components/ui/ContextualFeedback.tsx:38` | Dismiss action feedback | #3098 | Now "Close" |
| `src/components/ui/ContextualFeedback.tsx:65` and call sites | Copied / Copy failed | #3102 | Visually hidden announcer keeps the canonical notices from `lib/publicActionNotices.ts` (present at `0ef924902`). Copy buttons no longer swap their label, see "Copy button feedback" below |
| `src/hooks/useContextualFeedback.ts:13-17` | Saving, Saved, Request sent, Updating, Updated, Correction required, Checking payment, Payment received, Verification pending | #3102 | All map to the pre-V6 action texts |
| `src/hooks/useInlineNotice.tsx:59` | Subtitles Success, Notice, Check and retry, Action required | #3102 | Removed |
| `src/pages/checkout/status.tsx` | Subtitle fallback "Payment verified" | #3127 | Removed (original `copy.note` only) |
| `src/components/workspace/platform/CorsSettings.tsx:150` | Applying / Applied / Not applied | #3102 | Removed (button keeps "Apply to APIs" and the shared glyph) |
| `src/components/orders/SubmitRequestJourney.tsx:497` | Payment could not be started. Check your connection and try again. You have not been charged. | #3102 | Pre-V6 failure text "Couldn't complete. Try again." |
| `src/components/BlogIndexView.tsx:150-151` | Title and subtitle split of the existing messages; "Loading the full archive" | #3126 | Original single messages restored |
| `src/components/get/GetPage.tsx:539` | Could not check access | #3127 | Removed (shows the original error text) |
| `src/components/get/GetPage.tsx:596` | aria-label reordered and "Preparing download" | #3127 | Original aria-labels restored |
| `src/components/get/GetPage.tsx:615` | Subtitle "Payment recorded. Confirming access. No additional payment is needed." made visible | #3127 | Back to the original disabled-button aria-label (not visible text) |
| `src/components/get/GetPage.tsx:624,640` | Checking current price… / Checking price… | #3127 | Removed (no progress text) |
| `src/components/get/GetPage.tsx:655` | Download unavailable / Checkout unavailable | #3127 | Removed (original `feedback.message` only) |
| `src/components/workspace/commerce/Orders.tsx:375` | Could not load documents and status history for this order. Reopen it to retry. | `11cc67e3c` | Removed |
| `src/components/workspace/pay/PayFlow.tsx:1667` | Config not saved: browser storage unavailable | `11cc67e3c` | Failure uses the canonical `publicActionText( 'failure' )` notice from `lib/publicActionNotices.ts`; the success text `Config saved` is original |
| `src/components/workspace/pay/PayFlow.tsx:1195`, `service/WhatsAppServiceLogs.tsx:94`, `whatsapp/templates.tsx:698` | Original single sentence split into EmptyState title and description | #3118 and others | Original single sentence restored |
| `src/components/workspace/customers/ManageData.tsx:293,383` | No duplicate groups / No data exceptions with descriptions | #3118 | Removed (nothing shown when empty, as before) |
| `src/components/TemplateSender.tsx:884,936,1098` | Close template sender / Clear recipient list / Clear header media (icon-only aria-labels) | #3116 | "Close" / "Clear" |

## Checked and kept

- Icon-only and table `aria-label` / caption names added when tables moved to the shared `Table` (for example "Pending dues", "Estimated cost by channel", "Call logs", "Registered push devices"). These are accessible names for existing visible headings and are not rendered as text.
- `src/components/greenLedger/GlTable.tsx` header labels "Result", "Value", "Entry" are `hideHeader` accessible-only column names. No Green Ledger help text was added; the diff shows only markup and `data-wc-action` changes.
- Title/description splits that use only words already present at `0ef924902` (Push "No devices registered", Vault logs, contact cleanup, scheduled messages, Orders "No orders found").
- Internal design reference pages (`src/components/workspace/platform/DesignReference.tsx`, `PublicDesignReference.tsx`, `ReferenceSpecimens.tsx`) contain explanatory sample text. They are staff and developer reference pages with no customer path and are left as documentation.
- "Close modal" (Modal close button) is the pre-V6 public label and is unchanged.

## Contact "shared task-container background"

The screenshot is not available and no element on the Contact page or in `ContactLocation.tsx` is named or styled as a shared task container. The only shared elements on that page are the map frame and the Get directions action. No change was made; please re-send the screenshot or the selector to identify it.

## Merge with `wecare.digital` (`dcee5ca2e`)

- #3140 and #3141 removed the standalone privacy notice and outer task panels. This branch's `LegalAcceptanceStep` was kept: it shows only the two checkbox labels and the button. Main's heading "Review Terms and Privacy", the step list and "Read the Terms and Privacy Policy, then confirm to continue." are not present.
- Main's copy feedback texts "Copied" and "Copy failed" are not present. Copy buttons keep their original label and show state with the shared glyph only (see "Copy button feedback").
- Main's icon-only labels "Dismiss message", "Close invoice detail", "Remove participant", "Remove button", "Close customer details" (Workspace pages), "Cancel reply" and "Remove item" are not present. The minimal "Close" and "Remove" stay. "Close customer details" in `ws/customers/CustomerList.tsx` is the original `0ef924902` label and is kept.
- Where both sides migrated the same Workspace buttons, this branch's shared `Checkbox`, `Switch` and `ConsentField` usage was kept.

## Copy button feedback (`Done.` and `Couldn't complete. Try again.`)

Each occurrence was compared with `git show 0ef924902:<path>`. At `0ef924902` none of the copy buttons below changed their text, so the label stays original and the result is shown by the shared check or alert glyph (`Button` `status="done|failed"`, or `FieldGlyph`) plus the visually hidden `CopyAnnouncer`, whose strings come from `lib/publicActionNotices.ts`.

| File | Original at `0ef924902` | Decision |
| --- | --- | --- |
| `src/components/ContactCardBubble.tsx` | `Copy` | Label `Copy`, glyph state |
| `src/components/PublicShare.tsx` | `Copy link`, chevron | Label `Copy link`, trailing chevron becomes check or alert glyph |
| `src/components/security/TotpSetup.tsx` | `Copy key` | Label `Copy key`, glyph state; failure message `Copy failed. Select the key and copy it manually.` is original |
| `src/components/workspace/messaging/Links.tsx` | icon button, `title="Copy"`, `aria-label="Copy link"` | Same attributes, icon swaps to check or alert glyph |
| `src/components/workspace/whatsapp/calling.tsx` | `Copy` | Label `Copy`, glyph state |
| `src/components/workspace/whatsapp/groups.tsx` | `Copy` | Label `Copy`, glyph state, announcer added |
| `src/lib/publicActionNotices.ts` | `Done.` / `Couldn't complete. Try again.` | Kept, present at `0ef924902` |
| `src/api/domains/platform.ts:591` | `Done.` | Kept, present at `0ef924902` |
| `src/components/greenLedger/*` (4 files), `workspace/seo/Tools.tsx:118` | `Done. ` prefix / `Done. Google has been notified...` | Kept, present at `0ef924902` |
| `src/components/workspace/pay/PayFlow.tsx:1667` | `Config saved` only | Success text kept; failure uses the canonical notice, see table above |

## Guard

`scripts/check_action_ui_contracts.cjs` now fails if the removed feedback, Orders search and Contact map strings return. `scripts/check_legal_acceptance_contracts.cjs` fails if the legal explanatory text, `PrivacyNotice` or the step list return. It also covers `WebsiteNonpaymentJourney.tsx` and fails on "Review Terms and Privacy", "then confirm to continue" and the Terms and Privacy labels with a trailing full stop.

Follow-up: retain the removal of standalone privacy notices, headings and explanatory copy. A stale document response clears both checkboxes and changes the existing primary action to the existing “Try again” label; only a user click reloads the static export. A profile-required response returns checkout to its existing profile editor (or uses the existing “Complete customer details.” validation text when no callback is available). No automatic acceptance, submission or payment retry is introduced. User-triggered reload may discard unsaved input; live recovery acceptance is still required.
