# Google read tools (hub adapters)

Modules in `amplify/functions/integrations/platform-hub/`: `ph_bigquery`, `ph_merchant`, `ph_business_profile`, `ph_vertex`, `ph_maps`, `ph_indexing` (shared helpers in `ph_gapi`). Registry rows and probes: `ph_registry.py`, `ph_provider_probes.py`. Tests: `tests/python/platform_hub/test_platform_hub_google_read.py`.

## Mount
Off by default. `ph_hub.build_gateway(..., google_services=True)` or `PLATFORM_HUB_GOOGLE_SERVICES=enabled` registers them. The owner-only MCP mount passes neither, so its tool list is unchanged. The service-account tools use only the Workload Identity Federation provider (`GOOGLE_WIF_AUDIENCE` + `GOOGLE_WIF_SERVICE_ACCOUNT`, or an injected `writer_tokens`); with only the owner OAuth reader they are not registered. Maps tools need only the secret `wecare/google-maps` `{api_key}`, read by name. No service account key is used anywhere in these modules.

## Tools
| Service | Tools | Risk |
|---|---|---|
| BigQuery (project `wecaredigitalbw` only) | `bigquery_list_datasets`, `bigquery_list_tables`, `bigquery_table_schema`, `bigquery_query` | read |
| Merchant Center (Merchant API v1) | `merchant_list_accounts`, `merchant_list_products`, `merchant_list_account_issues`, `merchant_product_status` | read |
| Business Profile | `gbp_list_accounts`, `gbp_list_locations`, `gbp_list_reviews` | read |
| Vertex AI discovery | `vertex_list_publisher_models`, `vertex_list_models`, `vertex_list_endpoints` | read |
| Maps Platform | `maps_geocode`, `maps_reverse_geocode`, `maps_places_search`, `maps_place_details`, `maps_compute_route`, `maps_weather_current`, `maps_weather_forecast`, `maps_air_quality`, `maps_pollen_forecast` | read |
| Indexing API | `indexing_get_metadata` (read), `indexing_publish_url_updated` | read / **write** (dry-run default, signed one-use approval) |

`bigquery_query`: SELECT only, no comments or `;`, named parameters for literals, project references other than `wecaredigitalbw` rejected. It dry-runs first and refuses when `totalBytesProcessed` exceeds `max_bytes_billed` (default 100 MB, maximum 1 GiB), then runs with the same value as `maximumBytesBilled`. The reference check can reject a legitimate `alias.column.field` access whose alias looks like a project id; rename the alias.

Maps: the key goes only in `X-Goog-Api-Key`; field masks are fixed in code.

## Live constraints (blockers, not hidden)
1. Merchant API answers 404 for `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` until it is added as a user in Merchant Center (UI: Merchant Center > Settings > Account access > Add user, read-only). The operator probe runs as the stored operator service account, so its result does not prove the production identity.
2. Business Profile returns HTTP 429 `RESOURCE_EXHAUSTED`: project quota is 0 until the Business Profile API access request is approved (Google form, owner).
3. `wecare-google-mcp@` holds `roles/aiplatform.viewer` only: discovery works, prediction/generation is not in this module (paid, needs `roles/aiplatform.user` and owner approval). BigQuery queries additionally need `roles/bigquery.jobUser` for the identity that runs them.
4. Indexing API: Google documents it for job-posting and livestream pages only, and the service account must be an owner of the property in Search Console. Publish stays behind `PLATFORM_HUB_WRITES=enabled` and a signed approval (`python scripts/platform_hub.py approve --tool indexing_publish_url_updated --args '{"url":"https://wecare.digital/x/","dry_run":false}' --approver <you>`).
5. Pollen API returned HTTP 400 for New Delhi and 200 for London and San Francisco, so it does not cover India (observed 2026-12, not a documented guarantee).
6. The deploy spec for `wecare-google-mcp` now lists the new modules; nothing is deployed or enabled by this change.
