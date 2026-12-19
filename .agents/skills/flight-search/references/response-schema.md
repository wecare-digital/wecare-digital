# Flight search - response schema

Every field of a search response, from the envelope down to taxes and passenger-type mappings. Fields are required unless the type says optional.

## Response envelope

| Field | Type | Notes |
| --- | --- | --- |
| `errors` | map of string → string, optional | Merchants with no results, keyed by the code as sent; absent when all answered. Values: `"<code> - <message>"` or `Unknown or unauthorized merchant`. |
| `request_id` | string | Identifier of this search request. |
| `results` | object[] | The offers, unsorted. Each item follows [Result](#result). |
| `meta.carriers` | map of string → object, optional | Merchants with results, keyed by merchant code - not the other airlines on their flights (`marketing_airline`, `operating_airline`). `meta` is absent when `results` is empty. Each value follows [Carrier](#carrier). |
| `meta.ptc_mapping` | map of string → object, optional | Keyed by merchant code; present only when `pax_ages` is sent. Each value follows [Age mapping](#age-mapping). |

## Result

| Field | Type | Notes |
| --- | --- | --- |
| `bounds` | object[] | One per requested bound, in order. Each item follows [Bound](#bound). |
| `commercial_fare_families` | string[], optional |  |
| `deep_link` | string, optional | Redirects to the merchant's site; use as returned. Absent with `disable_deep_links=TRUE` and on some merchants' multi-city and open-jaw offers. |
| `discounted_fare` | boolean, optional | Present only when a discount applies. |
| `dynamic_fare` | boolean, optional | Present only when a dynamic-pricing discount applies. |
| `fare` | object | Price of the offer. Follows [Fare](#fare). |
| `merchant` | string | Airline IATA code. |
| `fare_family_information` | object, optional | On the result for one-way offers and per bound for round trips; open-jaw and multi-city offers vary by merchant: on the result, per bound, or absent. Follows [Fare family](#fare-family). |

## Bound

| Field | Type | Notes |
| --- | --- | --- |
| `duration` | string | `hh:mm`, first departure to last arrival; can exceed 24 hours. |
| `flights` | object[] | In order. Each item follows [Segment](#segment). |
| `included_checked_bags` | object[], optional | Included in the fare. Each item follows [Checked bags](#checked-bags). |
| `bound_price` | object, optional | Only on round trips, not from every merchant. Follows [Bound price](#bound-price). |
| `fare_family_information` | object, optional | On round trips and some open-jaw offers. Follows [Fare family](#fare-family). |

## Segment

| Field | Type | Notes |
| --- | --- | --- |
| `aircraft` | string, optional |  |
| `arrives_at` | string | Local time at the arrival airport, with its UTC offset (`Z` for zero). |
| `booking_infos` | object[] | One per passenger type. Each item follows [Booking info](#booking-info). |
| `departs_at` | string | Local time at the departure airport, with its UTC offset (`Z` for zero). |
| `destination.airport` | string | IATA code. |
| `destination.terminal` | string, optional |  |
| `duration` | string | `hh:mm`. |
| `flight_number` | string | Marketing flight number. |
| `marketing_airline` | string | Carrier IATA code. |
| `operating_airline` | string, optional | Read per `operating_airline_type`. |
| `operating_airline_type` | `IATA` \| `FREE_TEXT`, optional | `FREE_TEXT`: the operator's name (`SKYWEST DBA UNITED EXPRESS`). |
| `origin.airport` | string | IATA code. |
| `origin.terminal` | string, optional |  |
| `stops` | object[], optional | Technical stops. Each item follows [Stop](#stop). |

## Booking info

| Field | Type | Notes |
| --- | --- | --- |
| `booking_code` | string | Booking class. |
| `cabin_code` | string |  |
| `corporate_code` | string, optional |  |
| `fare_basis` | string |  |
| `fare_breakpoint` | boolean | Whether a fare component ends here. |
| `fare_family` | string, optional |  |
| `priced_ptc` | string | Passenger type used for pricing; can differ from `ptc` (`INF` priced as `IN`). |
| `ptc` | string | Requested passenger type: `ADT`, `CH`, `INF`, `INS`, or an age-based code with `pax_ages`. |
| `seats_remaining` | integer, optional | Capped at 9 - 9 means 9 or more. |
| `ticket_designator` | string, optional |  |
| `travel_class` | `FIRST` \| `BUSINESS` \| `ECONOMY` \| `PREMIUM_ECONOMY` | The cabin class. |

## Checked bags

| Field | Type | Notes |
| --- | --- | --- |
| `applicable_legs` | integer[] | 1-based numbers of the bound's flights it applies to. |
| `quantity` | integer, optional | Pieces, when `type` is `piece`. |
| `type` | `weight` \| `piece` | By `piece` or by `weight`. |
| `weight_amount` | integer, optional | Weight, when `type` is `weight`. |
| `weight_unit` | `KG` \| `LB`, optional | Unit of `weight_amount`. |

## Stop

| Field | Type | Notes |
| --- | --- | --- |
| `aircraft` | string, optional | Aircraft of the next flight. |
| `arrives_at` | string, optional | Local arrival time. |
| `departs_at` | string, optional | Local departure time. |
| `iata_code` | string, optional |  |

## Bound price

| Field | Type | Notes |
| --- | --- | --- |
| `discount_applied` | boolean, optional | Present only when a discount applies. |
| `original_fare` | number, optional | Before the discount, tax included. |
| `tax` | number, optional | Taxes in `total_fare`. |
| `total_fare` | number | Tax included. |
| `yq_yr_tax` | number, optional | Carrier-imposed YQ/YR taxes. |

## Fare family

| Field | Type | Notes |
| --- | --- | --- |
| `cabin_code` | string, optional |  |
| `fare_family` | string, optional |  |
| `fare_family_code` | string, optional | Branded fare family code. |
| `fare_family_ranking` | integer, optional | Ranking of the fare family. |
| `travel_class` | `FIRST` \| `BUSINESS` \| `ECONOMY` \| `PREMIUM_ECONOMY`, optional | Cabin class. |

## Fare

| Field | Type | Notes |
| --- | --- | --- |
| `currency` | string | ISO 4217, for every amount. |
| `itinerary_price` | object | Trip total, all passengers, taxes included. Follows [Price](#price). |
| `price_per_adult` | object, optional | Per adult. Follows [Price](#price). |
| `price_per_child` | object, optional | Per child. Follows [Price](#price). |
| `price_per_infant` | object, optional | Per lap infant. Follows [Price](#price). |
| `price_per_ptc` | map of string → object, optional | By passenger type code: age-based codes for the passengers `pax_ages` covers (who then have no `price_per_adult` / `price_per_child`), `INS` for seated infants. Each value follows [Price](#price). |
| `restrictions.conditions` | object[], optional | Change and refund rules, when the merchant provides them; otherwise absent, leaving `restrictions` as `{}`. Each item follows [Fare condition](#fare-condition). |

## Fare condition

| Field | Type | Notes |
| --- | --- | --- |
| `applicable_bounds` | integer[] | 1-based numbers of the bounds it applies to. |
| `information_guaranteed` | boolean, optional | Whether the information is guaranteed accurate. |
| `is_data_available` | boolean, optional | Sent only as `false`, meaning the rules are unknown, not free. |
| `penalties` | object[], optional | Penalties for this change or refund. Each item follows [Penalty](#penalty). |
| `type` | `change` \| `refund` | Which rule this is. |

## Penalty

| Field | Type | Notes |
| --- | --- | --- |
| `allowed_before_departure` | boolean | Whether the change or refund is allowed before departure. |
| `amount_per_passenger` | number, optional | Maximum penalty per passenger; only when `allowed_before_departure` is `true`. |
| `type` | `reissue` \| `revalidation`, optional | Change rules only. |
| `currency` | string, optional | Currency of `amount_per_passenger`. |

## Price

| Field | Type | Notes |
| --- | --- | --- |
| `discount_applied` | boolean, optional | Present only when a discount applies. |
| `full_tax_details` | object[], optional | Itemised taxes. Each item follows [Tax](#tax). |
| `ob_fees` | number, optional | OB fees. |
| `original_fare` | number, optional | Before the discount, tax included. |
| `q_surcharge` | number, optional |  |
| `tax` | number, optional | Taxes in `total_fare`. |
| `total_fare` | number | Tax included. |
| `yq_yr_tax` | number, optional | Carrier-imposed YQ/YR taxes. |

## Tax

| Field | Type | Notes |
| --- | --- | --- |
| `amount` | number, optional |  |
| `tax_code` | string, optional | Tax code, e.g. `AD-YQ`. |

## Carrier

| Field | Type | Notes |
| --- | --- | --- |
| `debug_info` | string[] | For Amadeus support; not for display. |
| `name` | string | Merchant's full name. |

## Age mapping

| Field | Type | Notes |
| --- | --- | --- |
| `age_to_ptcmapping` | map of string → object | Keyed by each age in `pax_ages`. Each value follows [Age code](#age-code). |

## Age code

| Field | Type | Notes |
| --- | --- | --- |
| `code` | string, optional | Age-based passenger type code (`B35`). |
| `value` | string, optional | Base passenger type (`ADT`, `CH`). |
