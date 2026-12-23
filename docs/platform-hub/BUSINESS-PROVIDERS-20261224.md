# Business providers: live state and tools (24 Dec 2026)

Every row below was measured with authenticated read calls from an operator machine (`AWS_PROFILE=wecare-admin`, secrets read in-process, never printed). Nothing was sent, booked, charged or changed.

| Provider | Credential (field names only) | Live read result | Hub tools (all READ) | Blocker |
|---|---|---|---|---|
| Sinch India RCS | `wecare/sinch/rcs`: app_id, bot_id, password, project_id, username. Keycloak password grant (client `ipmessaging-client`) on auth.aclwhatsapp.com; this is Sinch India (ACL), not api.sinch.com | token 200; `GET convapi.aclwhatsapp.com/v1/projects/{id}/apps` 200 (1 app); templates 200 (20) | none in the hub (see note); operator probe `scripts/platform_hub_sinch.py` | G-15 was a test error: the earlier test sent the pair as Basic auth to the global Conversation API |
| Sinch India SMS | `wecare/sinch/sms`: appid, enterprise, oauth_host, pass, userId (ACL gateway, aclgateway.com) | not probed | none | No documented read endpoint; the credential is only provable by a send, which this task forbids |
| eCourtsIndia | `ecourts-india`: bare string `eci_live_...` (41 chars). Vendor partner API `webapi.ecourtsindia.com`, Bearer auth. Not a government API: the government eCourts/NJDG portals publish none | `GET /api/partner/causelist/available-dates?state=DL` 200 with the key, 401 without or with a wrong key; 31 dates returned | `ecourts_available_dates`, `ecourts_facet_search` (both documented as free) | Case detail/search spend paid credits and are not exposed. No repo code or Lambda (wecare-mattercount, dastavez) reads this secret |
| Amadeus | `wecare/amadeus-travel-builder`: bare key string, `X-API-Key` | airlines 200, locations 200 | `amadeus_airline_lookup`, `amadeus_place_search` | none; flight search stays in wecare-travel-flights |
| Plivo | `wecare/plivo/api`: auth_id, auth_token (+ number/app metadata) | account 200, numbers 200 (1), calls 200 (50 in 7 days, 47 ANSWER, 3 DELAYED NEGOTIATION), messages 200 (0) | `plivo_account`, `plivo_numbers`, `plivo_recent_activity` (no phone numbers returned) | none |
| Razorpay | `wecare/razorpay/api`: key_id, key_secret | payments 200, settlements 200; 90 days: 50 payments (34 captured, 16 failed), captured net 1,778,695 paise; 14 settlements, processed 1,778,693 paise | `razorpay_list_payments`, `razorpay_list_settlements`, new `razorpay_summary` | none; refunds stay in razorpay_refund |
| GitHub | `wecare/github/actions-read`: note, token. **token is blank** (revoked 23 Dec) | operator `gh` login passes get_user, get_repo, list_workflows | none | Store a new read-only fine-grained PAT, then add tools |
| GitLab | none | n/a | none | No credential; no authorized project named |
| Microsoft Advertising, UET, Entra | none. 24 secrets listed; none match microsoft, bing-ads, uet or entra (only `wecare/bing/api`, Webmaster) | n/a | none | Owner setup, SETUP-MICROSOFT.md steps 1-4 |
| OpenAI Ads Manager | `wecare/openai-conversions-api` absent. Ads API is `api.ads.openai.com/v1` with a key issued in Ads Manager > Settings | `GET /v1/ad_account` with `wecare/ai/openai`: 403 "Unauthorized to read ads data" | none | Ads Manager API key |

Note on Sinch: `scripts/provider_allowlist.py` confines Sinch hosts and secrets to the RCS modules, and the hub package ships inside the Google MCP Lambda. So the RCS read lives in `scripts/` as an operator probe, not as a hub tool.

## Tool mounting
`ph_business.py` tools are registered by `ph_hub.build_gateway(extra_services=True)`, which the Google MCP mount leaves off because its role cannot read these secrets. They are not callable through the MCP endpoint until the owner grants the role read on the four secrets and enables them. They have been exercised in-process through the gateway with real credentials.

## Kiro and Claude Code
Both use the existing Google MCP endpoint, no second server (config in MCP-CONNECT.md). Discovery verified 24 Dec 2026:
- `GET /.well-known/oauth-protected-resource/api/integrations/google/mcp` 200, resource `https://wecare.digital/api/integrations/google/mcp`
- `GET /.well-known/oauth-authorization-server/api/integrations/google` 200, S256 only, registration at `/oauth/register`
- unauthenticated `POST` to the endpoint: 401 with a `WWW-Authenticate` resource_metadata hint
The AI Workspace API (`/api/ws-ai/*`, unauthenticated call returns 401) is staff-Cognito only and is not an MCP endpoint; do not point MCP clients at it.
