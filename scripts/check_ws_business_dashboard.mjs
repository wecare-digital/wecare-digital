import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canViewBusinessDashboard, resolveRangeDays, formatInr, formatPercent, formatCount, formatUsd, statusLabel, statusTone,
  dashboardUnavailableMessage, isQuiet, DASHBOARD_RANGES,
} from '../src/lib/wsBusinessDashboard.ts';

// UI gate is a hint; staff roles only. Partner, unknown, empty and loading never see the section.
for (const [role, loading, want] of [['Admin', false, true], ['Operator', false, true], ['Viewer', false, true], ['Partner', false, false], ['unknown', false, false], ['', false, false], ['Admin', true, false], ['admin', false, false]])
  assert.equal(canViewBusinessDashboard(role, loading), want, `${role}/${loading}`);

// Ranges are the three the API allows; anything else falls back to 7 days.
assert.deepEqual(DASHBOARD_RANGES.map(r => r.days), [1, 7, 30]);
for (const [raw, want] of [[1, 1], ['30', 30], [7, 7], [365, 7], ['x', 7], [undefined, 7], [-1, 7]]) assert.equal(resolveRangeDays(raw), want, String(raw));

// Money: paise to rupees with Indian grouping; missing data is a dash, never a zero.
assert.equal(formatInr(0), '₹0.00');
assert.equal(formatInr(8497), '₹84.97');
assert.equal(formatInr(100), '₹1.00');
assert.equal(formatInr(123456789), '₹12,34,567.89');
assert.equal(formatInr(99999900), '₹9,99,999.00');
assert.equal(formatInr(100000), '₹1,000.00');
assert.equal(formatInr(-1050), '-₹10.50');
for (const missing of [null, undefined, NaN]) assert.equal(formatInr(missing), '—');
assert.equal(formatPercent(0.5), '50%');
assert.equal(formatPercent(0.1234), '12.3%');
assert.equal(formatPercent(0), '0%');
assert.equal(formatPercent(null), '—');
assert.equal(formatCount(null), '—');
assert.equal(formatCount(1234567), '12,34,567');
assert.equal(formatUsd(6.6299), '$6.63');
assert.equal(formatUsd(undefined), '—');

// Status text never calls an unverified check healthy; colour is never the only signal.
assert.equal(statusLabel('ok'), 'OK');
assert.equal(statusLabel('unknown'), 'Not verified');
assert.equal(statusLabel('whatever'), 'Not verified');
assert.equal(statusTone('ok'), 'success');
assert.equal(statusTone('warn'), 'pending');
assert.equal(statusTone('critical'), 'critical');
assert.equal(statusTone('unknown'), 'neutral');
assert.match(dashboardUnavailableMessage(403), /staff accounts only/);
assert.match(dashboardUnavailableMessage(401), /Sign in/);
assert.match(dashboardUnavailableMessage(404), /not deployed/);
assert.match(dashboardUnavailableMessage(500), /could not be loaded/);

const quiet = { revenue: { capturedCount: 0, attempts: 0 }, whatsapp: { outbound: 0, inbound: 0 } };
assert.equal(isQuiet(quiet), true);
assert.equal(isQuiet({ ...quiet, revenue: { capturedCount: 1, attempts: 1 } }), false);
assert.equal(isQuiet({ revenue: { capturedCount: null, attempts: null }, whatsapp: { outbound: null, inbound: 0 } }), true);

// Source contracts: read-only authenticated GET, shared design system, no browser storage, wired into /ws Home.
const component = readFileSync(new URL('../src/components/ws/home/BusinessDashboard.tsx', import.meta.url), 'utf8');
assert.match(component, /authFetch\(`\$\{API_BASE\}\/wa-business\/ops-dashboard\?days=\$\{days\}`/);
assert.doesNotMatch(component, /method:\s*['"](POST|PUT|PATCH|DELETE)/);
assert.doesNotMatch(component, /localStorage|sessionStorage|indexedDB|document\.cookie/);
assert.doesNotMatch(component, /<button|<table|dangerouslySetInnerHTML/);
for (const part of ['../../ui/Table', '../../ui/WorkspaceMetricGrid', '../../ui/StatusBadge', '../../ui/DataCoverageNotice', '../../ui/Button']) assert.ok(component.includes(part), part);
assert.match(component, /role="alert"/);
assert.match(component, /role="status"/);
assert.match(component, /aria-pressed/);
assert.match(component, /useUserRole/);
assert.match(component, /canViewBusinessDashboard\(role, roleLoading\)/);
const home = readFileSync(new URL('../src/pages/ws/index.tsx', import.meta.url), 'utf8');
assert.match(home, /<BusinessDashboardSection \/>/);
console.log('ws business dashboard checks passed');
