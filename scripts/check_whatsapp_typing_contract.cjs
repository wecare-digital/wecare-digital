#!/usr/bin/env node
'use strict';
/**
 * Offline regression for the real typing helper and inbox effect.
 * Imports are inert; only a recording transport is available. No credentials,
 * provider, message, typing indicator or read receipt can be sent by this check.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(ROOT, name), 'utf8');
const requests = [];
let transportResult = {success: true};
let transportError = null;
let networkAttempts = 0;
const denyNetwork = () => {
  networkAttempts++;
  throw new Error('Unexpected network request');
};
const apiCall = async (url, options) => {
  requests.push({url, method: options.method, body: JSON.parse(options.body)});
  if (transportError) throw transportError;
  return transportResult;
};
const unexpectedApi = () => {throw new Error('Unexpected API operation');};
const mod = {exports: {}};
const imports = {
  '../../config/constants': {API_BASE: 'https://wecare.invalid/api'},
  '../../lib/amplifyConfig': {},
  '../../lib/wa-media': {validateWaMediaSize: unexpectedApi},
  '../core': {apiCall, apiCallResult: unexpectedApi, authFetch: denyNetwork, normalizeTimestamp: unexpectedApi},
};
const compiled = esbuild.transformSync(read('src/api/domains/messaging.ts'), {
  loader: 'ts', format: 'cjs', target: 'es2022',
}).code;
vm.runInNewContext(compiled, {
  module: mod, exports: mod.exports, fetch: denyNetwork,
  require: name => {
    assert.ok(Object.hasOwn(imports, name), 'Unexpected import: ' + name);
    return imports[name];
  },
}, {timeout: 4000, filename: 'messaging.ts'});
const {sendTypingIndicator} = mod.exports;
assert.equal(typeof sendTypingIndicator, 'function');

// Execute the actual effect, not a parallel reimplementation of its guards.
// A changed/refactored effect must keep these behavioral cases or update this
// extraction to the new production owner.
const inbox = read('src/panels/workspace/engage/inbox/index.tsx');
const effectStart = inbox.indexOf('// Native WhatsApp typing indicator + read receipt while composing');
const effectEnd = inbox.indexOf('    const content = (', effectStart);
assert.ok(effectStart >= 0 && effectEnd > effectStart, 'Typing effect owner is missing');
const effectSource = inbox.slice(effectStart, effectEnd);
assert.equal((effectSource.match(/useEffect\s*\(/g) || []).length, 1);
const effectCode = esbuild.transformSync(effectSource, {
  loader: 'tsx', format: 'cjs', target: 'es2022',
}).code;
const base = () => ({
  replyChannel: 'whatsapp',
  replyText: 'Synthetic draft',
  selected: 'saved-contact-a',
  canReplyWhatsApp: true,
  replyTarget: {contactId: 'saved-contact-a', waba: 'thread-account'},
  selectedWaba: 'different-dropdown-account',
  thread: [
    {direction: 'INBOUND', whatsappMessageId: 'wamid.inbound-old'},
    {direction: 'INBOUND', whatsappMessageId: 'wamid.inbound-latest'},
    {direction: 'OUTBOUND', whatsappMessageId: 'wamid.outbound-latest'},
  ],
  lastTypingRef: {current: {id: '', at: 0}},
});
function runEffect(state, now = 100000) {
  vm.runInNewContext(effectCode, {
    ...state, useEffect: effect => effect(),
    api: {sendTypingIndicator}, Date: {now: () => now}, fetch: denyNetwork,
  }, {timeout: 1000, filename: 'inbox-typing-effect.tsx'});
}
function reset() {
  requests.length = 0;
  transportResult = {success: true};
  transportError = null;
}
const cases = [];
async function check(name, fn) {
  reset();
  await fn();
  cases.push(name);
}
function payload(contactId = 'saved-contact-a', phoneNumberId = 'thread-account', messageId = 'wamid.inbound-latest') {
  return {isTypingIndicator: true, contactId, phoneNumberId, messageId};
}

(async () => {
  await check('helper sends canonical recipient, account and inbound message identity', async () => {
    assert.equal(await sendTypingIndicator('thread-account', 'wamid.inbound-latest', 'saved-contact-a'), true);
    assert.deepEqual(requests, [{
      url: 'https://wecare.invalid/api/whatsapp/send',
      method: 'POST',
      body: payload(),
    }]);
  });

  for (const [field, index] of [['account', 0], ['message', 1], ['recipient', 2]]) {
    for (const [kind, value] of [['missing', undefined], ['null', null], ['empty', ''], ['blank', '   ']]) {
      await check('helper rejects ' + kind + ' ' + field + ' without a request', async () => {
        const args = ['thread-account', 'wamid.inbound-latest', 'saved-contact-a'];
        args[index] = value;
        assert.equal(await sendTypingIndicator(...args), false);
        assert.equal(requests.length, 0);
      });
    }
  }

  for (const [kind, result] of [['false', {success: false}], ['absent', {}], ['null', null], ['nonboolean', {success: 'true'}]]) {
    await check('helper preserves ' + kind + ' failure result', async () => {
      transportResult = result;
      assert.equal(await sendTypingIndicator('thread-account', 'wamid.inbound-latest', 'saved-contact-a'), false);
      assert.equal(requests.length, 1);
    });
  }
  await check('helper contains a transport rejection', async () => {
    transportError = new Error('Synthetic refusal');
    assert.equal(await sendTypingIndicator('thread-account', 'wamid.inbound-latest', 'saved-contact-a'), false);
    assert.equal(requests.length, 1);
  });

  await check('inbox forwards saved contact and thread account with latest inbound WAMID', async () => {
    const state = base();
    runEffect(state);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].body, payload());
    assert.deepEqual(JSON.parse(JSON.stringify(state.lastTypingRef.current)), {id: 'saved-contact-a', at: 100000});
  });

  for (const [name, change] of [
    ['non-WhatsApp channel', {replyChannel: 'sms'}],
    ['empty composer', {replyText: '   '}],
    ['no selected conversation', {selected: null}],
    ['recipient/account eligibility refused', {canReplyWhatsApp: false}],
    ['no saved contact despite stale eligibility', {replyTarget: {contactId: '', waba: 'thread-account'}}],
    ['no inbound message', {thread: [{direction: 'OUTBOUND', whatsappMessageId: 'wamid.outbound'}]}],
    ['no inbound WAMID', {thread: [{direction: 'INBOUND'}]}],
  ]) {
    await check('inbox does not request or consume throttle for ' + name, async () => {
      const state = {...base(), ...change};
      runEffect(state);
      assert.equal(requests.length, 0);
      assert.deepEqual(state.lastTypingRef.current, {id: '', at: 0});
    });
  }

  await check('inbox retains the 20-second throttle for the same contact', async () => {
    const state = base();
    runEffect(state, 100000);
    state.replyText += ' more';
    runEffect(state, 119999);
    assert.equal(requests.length, 1);
    runEffect(state, 120000);
    assert.equal(requests.length, 2);
  });
  await check('switching contacts sends only the new saved contact identity', async () => {
    const state = base();
    runEffect(state, 100000);
    state.selected = 'saved-contact-b';
    state.replyTarget = {contactId: 'saved-contact-b', waba: 'second-thread-account'};
    state.thread = [{direction: 'inbound', whatsappMessageId: 'wamid.second-contact'}];
    runEffect(state, 100001);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1].body, payload('saved-contact-b', 'second-thread-account', 'wamid.second-contact'));
  });
  await check('inbox retains selected-account fallback for an eligible thread without an account', async () => {
    const state = base();
    state.replyTarget.waba = '';
    runEffect(state);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].body, payload('saved-contact-a', 'different-dropdown-account'));
  });

  await check('server recipient validation still precedes typing handling', async () => {
    const server = read('amplify/functions/messaging/outbound-whatsapp/handler.py');
    const recipientGuard = server.indexOf('if not contact_id and not recipient_phone_direct:');
    const typingBranch = server.indexOf('if is_typing_indicator:');
    assert.ok(recipientGuard >= 0 && typingBranch > recipientGuard);
    assert.match(server.slice(recipientGuard, recipientGuard + 180), /contactId or recipientPhone is required/);
  });
  assert.equal(networkAttempts, 0);
  console.log('PASS: WhatsApp typing contract (' + cases.length + ' scenarios; 0 network attempts).');
})().catch(error => {console.error(error); process.exitCode = 1;});
