// Shared test helpers. All fixtures are SYNTHETIC (see tests/fixtures/green-ledger/synthetic).
import { readFileSync } from 'node:fs';
import * as D from '../../src/lib/greenLedger/decimal.ts';
import { calculate } from '../../src/lib/greenLedger/engine.ts';
import type { AssessmentInput, AssessmentResult } from '../../src/lib/greenLedger/engine.ts';
import type { RegistryBundle } from '../../src/lib/greenLedger/registry/types.ts';
import { bundleHashOf } from '../../src/lib/greenLedger/registry/loader.ts';
import type { PaybackValue, Value } from '../../src/lib/greenLedger/value.ts';

const FIXTURE_DIR = new URL('../fixtures/green-ledger/synthetic/', import.meta.url);

interface Case {
  id: string;
  description: string;
  synthetic: boolean;
  input: AssessmentInput;
}

export const loadCases = (): Map<string, Case> => {
  const file = JSON.parse(readFileSync(new URL('energy-cases.json', FIXTURE_DIR), 'utf8')) as { cases: Case[] };
  return new Map(file.cases.map((c) => [c.id, c]));
};

export const caseInput = (id: string): AssessmentInput => {
  const c = loadCases().get(id);
  if (c === undefined) {
    throw new Error(`missing fixture ${id}`);
  }
  return structuredClone(c.input);
};

export const run = (id: string): AssessmentResult => calculate(caseInput(id));

/** Display text for a value at `places`, or its kind for UNKNOWN and NOT_ACHIEVED. */
export const show = (v: Value | PaybackValue, places: number): string =>
  v.kind === 'KNOWN' ? D.formatFixed(v.value, places, true) : v.kind;

export const loadSynRegistry = (overrides: Record<string, unknown>[] = []): RegistryBundle => {
  const file = JSON.parse(readFileSync(new URL('syn-registry.json', FIXTURE_DIR), 'utf8')) as { entries: RegistryBundle['entries'] };
  const entries = overrides.length > 0 ? overrides.map((o) => ({ ...file.entries[0], ...o }) as RegistryBundle['entries'][number]) : file.entries;
  const bundle = { schema: 'green-ledger-registry-bundle/1' as const, bundleVersion: 'SYN-test-1', entries };
  return { ...bundle, bundleHash: bundleHashOf(bundle) };
};

/** Seeded PRNG (mulberry32) so property tests are reproducible. */
export const prng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
