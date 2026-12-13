# Shared Request and staff session continuity

Approved scope: both /ws and /workspace use one Request management component. Staff permissions, payment verification, private Vault access and customer phone identity must remain unchanged.

This release candidate adds a protected noindex /ws/request route, navigation/home links, shared Request component, links from indexed Drop Docs into the selected order, and Collect Vault/Log entry points. It also adds bounded owner-matching staff views for order-linked review/referral and captured linked contributions; incomplete index reads are explicitly labelled. Existing invoice/receipt access grants are unchanged. Existing historical request and document limits remain; do not describe this as an unbounded all-orders directory.

Both authenticated shells use the same visible-tab refresh helper. It uses Amplify's existing revocable refresh session and rechecks on return to the tab. The read-only API retry is limited to definitive 401s. Staff bearer tokens remain in sessionStorage; device remembering across browser closes needs a separately audited Cognito device configuration or server-managed session design. No token lifetime, MFA requirement, auth policy or live pool configuration changed. No customer phone or identity change is accepted by the existing profile endpoint. The shared editor also refuses an inconsistent identity response.

Paid Subscribe remains to be implemented against a dedicated catalogue/fulfilment contract, not an invented or reused SKU. No prices or production records modified. Customer receipt projection for linked contributions and complete staff directory/history still require integration. Run mandatory CI and authenticated browser tests before merge; verify actual deployed versions.
