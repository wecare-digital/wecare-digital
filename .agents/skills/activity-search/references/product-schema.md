# Activity search - product schema

Fields of the product objects all three endpoints return; endpoint differences are noted per field.

## Identity fields

| Field | Type | Notes |
| --- | --- | --- |
| `id` | integer | Encodes the search context: changes on every search call and exceeds 2^53, so decode it losslessly at parse time if you keep it. On get product it equals `productId`. |
| `productId` | integer | Static catalogue identifier, safe as a normal JSON number. Use it for product identity. |
| `externalId` | string | The booking engine's identifier for the product. |

## Text and media fields

| Field | Type | Notes |
| --- | --- | --- |
| `title` | string | Display title, in `displayedLanguage` when a translation exists. |
| `description` | string | Full description. Contains supplier-authored HTML - sanitize it before rendering. |
| `experienceHighlights` | string, optional | Free text; list items are separated by a literal `/n`. |
| `galleryImages` | object[] | Displayable photos, in no fixed order - sort by `order`. Each item follows [Image](#image). |
| `thumbnailImage` | string, optional | Image identifier, not a URL. Use `galleryImages[].url` for photos. |
| `availableLanguages` | string[] | Language codes the product's text is available in. |
| `displayedLanguage` | string | Language of the text, selected by `Accept-Language` (English when absent or unavailable). Translation can be partial: a field such as `title` can stay in English. |
| `guideLanguages.live` | string[], optional | Languages a live guide is offered in. Codes mix case and formats (`en`, `ES`, `cmn`, `zh_TW`) - normalise before display. |
| `aiGenerated` | map of string → boolean, optional | Machine-generated parts, e.g. `{"translation": true}` for machine-translated text. |

### Image

| Field | Type | Notes |
| --- | --- | --- |
| `url` | string | Photo URL. |
| `order` | integer | Display position; sort by it. |

## Price fields

| Field | Type | Notes |
| --- | --- | --- |
| `minPrice` | number | Lowest price, in `priceCurrency`. |
| `maxPrice` | number | Highest price, in `priceCurrency`. |
| `priceCurrency` | string | ISO 4217 code of the prices: the requested `currency` (recommended products echoes it as sent, lower case included); without one, EUR on top activities, destination-dependent on recommended products and the product's stored currency on get product. |
| `pricingUnit` | string | What a price covers, e.g. `PER_PERSON` or `NONE`. |

## Booking fields

| Field | Type | Notes |
| --- | --- | --- |
| `bookingUrl` | string, optional | Where to send the user to book; the booking engine takes over from there. Absent on some products. |
| `travelerUrl` | string, optional | Tracking link to the traveler-facing product page; distinct from `bookingUrl`. Absent on some products. |
| `bookingEngine` | string | Booking engine the product is sold through: `HOLIBOB_VIATOR`, `HOLIBOB_TIQETS`, `HOLIBOB_MUSEMENT` or `HOLIBOB`. |
| `bookingEngineName` | string | Display name of the booking engine. |
| `onlineBookable` | boolean |  |
| `instantConfirmation` | boolean |  |
| `instantDelivery` | boolean |  |
| `redemptionMethod` | `"DIGITAL"` |  |
| `skipTheLine` | boolean, optional |  |

## Location fields

| Field | Type | Notes |
| --- | --- | --- |
| `address` | string | Free-text address. |
| `geoLocation` | object | Follows [Coordinates](#coordinates). |
| `cityName` | string, optional | City of the product. Absent on a few products. |
| `countryName` | string, optional | Country name, in `displayedLanguage` (`Spanien` for `de-DE`). |
| `zipCode` | string, optional | Postal code; present only when the venue has one. |
| `continentCode` | `EU` \| `AS` \| `NA` \| `SA` \| `AF` \| `OC`, optional | Continent code. Returned by recommended products only. |

### Coordinates

| Field | Type | Notes |
| --- | --- | --- |
| `latitude` | number | Latitude in decimal degrees. |
| `longitude` | number | Longitude in decimal degrees. |
| `geoHash` | string, optional | Geohash of the coordinates. Returned on products; ignored in requests. |

## Schedule and duration fields

| Field | Type | Notes |
| --- | --- | --- |
| `duration` | string | Free-text duration, e.g. `2 hours`. Can be empty. |
| `durationHours` | number, optional | Numeric duration in hours, when known. |
| `availabilityType` | `START_TIME` \| `OPENING_HOURS` |  |
| `availabilityPeriods` | object | Opening hours; an empty object on most products. Which of `weeklyTimes` (start times) and `weeklyPeriods` (opening ranges) appears depends on the supplier; some products carry both. Follows [Opening hours](#opening-hours). |
| `itinerary.type` | `"UNSTRUCTURED"`, optional |  |
| `itinerary.text` | string, optional | Free-text itinerary. |

### Opening hours

| Field | Type | Notes |
| --- | --- | --- |
| `weeklyTimes` | object[], optional | Start times per weekday. Each item follows [Weekly times](#weekly-times). |
| `weeklyPeriods` | object[], optional | Opening ranges per weekday. Each item follows [Weekly periods](#weekly-periods). |

### Weekly times

| Field | Type | Notes |
| --- | --- | --- |
| `startDate` | string |  |
| `monday` | object | Follows [Day start times](#day-start-times). |
| `tuesday` | object | Follows [Day start times](#day-start-times). |
| `wednesday` | object | Follows [Day start times](#day-start-times). |
| `thursday` | object | Follows [Day start times](#day-start-times). |
| `friday` | object | Follows [Day start times](#day-start-times). |
| `saturday` | object | Follows [Day start times](#day-start-times). |
| `sunday` | object | Follows [Day start times](#day-start-times). |
| `meta.lastUpdateDate` | string | Local timestamp without a UTC offset. |

### Weekly periods

| Field | Type | Notes |
| --- | --- | --- |
| `startDate` | string |  |
| `monday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `tuesday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `wednesday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `thursday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `friday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `saturday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `sunday` | object | Follows [Day opening ranges](#day-opening-ranges). |
| `meta.lastUpdateDate` | string | Local timestamp without a UTC offset. |

### Day start times

| Field | Type | Notes |
| --- | --- | --- |
| `open` | boolean | Open that day. |
| `hours` | string[] | Start times of day. |

### Day opening ranges

| Field | Type | Notes |
| --- | --- | --- |
| `open` | boolean | Open that day. |
| `hours` | string[][], optional | Opening ranges as `[start, end]` pairs of times of day. Absent on some open days. |

## Policy and inclusion fields

| Field | Type | Notes |
| --- | --- | --- |
| `isCancellable` | boolean |  |
| `cancellationCutOff` | string, optional | Free-text cancellation policy; sentences can be separated by a literal `/n`. |
| `cancellationCutOffAmount` | integer, optional | Structured cut-off, in `cancellationCutOffUnit`. |
| `cancellationCutOffUnit` | string, optional | Unit of `cancellationCutOffAmount`, e.g. `hours` or `days`. |
| `modalitiesIncluded` | string, optional | Free-text inclusions, separated by a literal `/n`. |
| `modalitiesExcluded` | string, optional | Free-text exclusions, separated by a literal `/n`. |
| `modalitiesAdditionalInfo` | string, optional | Free-text additional information, separated by a literal `/n`. |
| `additionalInformation` | map of string → string | Free-form map keyed by supplier-defined labels (e.g. `Meeting Point`, `Voucher Note`); `unstructured_data` holds notices separated by a literal `/n`. Keys vary per product. |
| `handiAccess` | boolean | Accessibility flag. |

## Rating and ranking fields

| Field | Type | Notes |
| --- | --- | --- |
| `rating` | number, optional | Rating, 0 to 5. |
| `numberOfRatings` | integer, optional |  |
| `bestseller` | boolean |  |
| `relevanceScore` | number | Recommendation score. Returned by top activities and recommended products only. |
| `descriptors` | object[] | Marketing tags, e.g. `PROMOTED`. Empty on nearly all products. Each item follows [Descriptor](#descriptor). |

### Descriptor

| Field | Type | Notes |
| --- | --- | --- |
| `type` | `"PROMOTED"` |  |
| `reason` | `"PROMOTED"` |  |

## Classification fields

| Field | Type | Notes |
| --- | --- | --- |
| `categories` | object[] | Product-level legacy category codes (e.g. `tours`, `fun_games`, `no_category`) - not the `activities-*` slugs `recommendationFilters.categories` accepts. Each item follows [Category](#category). |
| `taxonomies` | object[][] | Paths through the taxonomy tree: each inner array is one path of taxonomy nodes, ordered root to leaf. Searches return the `activities`, `traveler-type`, `trip-context`, `season`, `risk` and `feedback-loop` families; get product returns only `activities` and omits the field when the product has none. Each item follows [Taxonomy node](#taxonomy-node). |

### Category

| Field | Type | Notes |
| --- | --- | --- |
| `level` | integer |  |
| `code` | string |  |

### Taxonomy node

| Field | Type | Notes |
| --- | --- | --- |
| `uuid` | string |  |
| `name` | string |  |
| `level` | integer |  |
| `slug` | string | Node slug, e.g. `activities-culture`. |
| `family` | string | Taxonomy family: `activities`, `traveler-type`, `trip-context`, `season`, `risk` or `feedback-loop`. |
| `nameFullPath` | string, optional | Breadcrumb joined by `#`, e.g. `Culture#Tickets & passes`. Always present on level-2 nodes. |
| `parentUuid` | string | The node's own uuid on level 1; the `#`-joined uuid path on level 2. |
| `version` | integer |  |
| `isCurrent` | boolean |  |
| `startDate` | string | When this node took effect. |
| `nameTranslation` | string | `name` in `displayedLanguage`. |
| `value` | number | Weight of the node for this product; above 1 for `feedback-loop` nodes. |

## Supplier and record fields

| Field | Type | Notes |
| --- | --- | --- |
| `supplier` | object | The supplying partner, not the booking engine. Follows [Supplier](#supplier). |
| `creationDate` | string | Catalogue record creation time, not an availability date. |
| `updateDate` | string | Catalogue record update time, not an availability date. |

### Supplier

| Field | Type | Notes |
| --- | --- | --- |
| `id` | integer |  |
| `name` | string |  |
| `externalId` | string |  |
| `creationDate` | string |  |
| `updateDate` | string, optional |  |
| `contact` | object | Supplier contact details; empty on current products. |
