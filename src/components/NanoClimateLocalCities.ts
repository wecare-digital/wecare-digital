import type { PlaceState, SearchResult } from './NanoClimateLive.types';

// Coordinates and time zones from the existing public/nano-climate-globe.html CITIES
// registry, not Google search results. CI checks exact registry synchronization.
// Deliberately a small curated index, not an address or pincode database.
const LOCAL_CITIES = [
  {
    "name": "New Delhi",
    "lat": 28.6139,
    "lng": 77.209,
    "timeZone": "Asia/Kolkata",
    "regionCode": "IN",
    "aliases": [
      "Delhi"
    ]
  },
  {
    "name": "Bengaluru",
    "lat": 12.9716,
    "lng": 77.5946,
    "timeZone": "Asia/Kolkata",
    "regionCode": "IN",
    "aliases": [
      "Bangalore"
    ]
  },
  {
    "name": "Dubai",
    "lat": 25.2048,
    "lng": 55.2708,
    "timeZone": "Asia/Dubai",
    "regionCode": "AE",
    "aliases": []
  },
  {
    "name": "Moscow",
    "lat": 55.7558,
    "lng": 37.6173,
    "timeZone": "Europe/Moscow",
    "regionCode": "RU",
    "aliases": []
  },
  {
    "name": "London",
    "lat": 51.5072,
    "lng": -0.1276,
    "timeZone": "Europe/London",
    "regionCode": "GB",
    "aliases": []
  },
  {
    "name": "Beijing",
    "lat": 39.9042,
    "lng": 116.4074,
    "timeZone": "Asia/Shanghai",
    "regionCode": "CN",
    "aliases": []
  },
  {
    "name": "Tokyo",
    "lat": 35.6762,
    "lng": 139.6503,
    "timeZone": "Asia/Tokyo",
    "regionCode": "JP",
    "aliases": []
  },
  {
    "name": "Singapore",
    "lat": 1.3521,
    "lng": 103.8198,
    "timeZone": "Asia/Singapore",
    "regionCode": "SG",
    "aliases": []
  },
  {
    "name": "Sydney",
    "lat": -33.8688,
    "lng": 151.2093,
    "timeZone": "Australia/Sydney",
    "regionCode": "AU",
    "aliases": []
  },
  {
    "name": "Washington DC",
    "lat": 38.9072,
    "lng": -77.0369,
    "timeZone": "America/New_York",
    "regionCode": "US",
    "aliases": [
      "Washington D.C."
    ]
  },
  {
    "name": "São Paulo",
    "lat": -23.5505,
    "lng": -46.6333,
    "timeZone": "America/Sao_Paulo",
    "regionCode": "BR",
    "aliases": [
      "Sao Paulo"
    ]
  }
] as const;

function normalize( text: string ): string {
  return text.normalize( 'NFD' ).replace( /[\u0300-\u036f]/g, '' ).toLowerCase().trim().replace( /[.]/g, '' ).replace( /\s+/g, ' ' );
}

export function localCityResults( text: string ): SearchResult[] {
  const query = normalize( text );
  if ( query.length < 2 ) return [];
  return LOCAL_CITIES.filter( city => [ city.name, ...city.aliases ].some( name => normalize( name ).startsWith( query ) ) )
    .slice( 0, 6 ).map( city => {
      const place: PlaceState = { name: city.name, addr: city.name, lat: city.lat, lng: city.lng, regionCode: city.regionCode };
      return { name: place.name, addr: '', place };
    } );
}

export function localCityTimeZone( place: Pick<PlaceState, 'lat' | 'lng'> ): string | undefined {
  return LOCAL_CITIES.find( city => city.lat === place.lat && city.lng === place.lng )?.timeZone;
}

/** Existing curated cities only; no new location dataset or provider lookup. */
export function climateComparisonCities(): PlaceState[] {
  return LOCAL_CITIES.map( city => ( { name: city.name, addr: city.name, lat: city.lat, lng: city.lng, regionCode: city.regionCode } ) );
}
