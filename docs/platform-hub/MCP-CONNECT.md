# Connecting MCP clients to the WECARE.DIGITAL Google MCP

Endpoint (deployed, `wecare-google-mcp` alias `live` v2, byte-identical to merged source 98a2f98):
`https://wecare.digital/api/integrations/google/mcp` (Streamable HTTP, OAuth 2.1 + PKCE S256, owner account only).

There is no unified multi-provider MCP endpoint. None is advertised until one is deployed and verified.

## Compatibility, re-measured 24 Dec 2026 00:20 IST (after the front-door deploy at 23 Dec 18:39 UTC)

| Client | Discovery | Registration (DCR) | Authorize | Status |
|---|---|---|---|---|
| ChatGPT connector | works | works (ChatGPT redirects allow-listed) | owner Google sign-in not yet done | Ready, not verified end to end |
| MCP TypeScript SDK 1.32.3 (MCP Inspector is built on it; Claude Code assumed same) | **works**: PRM without the 401 hint (path-inserted, 200 JSON) and RFC 8414 path-inserted AS metadata on the first try | **works**: `http://127.0.0.1:33418/callback` accepted (`loopback` is enabled live) | 302 to accounts.google.com when the client sends `state`; **without `state` the server answers `invalid_request: state required`** | Works up to the Google login |
| MCP Python SDK 2.4.1 | **works**: PRM from the 401 hint, AS metadata from RFC 8414 path insertion, issuer validated | not run | not run | Discovery verified |
| Kiro, VS Code (own client) | not run | not run | not run | Not verified |
| Browser navigation | `GET /mcp` 405; `/mcp/` and `/api/integrations/google` 404, by design | n/a | n/a | Expected |

`python scripts/google_mcp_acceptance.py`: 17/17. Both unblocking changes are live: the front door (`OauthDiscoveryFunction`, stack `wecare-gen3-front-door-prod` updated 23 Dec 18:39 UTC) and `loopback` in `ALLOWED_CLIENT_REDIRECTS` on `wecare-google-mcp`.

Compatibility note: the server requires the OAuth `state` parameter. OAuth 2.1 lets PKCE replace `state` for CSRF protection, so a client that omits `state` is spec-compliant but will be refused here. Keep the requirement unless a real client is seen failing on it.

## Client configuration

ChatGPT: Settings > Connectors > Add custom connector > URL `https://wecare.digital/api/integrations/google/mcp`, authentication OAuth. Sign in as the owner account.

Claude Code:
```bash
claude mcp add --transport http wecare-google https://wecare.digital/api/integrations/google/mcp
# then inside Claude Code: /mcp  -> wecare-google -> Authenticate
```

Kiro (`~/.kiro/settings/mcp.json` or workspace `.kiro/settings/mcp.json`):
```json
{ "mcpServers": { "wecare-google": { "url": "https://wecare.digital/api/integrations/google/mcp" } } }
```

VS Code (`.vscode/mcp.json`):
```json
{ "servers": { "wecare-google": { "type": "http", "url": "https://wecare.digital/api/integrations/google/mcp" } } }
```

MCP Inspector:
```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP, URL https://wecare.digital/api/integrations/google/mcp, then "Open Auth Settings" -> Quick OAuth Flow
```

TypeScript SDK (script):
```js
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const transport = new StreamableHTTPClientTransport(new URL("https://wecare.digital/api/integrations/google/mcp"), { authProvider });
await new Client({ name: "wecare-script", version: "1" }).connect(transport);   // authProvider: an OAuthClientProvider with a loopback redirect
```

Python SDK:
```python
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client
async with streamablehttp_client("https://wecare.digital/api/integrations/google/mcp", auth=oauth_provider) as (r, w, _):
    async with ClientSession(r, w) as s:
        await s.initialize(); print(await s.list_tools())
```

Only the owner Google account can complete sign-in (`OWNER_EMAILS`). Every other account is refused at the callback.

## AI Workspace is not an MCP endpoint
`/api/ws-ai/*` (AI Workspace) accepts staff Cognito tokens only (401 without one, 24 Dec 2026). Do not register it in Kiro, Claude Code or ChatGPT. MCP discovery for the Google MCP was re-checked the same day: protected-resource metadata 200 at `/.well-known/oauth-protected-resource/api/integrations/google/mcp`, authorization-server metadata 200 at `/.well-known/oauth-authorization-server/api/integrations/google` (S256, dynamic registration). Kiro and Claude Code end-to-end sign-in is still not run.

## Re-test
```bash
python scripts/google_mcp_acceptance.py          # 17/17 on 24 Dec 2026
```
