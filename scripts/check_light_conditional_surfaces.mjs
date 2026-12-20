import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const customers=readFileSync('src/panels/workspace/customers/index.tsx','utf8');
const calling=readFileSync('src/components/workspace/whatsapp/calling.tsx','utf8');
assert.ok(customers.includes("background: p === safeCurrentPage ? 'var(--lime)' : '#fff', color: p === safeCurrentPage ? 'var(--accent)'"));
assert.ok(!customers.includes("background: p === safeCurrentPage ? 'var(--accent)'"));
assert.ok(calling.includes("background: step.done ? 'var(--lime)' : 'var(--border)', color: step.done ? 'var(--accent)'"));
assert.ok(!calling.includes("background: step.done ? 'var(--accent)'"));
console.log('Light conditional surfaces: 4 assertions passed.');
