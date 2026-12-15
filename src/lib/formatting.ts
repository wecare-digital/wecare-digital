/**
 * Shared display formatting for staff and customer surfaces: dates, numbers and money.
 *
 * One rule per concern, so two screens cannot show the same value two ways:
 *  - Numbers group in the Indian system (12,34,567.5), never the Western one.
 *  - Money from integer paise goes through formatPaiseINR (string slicing, no float division) and
 *    refuses a non-INR currency instead of printing a rupee sign in front of it.
 *  - Money stored as a major-unit decimal goes through formatStoredMajorCurrency, where the
 *    currency's own minor-unit precision applies (JPY 0, INR 2, KWD 3).
 *  - Timestamps may arrive as epoch seconds, epoch milliseconds or ISO strings. Values below
 *    1e12 are seconds. Dates render in Asia/Kolkata so the server, the browser and the viewer's
 *    laptop clock agree, which also avoids a hydration mismatch.
 * Every helper returns the `unavailable` text (default an em dash) for missing or invalid input
 * instead of "Invalid Date", "NaN" or "₹NaN".
 *
 * Not for specialist calculations: climate and MatterCount keep their own rounding rules.
 */
import { formatPaiseINR, formatStoredMajorCurrency } from './money.ts';

export const DISPLAY_LOCALE = 'en-IN';
export const DISPLAY_TIME_ZONE = 'Asia/Kolkata';
export const UNAVAILABLE = '—';

/** Epoch milliseconds from epoch seconds, epoch milliseconds, a numeric string or an ISO string. */
export function epochMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  let ms: number;
  if (typeof value === 'number' || (typeof value === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(value))) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    ms = n < 1e12 ? n * 1000 : n;
  } else if (typeof value === 'string') {
    ms = Date.parse(value);
  } else {
    return null;
  }
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : null;
}

export interface DateFormatOptions {
  unavailable?: string;
  timeZone?: string;
  /** Two-digit year, for dense tables. Default: numeric year. */
  shortYear?: boolean;
}

export function formatDate(value: unknown, options: DateFormatOptions = {}): string {
  const ms = epochMs(value);
  if (ms === null) return options.unavailable ?? UNAVAILABLE;
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric', month: 'short', year: options.shortYear ? '2-digit' : 'numeric',
    timeZone: options.timeZone ?? DISPLAY_TIME_ZONE,
  }).format(ms);
}

export function formatDateTime(value: unknown, options: DateFormatOptions = {}): string {
  const ms = epochMs(value);
  if (ms === null) return options.unavailable ?? UNAVAILABLE;
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric', month: 'short', year: options.shortYear ? '2-digit' : 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
    timeZone: options.timeZone ?? DISPLAY_TIME_ZONE,
  }).format(ms);
}

/** A machine-readable UTC timestamp for exports and provenance records. */
export function isoTimestamp(value: unknown = Date.now()): string {
  const ms = epochMs(value);
  return ms === null ? '' : new Date(ms).toISOString();
}

export interface NumberFormatOptions {
  unavailable?: string;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
}

/** Indian digit grouping. Fractions default to none; pass maximumFractionDigits for decimals. */
export function formatNumber(value: unknown, options: NumberFormatOptions = {}): string {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return options.unavailable ?? UNAVAILABLE;
  return new Intl.NumberFormat(DISPLAY_LOCALE, {
    minimumFractionDigits: options.minimumFractionDigits ?? 0,
    maximumFractionDigits: options.maximumFractionDigits ?? Math.max(options.minimumFractionDigits ?? 0, 0),
  }).format(n);
}

export interface MoneyOptions { unavailable?: string }

/**
 * Integer paise to "₹1,23,456.78". A negative amount keeps its sign (a refund or credit);
 * a non-integer, unsafe, missing or non-INR value shows the unavailable text, never a guess.
 */
export function formatMoneyPaise(paise: unknown, currency: string = 'INR', options: MoneyOptions = {}): string {
  const unavailable = options.unavailable ?? UNAVAILABLE;
  if (typeof paise !== 'number' || !Number.isSafeInteger(paise)) return unavailable;
  const label = formatPaiseINR(Math.abs(paise), currency);
  if (!label) return unavailable;
  return paise < 0 ? '\u2212' + label : label;
}

/** A major-unit decimal with an explicit currency code, at that currency's own precision. */
export function formatMoneyMajor(amount: unknown, currency: unknown, options: MoneyOptions = {}): string {
  const label = formatStoredMajorCurrency(amount, currency);
  return label === '—' ? (options.unavailable ?? UNAVAILABLE) : label;
}
