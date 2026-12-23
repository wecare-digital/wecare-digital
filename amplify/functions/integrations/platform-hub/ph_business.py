"""Mounts the business-provider adapters (Sinch, Plivo, Amadeus, eCourts, SEO tools, GitHub, GitLab) on a Gateway.
Called from ph_hub.build_gateway only when `extra_services` is on, so existing behaviour is unchanged. No adapter makes a
network call or reads a secret while it is being built; secrets are read lazily when a tool runs.
This module names no provider host and no provider secret id. Everything provider-specific is configuration (names only here):
  PLATFORM_HUB_DIRECT_SMS     "enabled" registers sinch_sms_send, plivo_send_sms and plivo_list_messages. Default off, because
                              scripts/provider_allowlist.py keeps Plivo off the SMS path and limits Sinch SMS to the customer-alert
                              workflow; turning it on is an owner policy decision.
  PLATFORM_HUB_SEND_ALLOWLIST comma separated E.164 test recipients; empty = every live SMS/RCS send is refused
  SINCH_SMS_SECRET, SINCH_RCS_SECRET                      secret ids (existing: wecare/sinch/sms, wecare/sinch/rcs)
  SINCH_SMS_URL, SINCH_RCS_AUTH_URL, SINCH_RCS_API_BASE   endpoints, same values as the existing Sinch modules
  PLIVO_SECRET                                            secret id (existing: wecare/plivo/api)
  AMADEUS_SECRET, AMADEUS_GATEWAY_URL                     as the travel-flights Lambda (bare-string secret)
  GITHUB_ALLOWED_OWNERS (default wecare-digital), GITHUB_TOKEN_SECRET (suggested wecare/github-mcp-token {token})
  GITLAB_ALLOWED_PROJECTS, GITLAB_BASE_URL, GITLAB_TOKEN_SECRET   no defaults: GitLab stays "not configured" until all are set
Unset secret ids read as "no secret", so each tool fails closed with its own "not configured" message.
Write tools (sends, create issue, comment) are registered only when `writes_on`, like the GTM writers.
"""
import ph_amadeus
import ph_ecourts
import ph_plivo
import ph_seo_tools
import ph_sinch
import ph_vcs
DIRECT_SMS_TOOLS = ("sinch_sms_send", "plivo_send_sms", "plivo_list_messages")
def mount(gw, secrets, http, env, writes_on: bool) -> None:
    def secret(env_name: str):
        def get():
            name = env.get(env_name, "").strip()
            return (secrets.get(name) or {}) if name else {}
        return get
    def amadeus_key() -> str:
        name, getter = env.get("AMADEUS_SECRET", "").strip(), getattr(secrets, "get_text", None)
        return getter(name) if name and getter else ""
    allow = lambda: env.get("PLATFORM_HUB_SEND_ALLOWLIST", "")  # noqa: E731
    endpoints = {k: env.get(v, "") for k, v in ph_sinch.ENDPOINT_ENV.items()}
    sinch = ph_sinch.SinchAdapter(secret("SINCH_SMS_SECRET"), secret("SINCH_RCS_SECRET"), http, allow, endpoints)
    plivo = ph_plivo.PlivoAdapter(secret("PLIVO_SECRET"), http, allow)
    owners = [o.strip() for o in env.get("GITHUB_ALLOWED_OWNERS", "").split(",") if o.strip()] or list(ph_vcs.DEFAULT_GITHUB_OWNERS)
    gh_secret, gl_secret = env.get("GITHUB_TOKEN_SECRET", "").strip(), env.get("GITLAB_TOKEN_SECRET", "").strip()
    github = ph_vcs.GitHubAdapter(lambda: (secrets.get(gh_secret) or {}).get("token", "") if gh_secret else "", http, owners)
    gitlab = ph_vcs.GitLabAdapter(lambda: (secrets.get(gl_secret) or {}).get("token", "") if gl_secret else "", http,
                                  env.get("GITLAB_ALLOWED_PROJECTS", "").split(","), env.get("GITLAB_BASE_URL", ""))
    amadeus = ph_amadeus.AmadeusAdapter(amadeus_key, http, env.get("AMADEUS_GATEWAY_URL", ""))
    direct_sms = env.get("PLATFORM_HUB_DIRECT_SMS", "") == "enabled"
    groups = [sinch.tools(), plivo.tools(), amadeus.tools(), ph_ecourts.EcourtsAdapter().tools(),
              ph_seo_tools.SeoAuditAdapter().tools(), github.tools(writes_on), gitlab.tools(writes_on)]
    for tools in groups:
        for t in tools:
            if t.risk != "read" and not writes_on:
                continue
            if t.name in DIRECT_SMS_TOOLS and not direct_sms:
                continue
            gw.register(t)
