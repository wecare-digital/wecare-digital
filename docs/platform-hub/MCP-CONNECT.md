# Connecting MCP clients to the WECARE.DIGITAL Google MCP

Endpoint (deployed, `wecare-google-mcp` alias `live` v2, byte-identical to merged source 98a2f98):
`https://wecare.digital/api/integrations/google/mcp` (Streamable HTTP, OAuth 2.1 + PKCE S256, owner account only).

There is no unified multi-provider MCP endpoint. None is advertised until one is deployed and verified.

## Compatibility, measured 24 Dec 2026

| Client | Discovery | Registration (DCR) | Sign-in | Status |
|---|---|---|---|---|
| ChatGPT connector | works: uses the `resource_metadata` URL from the 401, then OIDC path-append metadata | works (ChatGPT redirect URIs are allow-listed) | owner Google sign-in, not yet done | **Ready, not verified end to end** (needs the owner sign-in) |
| MCP TypeScript SDK 1.32.3 (MCP Inspector is built on it; Claude Code also uses it, assumed same behaviour) | **fails today.** It tries RFC 8414 path insertion first (`/.well-known/oauth-authorization-server/api/integrations/google`: 301 then 404), then OIDC path insertion (same), then OIDC path append, which returns 200 but fails the SDK's OIDC schema: `jwks_uri`, `subject_types_supported` and `id_token_signing_alg_values_supported` are absent | fails: only ChatGPT redirects are allowed; these clients register `http://localhost:<port>/callback` | n/a | **Blocked** on two changes below |
| Same SDK with the merged front-door mapping simulated (`/tmp` probe rewriting the two path-inserted URLs as `OauthDiscoveryFunction` does) | **works on the first probe** (issuer, token and registration endpoints returned) | as above | n/a | proves the front-door deploy fixes discovery |
| MCP Python SDK, Kiro, VS Code (own client) | not run against this endpoint | same loopback restriction | n/a | Not verified |
| Browser navigation to the URL | `GET /mcp` returns 405 by design; `/mcp/` (trailing slash) and `/api/integrations/google` return 404 by design | n/a | n/a | Expected. A browser cannot use an MCP endpoint |
| Authorized AWS workloads | no AWS-IAM auth path on this endpoint; workloads use the platform-hub library directly | n/a | n/a | Not applicable |

The 404s people see are: (1) opening `/mcp/` or the base path in a browser, and (2) the root-level discovery URLs above (301 to a trailing-slash HTML 404). Unauthenticated protocol requests correctly get `401` with `WWW-Authenticate: Bearer resource_metadata=...`.

## Changes that unblock non-ChatGPT clients
1. **Deploy the front door** (`amplify/infra/gen3-front-door.json`, merged in #4033). Live stack `wecare-gen3-front-door-prod` differs from the repo by exactly one new CloudFront Function (`OauthDiscoveryFunction`), three new cache behaviors for the path-inserted URLs, and a `DependsOn` change. Procedure: `docs/runbooks/gen3-cutover.md` "Changing the front door" (change set first). Needs owner approval: it changes the production distribution.
2. **Allow loopback redirects**: branch `fix/p0-registers-hardening` adds an opt-in `loopback` token to `ALLOWED_CLIENT_REDIRECTS` (RFC 8252 section 7.3; literal loopback hosts, port 1024-65535, plain path). After it is merged and deployed, set
   `ALLOWED_CLIENT_REDIRECTS=https://chatgpt.com/connector_platform_oauth_redirect,https://chatgpt.com/connector/oauth/{id},loopback`
   on `wecare-google-mcp`. Needs owner approval (production env change).

## Client configuration (valid once the two changes are live; ChatGPT works now)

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

## Re-test
```bash
python scripts/google_mcp_acceptance.py          # 14/17 today; 17/17 expected after the front-door deploy
```
