// BigInt based decimal arithmetic. No binary floating point is used for any value.
//
// Representation: value = units / 10^scale, with scale >= 0 (an integer count of decimal places).
//
// Precision policy:
//   - add, sub, mul, pow are exact (no rounding).
//   - div rounds to DIVISION_SCALE (28) decimal places, round half to even.
//   - Display rounding (formatFixed) is a separate step that returns a string. It never returns a
//     Decimal, so display rounding cannot feed a later calculation.
//
// Only erasable TypeScript syntax is used (no enum, namespace or parameter properties) so the file
// runs under Node type stripping as well as under tsc and the Next.js compiler.

export interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

export const DIVISION_SCALE = 28;
// Input hygiene only: a numeric text longer than this is rejected, which bounds BigInt size.
export const MAX_NUMBER_TEXT_LENGTH = 40;

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

const pow10 = (n: number): bigint => 10n ** BigInt(n);

const make = (units: bigint, scale: number): Decimal => {
  let u = units;
  let s = scale;
  while (s > 0 && u % 10n === 0n) {
    u /= 10n;
    s -= 1;
  }
  return { units: u, scale: s };
};

export const ZERO: Decimal = { units: 0n, scale: 0 };
export const ONE: Decimal = { units: 1n, scale: 0 };

export const isDecimalText = (text: string): boolean =>
  text.length <= MAX_NUMBER_TEXT_LENGTH && DECIMAL_PATTERN.test(text);

/** Parse a plain decimal string such as "-12.50". No exponent, no sign "+", no separators. */
export const parseDecimal = (text: string): Decimal => {
  if (!isDecimalText(text)) {
    throw new RangeError('INVALID_DECIMAL');
  }
  const match = DECIMAL_PATTERN.exec(text) as RegExpExecArray;
  const frac = match[3] ?? '';
  const units = BigInt(match[2] + frac) * (match[1] === '-' ? -1n : 1n);
  return make(units, frac.length);
};

export const fromInteger = (n: number | bigint): Decimal => {
  if (typeof n === 'number' && !Number.isSafeInteger(n)) {
    throw new RangeError('INVALID_INTEGER');
  }
  return make(BigInt(n), 0);
};

const align = (a: Decimal, b: Decimal): [bigint, bigint, number] => {
  const scale = Math.max(a.scale, b.scale);
  return [a.units * pow10(scale - a.scale), b.units * pow10(scale - b.scale), scale];
};

export const add = (a: Decimal, b: Decimal): Decimal => {
  const [x, y, s] = align(a, b);
  return make(x + y, s);
};

export const sub = (a: Decimal, b: Decimal): Decimal => {
  const [x, y, s] = align(a, b);
  return make(x - y, s);
};

export const neg = (a: Decimal): Decimal => make(-a.units, a.scale);

export const abs = (a: Decimal): Decimal => (a.units < 0n ? neg(a) : a);

export const mul = (a: Decimal, b: Decimal): Decimal => make(a.units * b.units, a.scale + b.scale);

/** Exact integer power, exponent >= 0. */
export const pow = (a: Decimal, exponent: number): Decimal => {
  if (!Number.isSafeInteger(exponent) || exponent < 0) {
    throw new RangeError('INVALID_EXPONENT');
  }
  let result = ONE;
  let base = a;
  let e = exponent;
  while (e > 0) {
    if (e % 2 === 1) {
      result = mul(result, base);
    }
    e = Math.floor(e / 2);
    if (e > 0) {
      base = mul(base, base);
    }
  }
  return result;
};

const divRoundHalfEven = (numerator: bigint, denominator: bigint): bigint => {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  let q = n / d;
  const twice = (n % d) * 2n;
  if (twice > d || (twice === d && q % 2n === 1n)) {
    q += 1n;
  }
  return negative ? -q : q;
};

/** Division rounded half to even at `scale` decimal places. Throws on a zero divisor. */
export const div = (a: Decimal, b: Decimal, scale: number = DIVISION_SCALE): Decimal => {
  if (b.units === 0n) {
    throw new RangeError('DIVISION_BY_ZERO');
  }
  const numerator = a.units * pow10(scale + b.scale);
  const denominator = b.units * pow10(a.scale);
  return make(divRoundHalfEven(numerator, denominator), scale);
};

export const compare = (a: Decimal, b: Decimal): -1 | 0 | 1 => {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
};

export const equals = (a: Decimal, b: Decimal): boolean => compare(a, b) === 0;
export const isZero = (a: Decimal): boolean => a.units === 0n;
export const isNegative = (a: Decimal): boolean => a.units < 0n;
export const isPositive = (a: Decimal): boolean => a.units > 0n;
export const isInteger = (a: Decimal): boolean => a.scale === 0;

/** Round half to even to `places` decimal places. Used by display code only. */
const roundToPlaces = (a: Decimal, places: number): bigint => {
  if (a.scale <= places) {
    return a.units * pow10(places - a.scale);
  }
  return divRoundHalfEven(a.units, pow10(a.scale - places));
};

const groupThousands = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * Display string with exactly `places` decimals, rounded half to even. Returns a string so the
 * rounded figure cannot be used in a later calculation. A value that rounds to zero has no sign.
 */
export const formatFixed = (a: Decimal, places: number, grouping: boolean = false): string => {
  if (!Number.isInteger(places) || places < 0) {
    throw new RangeError('INVALID_PLACES');
  }
  const rounded = roundToPlaces(a, places);
  const negative = rounded < 0n;
  const digits = (negative ? -rounded : rounded).toString().padStart(places + 1, '0');
  const intPart = digits.slice(0, digits.length - places);
  const fracPart = digits.slice(digits.length - places);
  const intText = grouping ? groupThousands(intPart) : intPart;
  return `${negative ? '-' : ''}${intText}${places > 0 ? `.${fracPart}` : ''}`;
};

/** Exact canonical text: no trailing zeros, no "-0". Round-trips through parseDecimal. */
export const toString = (a: Decimal): string => {
  const negative = a.units < 0n;
  const digits = (negative ? -a.units : a.units).toString().padStart(a.scale + 1, '0');
  const intPart = digits.slice(0, digits.length - a.scale);
  const fracPart = digits.slice(digits.length - a.scale);
  return `${negative ? '-' : ''}${intPart}${a.scale > 0 ? `.${fracPart}` : ''}`;
};
