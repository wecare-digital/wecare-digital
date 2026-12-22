/** Shared shapes for the /elsewhere/flight search (Amadeus Travel Builder via wecare-travel-flights). */
export type TripType = 'oneway' | 'return' | 'multi';
export interface Place { id: string; subType: 'AIRPORT' | 'CITY'; iataCode: string; name: string; detailedName?: string; cityName?: string; countryName?: string }
export interface Leg { from: Place | null; to: Place | null; date: string }
export interface Flight {
  marketing_airline?: string; operating_airline?: string; flight_number?: string;
  origin?: { airport?: string; terminal?: string }; destination?: { airport?: string; terminal?: string };
  /** Airport-local ISO time as returned; read HH:MM from the string, never through Date. */
  departs_at?: string; arrives_at?: string; duration?: string;
  booking_infos?: { travel_class?: string }[];
}
export interface Bound { terms?: string; duration?: string; flights?: Flight[] }
export interface Offer {
  bounds?: Bound[]; merchant?: string; deep_link?: string;
  fare?: { currency?: string; itinerary_price?: { total_fare?: number; tax?: number } };
}
export interface SearchReply {
  /** UTC ISO time the prices were fetched from the airlines; on a cache hit, the original fetch. */
  fetchedAt?: string;
  /** Server-issued per-request search UUID (never shared through the cache); correlation only, not booking or authorization. */
  tflId?: string;
  results: Offer[]; airlines: Record<string, string>; errors: Record<string, string>;
  /** Present once the Lambda caps the list: `shown` offers returned out of `total` found. */
  counts?: { shown: number; total: number };
}
