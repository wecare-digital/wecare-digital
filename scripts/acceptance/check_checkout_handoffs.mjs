#!/usr/bin/env node
// Standalone, no live credentials, API calls, or CI hook.
// Run with node --experimental-strip-types scripts/acceptance/check_checkout_handoffs.mjs.
import assert from 'node:assert/strict';
import { rememberVaultCheckoutReturn, bindVaultCheckoutReturn, vaultCheckoutReturnFor, forgetVaultCheckoutReturn } from '../../src/lib/vaultCheckoutReturn.ts';
import { resolveCheckoutRoute } from '../../src/lib/checkoutRoute.ts';

const values = new Map();
globalThis.window = { sessionStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) } };
const key = 'wecare.vault.websiteCheckoutReturnFile';
values.set(key, 'old-unbound-file');
assert.equal(vaultCheckoutReturnFor('attempt-1'), '');
rememberVaultCheckoutReturn('file-a', 'basket|intent:original');
assert.equal(vaultCheckoutReturnFor('attempt-1'), '');
bindVaultCheckoutReturn('attempt-wrong', 'basket|intent:changed');
assert.equal(vaultCheckoutReturnFor('attempt-wrong'), '');
bindVaultCheckoutReturn('attempt-1', 'basket|intent:original');
assert.equal(vaultCheckoutReturnFor('attempt-1'), 'file-a');
bindVaultCheckoutReturn('attempt-2', 'basket|intent:original');
assert.equal(vaultCheckoutReturnFor('attempt-2'), '');
assert.equal(vaultCheckoutReturnFor('attempt-1'), 'file-a');
rememberVaultCheckoutReturn('file-b', 'basket|intent:changed');
assert.equal(vaultCheckoutReturnFor('attempt-1'), '');
bindVaultCheckoutReturn('attempt-2', 'basket|intent:changed');
assert.equal(vaultCheckoutReturnFor('attempt-2'), 'file-b');
forgetVaultCheckoutReturn();
assert.equal(vaultCheckoutReturnFor('attempt-2'), '');
rememberVaultCheckoutReturn('../bad', 'basket');
bindVaultCheckoutReturn('attempt-3', 'basket');
assert.equal(vaultCheckoutReturnFor('attempt-3'), '');
assert.deepEqual(resolveCheckoutRoute('?a=attempt-1', '#due=inv-a'), {kind:'recover'});
assert.deepEqual(resolveCheckoutRoute('?contribute=1', '#order=WD-ORD-QA0001'), {kind:'recover'});
assert.deepEqual(resolveCheckoutRoute('', '#due=inv-a'), {kind:'due',invoiceId:'inv-a'});
console.log('Checkout handoff contract: 12 checks passed');
