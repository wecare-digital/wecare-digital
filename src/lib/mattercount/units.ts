// Unit registry. The only conversion is the SI prefix relation between kWh and MWh:
// 1 MWh = 1000 kWh. That is a definitional prefix relation (mega = 10^6, kilo = 10^3), not a
// sourced factor. Every other unit converts only to itself.
//
// Not included on purpose: litre to kWh, kg to GJ or any calorific value, and cross-carrier sums.
// GJ is registered as a unit but has no conversion. (1 kWh = 3.6 MJ is definitional, but 1 GJ in
// kWh is not a terminating decimal, so it is left out of v1 rather than rounded.)
import { mul, parseDecimal, div } from './decimal.ts';
import type { Decimal } from './decimal.ts';

export const UNIT_IDS = ['kWh', 'MWh', 'GJ', 'litre', 'kg', 'tonne', 'cubic metre'] as const;
export type UnitId = (typeof UNIT_IDS)[number];

interface UnitEntry {
  readonly id: UnitId;
  readonly family: string;
  // Multiplier to the family base unit. Present only for the SI prefix relation.
  readonly toBase: string;
}

const REGISTRY: readonly UnitEntry[] = [
  { id: 'kWh', family: 'kWh', toBase: '1' },
  { id: 'MWh', family: 'kWh', toBase: '1000' },
  { id: 'GJ', family: 'GJ', toBase: '1' },
  { id: 'litre', family: 'litre', toBase: '1' },
  { id: 'kg', family: 'kg', toBase: '1' },
  { id: 'tonne', family: 'tonne', toBase: '1' },
  { id: 'cubic metre', family: 'cubic metre', toBase: '1' },
];

const find = (id: string): UnitEntry | undefined => REGISTRY.find((u) => u.id === id);

export const isRegisteredUnit = (id: string): id is UnitId => find(id) !== undefined;

/** True when a registered conversion exists (same unit, or kWh and MWh). */
export const canConvert = (from: string, to: string): boolean => {
  const a = find(from);
  const b = find(to);
  return a !== undefined && b !== undefined && a.family === b.family;
};

export type ConvertResult =
  | { readonly ok: true; readonly value: Decimal }
  | { readonly ok: false; readonly code: 'UNSUPPORTED_UNIT'; readonly message: string };

export const convert = (value: Decimal, from: string, to: string): ConvertResult => {
  const a = find(from);
  const b = find(to);
  if (a === undefined || b === undefined) {
    return {
      ok: false,
      code: 'UNSUPPORTED_UNIT',
      message: `Unit "${a === undefined ? from : to}" is not in the unit registry.`,
    };
  }
  if (a.family !== b.family) {
    return {
      ok: false,
      code: 'UNSUPPORTED_UNIT',
      message: `No registered conversion from ${from} to ${to}.`,
    };
  }
  if (a.id === b.id) {
    return { ok: true, value };
  }
  // value in `from` -> base -> `to`. Going to a larger unit divides by an exact power of ten,
  // which stays exact at the default division scale for any realistic input.
  const inBase = mul(value, parseDecimal(a.toBase));
  const divisor = parseDecimal(b.toBase);
  return { ok: true, value: divisor.units === 1n && divisor.scale === 0 ? inBase : div(inBase, divisor) };
};
