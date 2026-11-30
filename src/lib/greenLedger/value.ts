// Result value type. A result is exactly one of: a known decimal, UNKNOWN, or NOT_ACHIEVED
// (payback only). A blank input never becomes zero: it becomes UNKNOWN with the field ids named.
import type { Decimal } from './decimal.ts';

export type UnknownCode =
  | 'BLANK_INPUT'
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_UNIT'
  | 'DEPENDS_ON_UNKNOWN'
  | 'NO_LINES';

export interface Known {
  readonly kind: 'KNOWN';
  readonly value: Decimal;
}

export interface Unknown {
  readonly kind: 'UNKNOWN';
  readonly code: UnknownCode;
  readonly reason: string;
  readonly missing: readonly string[];
}

export interface NotAchieved {
  readonly kind: 'NOT_ACHIEVED';
  readonly reason: string;
}

export type Value = Known | Unknown;
export type PaybackValue = Known | Unknown | NotAchieved;

export const known = (value: Decimal): Known => ({ kind: 'KNOWN', value });

export const unknown = (code: UnknownCode, reason: string, missing: readonly string[]): Unknown => ({
  kind: 'UNKNOWN',
  code,
  reason,
  missing: [...new Set(missing)].sort(),
});

export const notAchieved = (reason: string): NotAchieved => ({ kind: 'NOT_ACHIEVED', reason });

export const isKnown = (v: { kind: string }): v is Known => v.kind === 'KNOWN';
export const isUnknown = (v: { kind: string }): v is Unknown => v.kind === 'UNKNOWN';

/** Merge the missing field ids of several values into one UNKNOWN that depends on them. */
export const dependsOn = (reason: string, values: readonly Value[]): Unknown =>
  unknown(
    'DEPENDS_ON_UNKNOWN',
    reason,
    values.flatMap((v) => (v.kind === 'UNKNOWN' ? v.missing : [])),
  );
