# Unified website checkout: isolated provider acceptance gate

Status: NOT activated. No approved isolated account, fixture identity or test credentials were available in the 2026-11-30 production metadata check. Synthetic browser fixtures are not provider acceptance.

## Credential boundary

- A credential owner must generate Razorpay test-mode credentials and a separate test webhook secret in the provider dashboard. Enter values only at hidden prompts or the approved secret manager. Never paste them into chat, source, logs, command arguments or production configuration.
- Run `python scripts/update_razorpay_secret.py validate-test` from a trusted operator environment. It verifies the test-mode key prefix and read-only API authentication without creating an AWS client or writing a secret. Authentication alone does not prove checkout isolation.
- Do not use the production rotation actions for a sandbox. In particular do not replace `wecare/razorpay/api` or `wecare/razorpay-webhook`, and do not reuse a production webhook endpoint for test events.

## Before any test order or callback

1. Approve a non-production AWS account or demonstrably isolated test deployment. Record the AWS account, API origin, deployed source SHA, package hashes, test provider mode and secret references (not secret values).
2. Provision dedicated fixture customers, authentication/session configuration, payment-attempt, commerce-key, order, invoice and fulfilment data stores and private test file storage. Deny the test roles access to production tables, storage, live Lambda aliases, and production messaging/OTP endpoints. Verify each deny, not just the intended names. Use a fixture-only delivery sink.
3. Pin the exact reviewed package set, use a distinct test webhook URL and signature secret, and verify the bound merchant and provider mode before enabling a single test initiation. Do not change production payment credentials, native payment rail configuration or live aliases to obtain sandbox access.
4. Use an authorized synthetic identity and test-mode payment methods. Exercise all five current initiation purposes; verify immutable receipt, single customer-wide slot across purposes, concurrent device refusal, interrupted/failed checkout recovery on the same provider order, duplicate callback/webhook replay, exactly one invoice, original cart preservation, Vault access only after capture and paid-request completion. Verify authentic invoice download and ownership refusal. Dues remains disabled until its original-invoice reservation and settlement adapter meets its separate gate.
5. Retain a redacted test report with source SHA, provider mode, fixture references, expected/actual outcomes, durable invoice identity, and replay results. Do not copy production customer data into the fixture environment.

## Production cutover gate

Read-only production inventory is not a traffic fence. Keep the two historical unpaid provider orders protected by the existing multi-order slot and the five captured records quarantined until authoritative lineage or an approved provider-supported resolution is available. Three historical original attempt records remain unavailable. Do not infer finalization from provider notes or a negative payment lookup. Complete reconciliation, test-mode acceptance, source/hash and IAM verification, and establish an initiation freeze/rollback procedure before changing any production live alias. Keep original-invoice dues payment off.
