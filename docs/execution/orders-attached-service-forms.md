# Attached Orders service forms — draft implementation

Approved Request dropdown names and order are unchanged. Submit Request retains the existing dedicated authenticated F004 form, owner-checked quote, website checkout and durable receipt. All other actions open a branded attached card or a read-only view.

| Action | Form fields / action | Website readiness |
| --- | --- | --- |
| Request Amendment | Existing request, change requested (300 chars) | Preview only; requires dedicated paid website service contract |
| Drop Docs | Note (300 chars), document picker | Preview only; requires secure upload, verified ownership and payment-gated completion |
| Vault | Owner-verified eligible file selection | Preview only; never accepts arbitrary file IDs or guesses file entitlements |
| Track | Note (300 chars) | Preview only; existing non-payment tracking handoff remains explicit |
| Pickup Request | Pickup address (500 chars), date, window, items | Preview only; paid website request fulfilment needs implementation |
| Leave Review | Topic and idea | Preview only; explicit existing review invitation remains available |
| Subscribe | Verified number, existing CheckoutProfile name, username, organisation, job title and address | Reuses authenticated profile API and existing form validation |
| Referral | Request referral details | Existing explicit authenticated invitation; no payment |
| View Response | Linked order, owner-checked published F004 responses | Existing summaries API |
| Review & Pay | Verified outstanding invoices, single-invoice selection and amounts | Read-only; Pay disabled until invoice-bound website payment exists |
| Contribute | Contribution review | Existing website checkout; authoritative price at checkout |

No new payment, upload, staff response, or fulfillment APIs are introduced. Preview fields are disabled so customers cannot accidentally enter sensitive data that the service cannot yet submit. No paid service starts a WhatsApp payment. The only WhatsApp handoffs are explicit legacy non-payment actions. Do not merge or deploy this draft as complete until all website-specific submission/payment integrations are implemented and tested.

## Verification
- Confirm row-selected order stays linked, hash entry requires an owned loaded order, and closing clears selection.
- Confirm opening a form does not send an invitation or initiate payment.
- Confirm no changes to Submit Request's payment/recovery contract and no change to account-level invoice ownership checks.
- Confirm existing contribution checkout owns the quote and profile writes use the authenticated profile API.
- Test unavailable, expired and empty states, responsive layout, keyboard focus and payment-disabled previews.
