# Activity search - top activities

`GET https://api.amadeus.com/recommendation/v1/top-activities` returns the top-performing products at a destination, as a JSON array of products (schema in `product-schema.md`).

## Query parameters

At least one locator is required: `lat`+`lon`, `iataCode` or `cityName`.

| Parameter | Required | Type | Default | Notes |
| --- | --- | --- | --- | --- |
| `iataCode` | no | string | - | City or airport IATA code, case-insensitive; an airport code searches its city. |
| `cityName` | no | string | - | English city name (`Vienna`, not `Wien`), case-insensitive. |
| `maxRecommendations` | no | integer, 1 to 10 | `10` | Number of products to return, 1 to 10. There is no pagination. |
| `radius` | no | number | - | Search radius in kilometres, around the coordinates or around the city centre for `iataCode` / `cityName`. Greater than 0. |
| `lat` | no | number, -90 to 90 | - | Latitude of the search centre, in decimal degrees. Send with `lon`; one alone is ignored. |
| `lon` | no | number, -180 to 180 | - | Longitude of the search centre, in decimal degrees. Send with `lat`; one alone is ignored. |
| `computationWeight` | no | string | - | Scoring weights as a JSON-encoded object with optional numeric fields `title`, `price`, `geolocation`, `tripContext`, `travelerType`, `interest`, `rating`, `season` and `engagement`; higher means more weight. A value that isn't valid JSON is ignored. |
| `minContentScore` | no | number, ≤ 1 | - | Minimum content score, greater than 0 and at most 1. Doesn't change the results. |
| `currency` | no | string | `EUR` | Currency of the returned prices, case-insensitive. |

## Response

`200 OK` with a JSON array of up to `maxRecommendations` products - `[]` for a known destination with no products.

## Errors

Codes only top activities returns; the codes every endpoint shares are in `SKILL.md`.

| HTTP | Code | Title | Cause |
| --- | --- | --- | --- |
| 400 | - | Bad Request | A value that can't be converted to the parameter's type (`maxRecommendations=abc`); `application/problem+json` body. |
| 400 | `6025` | Could not find destination in database | Unknown destination, a non-English `cityName` (`Wien`), coordinates outside ±90 / ±180, or coordinates with no products around them. |
| 400 | `6043` | Invalid param | No locator, or a value out of bounds (`detail` says which). |
| 400 | `6056` | Destination is not covered | Known destination that isn't covered - no activities. |
| 500 | `6503` | Internal Error | Unsupported `currency`; not transient. |
