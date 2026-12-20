import type { Offer } from './types';

export type FlightStops = 0 | 1 | 2;
export type DepartureBucket = 'morning' | 'afternoon' | 'evening' | 'night';

/** An empty array means "no filter" for that group; `price: null` means the full range. */
export interface FlightFilterState {
  price: [number, number] | null;
  /** 2 means "2 or more". */
  stops: Array<0 | 1 | 2>;
  /** "Up to 1 stop": non-stop or one stop on every bound. Independent of the exact-stops list. */
  upTo1: boolean;
  airlines: string[];
  times: Array<'morning' | 'afternoon' | 'evening' | 'night'>;
}

export const EMPTY_FILTERS: FlightFilterState = { price: null, stops: [], upTo1: false, airlines: [], times: [] };

export interface FlightFacets {
  priceMin: number;
  priceMax: number;
  currency: string;
  stops: { value: FlightStops; count: number }[];
  /** Offers with at most one stop. */
  upTo1Count: number;
  airlines: { code: string; name: string; count: number }[];
  times: { value: DepartureBucket; count: number }[];
}

const BUCKET_ORDER: DepartureBucket[] = ['morning', 'afternoon', 'evening', 'night'];

function priceOf(offer: Offer): number | null {
  const v = offer.fare?.itinerary_price?.total_fare;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function stopsOf(offer: Offer): FlightStops {
  let max = 0;
  for (const bound of offer.bounds ?? []) max = Math.max(max, (bound.flights?.length ?? 1) - 1);
  return Math.min(Math.max(max, 0), 2) as FlightStops;
}

function airlinesOf(offer: Offer): string[] {
  const set = new Set<string>();
  for (const bound of offer.bounds ?? []) for (const f of bound.flights ?? []) if (f.marketing_airline) set.add(f.marketing_airline);
  return [...set];
}

/** Bucket of the first bound's first departure, from the airport-local string (never Date). */
function bucketOf(offer: Offer): DepartureBucket | null {
  const at = offer.bounds?.[0]?.flights?.[0]?.departs_at;
  if (!at) return null;
  const hour = Number(at.slice(11, 13));
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function filterFacets(offers: Offer[], airlines: Record<string, string>): FlightFacets {
  let priceMin = Infinity;
  let priceMax = -Infinity;
  let currency = '';
  const stops = new Map<FlightStops, number>();
  const carriers = new Map<string, number>();
  const times = new Map<DepartureBucket, number>();
  let upTo1Count = 0;
  for (const offer of offers) {
    const price = priceOf(offer);
    if (price === null) continue;
    priceMin = Math.min(priceMin, price);
    priceMax = Math.max(priceMax, price);
    if (!currency && offer.fare?.currency) currency = offer.fare.currency;
    const s = stopsOf(offer);
    stops.set(s, (stops.get(s) ?? 0) + 1);
    if (s <= 1) upTo1Count += 1;
    for (const code of airlinesOf(offer)) carriers.set(code, (carriers.get(code) ?? 0) + 1);
    const b = bucketOf(offer);
    if (b) times.set(b, (times.get(b) ?? 0) + 1);
  }
  const any = priceMin !== Infinity;
  return {
    priceMin: any ? priceMin : 0,
    priceMax: any ? priceMax : 0,
    currency: currency || 'INR',
    upTo1Count,
    stops: ([0, 1, 2] as FlightStops[]).filter(v => stops.has(v)).map(v => ({ value: v, count: stops.get(v) ?? 0 })),
    airlines: [...carriers].map(([code, count]) => ({ code, name: airlines[code] || code, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    times: BUCKET_ORDER.filter(v => times.has(v)).map(v => ({ value: v, count: times.get(v) ?? 0 })),
  };
}

export function applyFlightFilters(offers: Offer[], f: FlightFilterState): Offer[] {
  return offers.filter(offer => {
    if (f.price) {
      const price = priceOf(offer);
      if (price === null || price < f.price[0] || price > f.price[1]) return false;
    }
    if (f.upTo1 && stopsOf(offer) > 1) return false;
    if (f.stops.length && !f.stops.includes(stopsOf(offer))) return false;
    if (f.airlines.length && !airlinesOf(offer).some(c => f.airlines.includes(c))) return false;
    if (f.times.length) {
      const b = bucketOf(offer);
      if (!b || !f.times.includes(b)) return false;
    }
    return true;
  });
}

/** Compare the visible fares only when they use the same currency. */
export function lowestVisibleFare(offers: Offer[]) {
  const currency = offers[0]?.fare?.currency;
  if (!currency || !offers.every(o => o.fare?.currency === currency)) return null;
  const amount = offers.reduce((min, o) => Math.min(min, priceOf(o) ?? Infinity), Infinity);
  return Number.isFinite(amount) ? { amount, currency } : null;
}

export function selectStops(value: FlightFilterState, choice: FlightStops | 'upto1'): FlightFilterState {
  if (choice === 'upto1') return { ...value, upTo1: !value.upTo1, stops: [] };
  const stops = value.stops.includes(choice) ? value.stops.filter(n => n !== choice) : [...value.stops, choice];
  return { ...value, upTo1: false, stops };
}

/** Keep a typed budget below all available fares editable, even for a single fare. */
export function priceSlider(min: number, max: number, selected: FlightFilterState['price']) {
  const floor = selected && selected[1] < min ? Math.min(min, selected[0]) : min;
  const span = max - floor;
  const step = span > 0 ? Math.max(1, 10 ** Math.floor(Math.log10(span / 50))) : 1;
  const lo = Math.floor(floor / step) * step;
  const hi = Math.ceil(max / step) * step;
  const curHi = selected ? Math.max(lo, Math.min(hi, selected[1])) : hi;
  const curLo = selected ? Math.min(curHi, Math.max(lo, selected[0])) : lo;
  return { lo, hi, curLo, curHi, step: (curHi - lo) % step || (curLo - lo) % step ? 1 : step };
}
