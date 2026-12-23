import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWsContactLookupFence, exactWsContactRows, matchesWsContactId, parseWsContactId, wsCustomerRecordPath, wsInboxContactPath } from '../src/lib/wsContactRoute.ts';

let checks = 0;
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks += 1; };
for (const id of ['contact-123', 'customer:42', '+919000000000', '客户-12']) {
  equal(parseWsContactId(id), id, 'Preserve exact opaque ID');
  for (const [path, pathname, param] of [[wsCustomerRecordPath(id), '/ws/customers', 'contact'], [wsInboxContactPath(id), '/ws/inbox', 'contactId']]) {
    const parsed = new URL(path, 'https://wecare.digital');
    equal(parsed.pathname, pathname);
    equal([...parsed.searchParams], [[param, id]]);
  }
}
for (const invalid of [null, undefined, '', ' ', 'a b', ['a', 'b'], 'a/b', 'a\\b', '.', '..', 'a?b', 'a#b', 'a%2fb', 'a\n', '\ud800', 'a'.repeat(257)]) {
  equal(parseWsContactId(invalid), null);
  equal(wsCustomerRecordPath(invalid), null);
  equal(wsInboxContactPath(invalid), null);
}
equal(matchesWsContactId({ contactId: 'a', id: 'alias' }, 'a'), true);
equal(matchesWsContactId({ id: 'a' }, 'a'), true);
equal(matchesWsContactId({ contactId: 'b', id: 'b' }, 'a'), false);
equal(matchesWsContactId(null, 'a'), false);
const rows = [{ id: '1', contactId: 'a', senderPhone: '+91000' }, { id: '2', contactId: 'b', senderPhone: '+91000' }, { id: '3', senderPhone: 'a' }];
equal(exactWsContactRows(rows, 'a'), [rows[0]], 'Never infer contact membership from a phone or other identity');
equal(exactWsContactRows(rows, 'missing'), []);
const fence = createWsContactLookupFence();
const first = fence.begin();
const second = fence.begin();
equal(fence.isCurrent(first), false);
equal(fence.isCurrent(second), true);
fence.cancel(first);
equal(fence.isCurrent(second), true, 'Old cleanup must not cancel new lookup');
fence.cancel();
equal(fence.isCurrent(second), false, 'Manual selection invalidates pending read');
const third = fence.begin();
fence.cancel(third);
equal(fence.isCurrent(third), false, 'Unmount cancels current lookup');
// Two out-of-order asynchronous responses must only open the latest record.
const opened = [];
let resolveOld;
const old = fence.begin();
const stale = new Promise(resolve => { resolveOld = resolve; }).then(id => { if (fence.isCurrent(old)) opened.push(id); });
const newer = fence.begin();
await Promise.resolve('new').then(id => { if (fence.isCurrent(newer)) opened.push(id); });
resolveOld('old');
await stale;
equal(opened, ['new']);

const read = path => readFileSync(path, 'utf8');
const assertions = [
  ['src/api/domains/contacts.ts', 'encodeURIComponent(id)'],
  ['src/api/domains/contacts.ts', 'matchesWsContactId(contact, id)'],
  ['src/components/ws/customers/CustomerList.tsx', 'api.getContactResult(requestedContact)'],
  ['src/components/ws/customers/CustomerList.tsx', 'if (!fence.isCurrent(generation)) return;'],
  ['src/components/ws/customers/CustomerList.tsx', 'deepLinkFence.current.cancel();'],
  ['src/components/ws/customers/CustomerList.tsx', 'Retry customer lookup'],
  ['src/components/ws/customers/CustomerActionsSheet.tsx', 'wsInboxContactPath(contact.contactId)'],
  ['src/components/ws/inbox/InboxView.tsx', 'parseWsContactId(router.query.contactId)'],
  ['src/components/ws/inbox/InboxView.tsx', 'useInboxMessageFeed( { contactId: activeContactId, active: !!activeContactId } )'],
  ['src/components/ws/inbox/InboxView.tsx', 'exactWsContactRows(history.messages, directContact)'],
  ['src/components/ws/inbox/InboxView.tsx', 'exactWsContactRows(history.messages, activeContactId)'],
  ['src/components/ws/inbox/InboxView.tsx', 'draftState.key === selected'],
  ['src/components/ws/inbox/InboxView.tsx', 'metaState?.key === selected'],
  ['src/components/ws/inbox/InboxView.tsx', 'wsCustomerRecordPath(selectedConv?.contactId || directContact)'],
  ['src/components/ws/inbox/InboxView.tsx', 'api.sendWhatsAppMessageResult( { contactId: selectedConv.contactId, content: text,'],
];
for (const [path, needle] of assertions) assert.ok(read(path).includes(needle), path + ': ' + needle);
console.log('WS CRM and Inbox: ' + checks + ' exact identity/path/race assertions; ' + assertions.length + ' source assertions passed.');

// Include the exact WS request service routes in the staff route contract.
await import('./check_ws_request_views.mjs');
