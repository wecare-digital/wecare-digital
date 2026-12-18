// Production registry bundle. It ships with ZERO factors (open question OQ-1: no emission factor
// source has been fetched, licence-checked and reviewed). Add entries only through the review
// workflow in doc 08. tests/green-ledger/registry.test.ts fails if a SYN- entry appears here.
import bundleJson from './bundle.json' with { type: 'json' };
import type { RegistryBundle } from './types.ts';

export const PRODUCTION_BUNDLE = bundleJson as RegistryBundle;
