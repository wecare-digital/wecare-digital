# Kiro and Claude Code: connecting to the existing MCP endpoint
There is one remote MCP server: `wecare-google-mcp`, Streamable HTTP, OAuth 2.1 with PKCE S256, owner account only.
`https://wecare.digital/api/integrations/google/mcp`
Kiro and Claude Code connect to this URL. No second server, no local bridge process, no stored API key. The platform-hub tools (GTM, schema audit, and the extra-services tools described below) are served by the same Lambda, so they appear in the same `tools/list`.
Status: discovery and dynamic client registration were measured against the TypeScript and Python MCP SDKs (see `MCP-CONNECT.md`). Kiro and Claude Code themselves have **not** been run end to end against this server, and the owner Google sign-in has not been completed yet. Treat the snippets below as the intended configuration, not as verified results.
## Claude Code
User-wide (stored in `~/.claude.json`):
```bash
claude mcp add --transport http --scope user wecare-google https://wecare.digital/api/integrations/google/mcp
```
Per project, committed to the repository as `.mcp.json` (it holds a URL only, no secret):
```json
{
  "mcpServers": {
    "wecare-google": {
      "type": "http",
      "url": "https://wecare.digital/api/integrations/google/mcp"
    }
  }
}
```
Then sign in once: start `claude`, run `/mcp`, choose `wecare-google`, choose Authenticate. A browser opens at Google; sign in as the owner account. Any other account is refused at the callback.
Check:
```bash
claude mcp list            # wecare-google should read "Connected" after sign-in
claude mcp get wecare-google
```
Remove: `claude mcp remove wecare-google`.
## Kiro
Workspace file `.kiro/settings/mcp.json` or user file `~/.kiro/settings/mcp.json`. Add the entry beside the servers already there (the file also holds `aws-mcp`; do not replace it):
```json
{
  "mcpServers": {
    "wecare-google": {
      "url": "https://wecare.digital/api/integrations/google/mcp",
      "disabled": false
    }
  }
}
```
Kiro should reload the file when you save it; if it does not, restart the server from the panel. Open the MCP Servers panel, select `wecare-google`, and complete the browser sign-in as the owner account. Do not add `autoApprove` for any tool whose description says "Requires a signed approval token": those need a human decision each time.
If your Kiro build does not offer OAuth for a remote URL, use the standard bridge, which is a client-side helper and not a second server:
```json
{
  "mcpServers": {
    "wecare-google": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://wecare.digital/api/integrations/google/mcp"]
    }
  }
}
```
The bridge keeps its OAuth tokens in `~/.mcp-auth`. Treat that directory as a credential.
## What you will see in `tools/list`
- Owner MCP today: Google Analytics 4, Search Console and Ads read tools, GTM read tools, `schema_audit_url`, `platform_federation_check`. GTM write tools are listed only when `PLATFORM_HUB_WRITES=enabled`.
- Behind `extra_services` (not mounted in the owner MCP until the Lambda role can read the provider secrets; see `OWNER-ACTIONS.md`): Bing Webmaster, IndexNow, Meta, OpenAI Ads, Razorpay, and the business tools: `sinch_*`, `plivo_*`, `amadeus_*`, `ecourts_case_status`, `schema_generate_jsonld`, `seo_audit_site`, `github_*`, `gitlab_*`.
- Authoritative list: `TOOL-REGISTRY.md` (generated from code by `scripts/mcp_registry_export.py`).
## Rules the clients must respect
- READ tools run immediately. Every other tool needs `approval_token`: a signed, one-use token minted by a human for that exact tool and argument set (`python scripts/platform_hub.py approve --tool <name> --args '<json>' --approver <you>`). The model cannot mint one.
- Message sends (`sinch_rcs_send_text`, and when `PLATFORM_HUB_DIRECT_SMS=enabled` also `sinch_sms_send` and `plivo_send_sms`) default to `dry_run: true`, need a `consent` object, and only send live to numbers in `PLATFORM_HUB_SEND_ALLOWLIST`. With no allow-list set, a live send is refused.
- `gitlab_*` fails closed with "GitLab is not configured" until the owner sets `GITLAB_ALLOWED_PROJECTS`, `GITLAB_BASE_URL` and `GITLAB_TOKEN_SECRET`. `github_*` needs `GITHUB_TOKEN_SECRET`.
- The server requires the OAuth `state` parameter. A client that omits it is refused with `invalid_request: state required`.
## Troubleshooting
| Symptom | Cause | Action |
|---|---|---|
| 401 with a `WWW-Authenticate` hint, then a browser opens | Normal first connection | Complete the sign-in |
| `access_denied` after Google sign-in | Account is not in `OWNER_EMAILS` | Sign in as the owner |
| `invalid_request: state required` | Client omitted `state` | Update the client, or use the `mcp-remote` bridge |
| Tool list has no `sinch_*` or `github_*` | Extra services are not mounted in the owner MCP yet | Expected; owner action in `OWNER-ACTIONS.md` |
| `GET` of the URL in a browser returns 405 | The endpoint speaks MCP over POST | Expected |
Re-test the server side: `python scripts/google_mcp_acceptance.py`.
