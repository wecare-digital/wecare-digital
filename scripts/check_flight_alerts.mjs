import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ALERT_CONSENT_TEXT, ALERT_CONSENT_VERSION, buildAlertPayload, outcomeOf, parseStatus, parseThreshold, validEmail } from '../src/components/flight/alerts.ts';

const search = { origins: ['DEL', 'BOM'], destinations: ['BOM', 'DEL'], dates: ['2999-01-01', '2999-01-08'], adults: 1, children: 0, infants: 0, cabin: 'ECONOMY', currency: 'INR' };

test('the form shows only for an explicit enabled:true', () => {
  assert.equal(parseStatus({ enabled: true }), true);
  for (const bad of [null, undefined, {}, { enabled: 'true' }, { enabled: 1 }, { enabled: false }, 'x']) assert.equal(parseStatus(bad), false);
});
test('threshold is a whole number from 1 to 10,000,000', () => {
  assert.equal(parseThreshold('8,000'), 8000);
  assert.equal(parseThreshold(' 10000000 '), 10000000);
  for (const bad of ['', '0', '-5', '12.5', '10000001', 'abc', '1e5', '123456789']) assert.equal(parseThreshold(bad), null);
});
test('email check mirrors the server pattern', () => {
  assert.ok(validEmail(' a@b.in '));
  for (const bad of ['', 'a@b', 'a b@c.in', 'a@@c.in', 'a..b@c.in', '<a>@c.in']) assert.equal(validEmail(bad), false);
});
test('payload needs a search, a valid email, a threshold and a ticked box, in that order', () => {
  const ok = { email: 'a@b.in', threshold: '8000', consent: true, search };
  assert.deepEqual(buildAlertPayload({ ...ok, search: null }), { ok: false, issue: 'search' });
  assert.deepEqual(buildAlertPayload({ ...ok, email: 'x' }), { ok: false, issue: 'email' });
  assert.deepEqual(buildAlertPayload({ ...ok, threshold: '0' }), { ok: false, issue: 'threshold' });
  assert.deepEqual(buildAlertPayload({ ...ok, consent: false }), { ok: false, issue: 'consent' });
  const built = buildAlertPayload(ok);
  assert.ok(built.ok);
  assert.equal(built.body.consent, true);
  assert.equal(built.body.consentVersion, ALERT_CONSENT_VERSION);
  assert.equal(built.body.threshold, 8000);
  assert.deepEqual(Object.keys(built.body).sort(), ['adults', 'cabin', 'children', 'consent', 'consentVersion', 'currency', 'dates', 'destinations', 'email', 'infants', 'origins', 'threshold']);
});
test('status codes map to outcomes', () => {
  assert.equal(outcomeOf(202), 'sent');
  assert.equal(outcomeOf(429), 'busy');
  assert.equal(outcomeOf(400), 'invalid');
  for (const code of [403, 404, 500, 503]) assert.equal(outcomeOf(code), 'unavailable');
});
test('consent text and version match the subscribe Lambda, and the component is flag-gated and unticked', () => {
  const handler = readFileSync(new URL('../amplify/functions/core/travel-alerts-subscribe/handler.py', import.meta.url), 'utf8');
  assert.ok(handler.includes(`CONSENT_VERSION = "${ALERT_CONSENT_VERSION}"`));
  const joined = [...handler.matchAll(/CONSENT_TEXT = \(([\s\S]*?)\)\n/g)][0][1].match(/"([^"]*)"/g).map(s => s.slice(1, -1)).join('');
  assert.equal(joined, ALERT_CONSENT_TEXT);
  const ui = readFileSync(new URL('../src/components/flight/AlertMe.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes("useState( false )") && ui.includes('if ( !enabled || !search ) return null;'));
  assert.ok(/const \[ consent, setConsent \] = useState\( false \)/.test(ui));
  assert.ok(!/checked=\{ *true/.test(ui) && !/defaultChecked/.test(ui));
});
