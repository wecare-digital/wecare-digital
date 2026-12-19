# Activity search - categories

Valid values for `recommendationFilters.categories` on recommended products - not the `categories[].code` values on returned products.

A parent slug also matches its subcategories; several slugs combine with OR. `activities-no-category` matches products filed under "No Category" - not products with no category at all, which no slug matches and only `interests` returns.

| Category | Values |
| --- | --- |
| Action & entertainment | `activities-action-entertainment`, `activities-action-entertainment-air`, `activities-action-entertainment-land`, `activities-action-entertainment-multi-adventure-games`, `activities-action-entertainment-rentals-rides`, `activities-action-entertainment-shopping`, `activities-action-entertainment-shows-events`, `activities-action-entertainment-sport-lessons`, `activities-action-entertainment-tickets-passes`, `activities-action-entertainment-water` |
| Culture | `activities-culture`, `activities-culture-art-culture-tours`, `activities-culture-shows-events`, `activities-culture-tickets-passes` |
| Food & drink | `activities-food-drink`, `activities-food-drink-food-drink-tours`, `activities-food-drink-restaurants-bars`, `activities-food-drink-tickets-passes`, `activities-food-drink-workshops-classes` |
| Health & wellness | `activities-health-wellness`, `activities-health-wellness-alternative-medicine`, `activities-health-wellness-beauty-treatments`, `activities-health-wellness-relaxation`, `activities-health-wellness-retreats`, `activities-health-wellness-spas` |
| Nature & outdoors | `activities-nature-outdoors`, `activities-nature-outdoors-air-activities`, `activities-nature-outdoors-land-activities`, `activities-nature-outdoors-tickets-passes`, `activities-nature-outdoors-water-activities`, `activities-nature-outdoors-wildlife-nature-observation`, `activities-nature-outdoors-zoos-aquariums` |
| Tours by theme | `activities-tours-by-theme`, `activities-tours-by-theme-art-culture-tours`, `activities-tours-by-theme-discovery-tours`, `activities-tours-by-theme-food-drink-tours`, `activities-tours-by-theme-historical-heritage-tours`, `activities-tours-by-theme-luxury-tours`, `activities-tours-by-theme-museum-exhibition-tours`, `activities-tours-by-theme-nature-wildlife-tours`, `activities-tours-by-theme-night-tours`, `activities-tours-by-theme-self-guided-tours`, `activities-tours-by-theme-shopping-tours`, `activities-tours-by-theme-special-tours`, `activities-tours-by-theme-sport-tours`, `activities-tours-by-theme-virtual-tours`, `activities-tours-by-theme-walking-tours` |
| Transportation | `activities-transportation`, `activities-transportation-rentals-rides`, `activities-transportation-transfers` |
| Workshops & classes | `activities-workshops-classes`, `activities-workshops-classes-arts-crafts`, `activities-workshops-classes-cultural-immersion`, `activities-workshops-classes-food-drink`, `activities-workshops-classes-music-dance`, `activities-workshops-classes-sport-lessons` |
| No category | `activities-no-category` |
