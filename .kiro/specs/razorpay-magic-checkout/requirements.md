# Razorpay Magic Checkout requirements
Status: implemented and live for all 32 active products since 18 Dec 2026. Reflects the code on `wecare.digital`. No secret values appear here.
## Scope
Website cart purchases only. Dues, top-ups, WhatsApp, Drop Docs, service requests, Vault, invoices and native apps stay on Standard checkout.
## Requirements
- **REQ-1 Server decides.** Magic is used only when `WEBSITE_MAGIC_CHECKOUT_ENABLED` is exactly `true` and the single cart product id is in `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`. The browser never decides. Unset, empty or any other value means Standard.
- **REQ-2 Single item.** The frozen snapshot has exactly one line with quantity 1. Anything else is Standard.
- **REQ-3 Amount integrity.** The Razorpay order carries one `line_items` entry priced at the exact charged amount, so `line_items_total == amount`. Prices never come from the browser.
- **REQ-4 Settlement unchanged.** Payment attempt, WD-PAY reference, snapshot hash, binding, verify-callback and webhook settlement behave as before. `checkoutMode` stays `WEBSITE_RAZORPAY_STANDARD`.
- **REQ-5 Fail to Standard.** If the Magic line cannot be built or validated locally, the order is created as Standard before any request is sent, so a second payable order cannot be created.
- **REQ-6 Browser opt-in.** The browser passes `one_click_checkout: true` only when the prepare response says `checkoutVariant: "magic"`.
- **REQ-7 Webhook hardening.** The dedup claim fails closed (DynamoDB error answers 500 so Razorpay retries). `payment.authorized` and `payment.pending` store Razorpay's own entity after an authenticated readback. Merged in #3545 and #3550.
- **REQ-8 No new infrastructure.** No new AWS resources, routes, tables, IAM or secrets.
- **REQ-9 Rollback by flag.** Emptying either variable returns the next prepare to Standard. In-flight Magic orders still settle.
## Accepted risk
The webhook signing secret was exposed in git history. Owner-accepted risk, rotate after project completion (tracked).
