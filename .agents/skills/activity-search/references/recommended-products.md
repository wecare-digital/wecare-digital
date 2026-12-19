# Activity search - recommended products

`POST https://api.amadeus.com/recommendation/v1/products` with `Content-Type: application/json` returns smart recommendations filtered by traveler type, interests, price, location and a similar-products seed, as a JSON array of products (schema in `product-schema.md`). Unknown body fields are ignored.

## Request body

| Field | Type | Notes |
| --- | --- | --- |
| `maxRecommendations` | integer, optional | Number of products to return; default 10 (also for 0), at most 1000 - higher values are capped. Fewer can come back; there is no pagination. |
| `recommendationFilters` | object | Search filters. At least one locator is required: `iataCode`, `city`, `countryCodes`, `continentCodes` or `geoLocation`. Follows [Recommendation filters](#recommendation-filters). |

## Recommendation filters

`categories` values are listed in `categories.md`.

| Field | Type | Notes |
| --- | --- | --- |
| `iataCode` | string, optional | Destination by city or airport IATA code, case-insensitive. |
| `city` | string, optional | Destination by English city name (`Vienna`, not `Wien`), case-insensitive. |
| `geoLocation` | object, optional | Destination by coordinates. Send both `latitude` and `longitude` - with one missing, the location is ignored and results come from anywhere. Follows [Coordinates](#coordinates). |
| `radius` | number, optional | Search radius in kilometres, around `geoLocation` or around the city centre for `city` / `iataCode`. Greater than 0. |
| `countryCodes` | object, optional | ISO 3166-1 alpha-2 country codes, case-insensitive. Ignored next to `geoLocation`, `iataCode` or `city`. On its own, an exclude-only list searches every other country. Follows [Include and exclude lists](#include-and-exclude-lists). |
| `continentCodes` | object, optional | Continent codes, case-insensitive. Ignored next to `geoLocation`, `iataCode`, `city`, or a non-empty `countryCodes` - `include` or `exclude`. Follows [Continent lists](#continent-lists). |
| `interests` | string[], optional | Free-form interest phrases (`I like tapas`, `art galleries`, `kid-friendly`) that drive semantic matching. |
| `categories` | string[], optional | `activities-*` slugs, combined with OR; a parent slug also matches its subcategories. Case-sensitive. Products filed under none of them are dropped. |
| `title` | string, optional | Seed title for similar-products mode. Ignored when `interests` is non-empty. The seed product itself can appear among the results. |
| `minPrice` | number, optional | Lowest price, inclusive, in `currency`. At most `maxPrice`. |
| `maxPrice` | number, optional | Highest price, inclusive, in `currency`. At least `minPrice`. |
| `currency` | string, optional | ISO 4217 code of the price filters and the returned prices, echoed in `priceCurrency` as sent (send upper case). Without it, the currency varies by destination. |
| `travelerType` | `solo` \| `family` \| `couple` \| `group`, optional | Traveler type, case-insensitive. |
| `tripContext` | `leisure` \| `business` \| `staycation`, optional | Trip context, case-insensitive. |
| `travelDate` | string, optional | Travel date (`YYYY-MM-DD`); changes the ranking. |
| `profile` | object, optional | Traveler flavour flags. Doesn't change the results. Follows [Traveler profile](#traveler-profile). |
| `risk` | `safe` \| `moderate` \| `dangerous`, optional | Risk level, case-insensitive. |
| `bookingEngines` | object, optional | `bookingEngine` values, case-insensitive. An unknown engine in `include` matches nothing. Follows [Include and exclude lists](#include-and-exclude-lists). |
| `computationWeight` | object, optional | Scoring weights; higher means more weight. Follows [Scoring weights](#scoring-weights). |
| `minContentScore` | number, optional | Minimum content score, 0 to 1. Doesn't change the results. |
| `varietyLevel` | `Low` \| `Medium` \| `High`, optional | Variety of the results, case-insensitive. |

### Coordinates

| Field | Type | Notes |
| --- | --- | --- |
| `latitude` | number | Latitude in decimal degrees. |
| `longitude` | number | Longitude in decimal degrees. |
| `geoHash` | string, optional | Geohash of the coordinates. Returned on products; ignored in requests. |

### Include and exclude lists

| Field | Type | Notes |
| --- | --- | --- |
| `exclude` | string[], optional | Values to exclude. |
| `include` | string[], optional | Values to include. |

### Continent lists

| Field | Type | Notes |
| --- | --- | --- |
| `include` | `EU` \| `AS` \| `NA` \| `SA` \| `AF` \| `OC`[], optional | Continents to include. |
| `exclude` | `EU` \| `AS` \| `NA` \| `SA` \| `AF` \| `OC`[], optional | Continents to exclude. |

### Traveler profile

| Field | Type | Notes |
| --- | --- | --- |
| `localTraveler` | boolean, optional |  |
| `tourist` | boolean, optional |  |
| `businessTraveler` | boolean, optional |  |
| `influencer` | boolean, optional |  |
| `influencerName` | string, optional |  |

### Scoring weights

| Field | Type | Notes |
| --- | --- | --- |
| `title` | number, optional |  |
| `price` | number, optional |  |
| `geolocation` | number, optional |  |
| `tripContext` | number, optional |  |
| `travelerType` | number, optional |  |
| `interest` | number, optional |  |
| `rating` | number, optional |  |
| `season` | number, optional |  |
| `engagement` | number, optional |  |

## Response

`200 OK` with a JSON array of up to `maxRecommendations` products - `[]` when the filters match nothing.

## Errors

Codes only recommended products returns; the codes every endpoint shares are in `SKILL.md`.

| HTTP | Code | Title | Cause |
| --- | --- | --- | --- |
| 400 | - | - | Request without a body but with `Content-Type: application/json`; the error object has no `code`. Without either, the API returns 400 `6043` with no `detail`. |
| 400 | `6043` | Invalid param | Missing filters or locator, a value out of bounds or outside its value set, an unsupported `currency`, an invalid `categories` slug, or a malformed body (`detail` says which, when present). |
| 404 | `6025` | Could not find destination in database | Unknown `iataCode` or `city`, including a non-English name (`Wien`). |
| 404 | `6054` | Invalid country/countries | Unknown `countryCodes` value. |
| 404 | `6087` | Invalid continent/continents | Unknown `continentCodes` value. |
| 500 | `6503` | Internal Error | Unexpected error, e.g. a latitude outside ±90, a negative `maxRecommendations` or the deprecated `price`. |

## Old patterns

<details>
<summary>Deprecated and alternate fields</summary>

| Field | Type | Notes |
| --- | --- | --- |
| `price` | integer, optional | Deprecated - returns a server error. Use `minPrice` / `maxPrice`. |
| `priceRange` | integer, optional | Deprecated - changes the ranking. Use `minPrice` / `maxPrice`. |
| `countryCode` | string, optional | Deprecated single-country include. Use `countryCodes`. |
| `currencyCode` | string, optional | Ignored. Use `currency`. |

</details>
