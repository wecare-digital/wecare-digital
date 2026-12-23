#!/usr/bin/env python3
"""Render docs/platform-hub/audit/API-AUTH-NONE-REVIEW.md from api_none_review.json, api_probes.json (offline)."""
import json, pathlib, collections
from audit_common import parser
OUT = pathlib.Path(__file__).resolve().parents[2] / "docs/platform-hub/audit/API-AUTH-NONE-REVIEW.md"
# Findings that override the committed register after reading handler source / live config in this audit.
OVERRIDE = {
 "POST /razorpay-abandoned-checkout": ("SUSPECT", "Accepts unsigned requests by design (handler docstring lines 15-17; previously reported). Writes one PII-safe WebhookDedup row per distinct body, so an anonymous caller can fill the table (TTL bounds it). Fix is PR #4042, not deployed. Live artifact == origin source (verified)."),
 "POST /webhook/sinch-rcs": ("SUSPECT", "Signature check is skipped when `wecare/sinch/rcs` has no `webhook_secret`; live secret has key names app_id, bot_id, password, project_id, username only (verified). `rcs-dlr` handler logs `rcs_dlr_unverified_callback` and still processes the events in `_UNVERIFIED_ALLOWED_EVENTS`. Register says HMAC verified: stale."),
 "POST /razorpay-webhook": ("WEBHOOK-SIGNED (weakened)", "HMAC-SHA256 with compare_digest, fails closed; empty-body probe returns 401 (verified). BUT the live `webhook_secret` value appears in public git history (commit fb838fb18, MIGRATION-REFERENCE.md; verified by value match), so anyone can forge a valid signature. Mitigated in code only for order creation and wallet top-up, which re-read state from Razorpay's API."),
 "POST /plivo/answer": ("WEBHOOK-SIGNED (weakened)", "Plivo V3 signature or answer-token. Live `wecare/plivo/api.auth_token` appears in public git history (commit 8f2b6823b, tests/test_plivo_routes.py; verified), so V3 signatures can be forged for the recording/hangup/events routes. Empty-body probe: 403."),
}
PLIVO_WEAK = {"POST /plivo/dial-events", "POST /plivo/events", "POST /plivo/fallback", "POST /plivo/hangup", "POST /plivo/recording"}

def main():
    parser(__doc__).parse_args()
    R = json.load(open("/tmp/audit-out/api_none_review.json")); P = json.load(open("/tmp/audit-out/api_probes.json"))["probes"]
    routes = R["routes"]
    def cls(r):
        k = r["route"]
        if k in OVERRIDE: return OVERRIDE[k][0]
        if k in PLIVO_WEAK: return "WEBHOOK-SIGNED (weakened)"
        if not r["registered"]: return "APP-AUTH (OAuth in code)"
        return {"PROVIDER-SIGNED": "WEBHOOK-SIGNED", "STAFF": "APP-AUTH (staff)", "CUSTOMER-OWNER": "APP-AUTH (customer)",
                "PUBLIC": "PUBLIC (cors preflight)" if r["public_kind"] == "cors-preflight" else "INTENTIONALLY PUBLIC"}[r["register_class"]]
    cnt = collections.Counter(cls(r) for r in routes)
    md = ["# API Gateway `zllr9lrg7j` routes with AuthorizationType NONE", "",
          "Evidence date: 2026-12-23. Live routes read with `scripts/audit/api_none_review.py` (GetRoutes/GetIntegrations). Controls come from the committed register `docs/continuity/API-AUTHORIZATION-REGISTER.json` (**previously reported**); every evidence marker in it was re-matched against source at `origin/wecare.digital` @ `764f03dc3` (0 stale, **verified**). High-risk handlers were re-read in this audit. Probes: `scripts/audit/api_probes.py` (GET or empty-body POST, no credentials).", "",
          "## Result", "", "Live: 389 routes, **388 with AuthorizationType NONE**, 1 JWT (`POST /mattercount/v1`). Stage default throttle 100 rps / burst 200; 45 per-route overrides. No WAF web ACL is attached (see security snapshot).", "",
          "| Classification | Routes |", "|---|---|"] + ["| %s | %d |" % kv for kv in sorted(cnt.items(), key=lambda x: -x[1])]
    md += ["", "Definitions: **APP-AUTH** = the Lambda enforces a Cognito staff/customer session or OAuth token before any work; **WEBHOOK-SIGNED** = provider signature checked in code; **INTENTIONALLY PUBLIC** = anonymous by design with documented caps; **SUSPECT** = control missing or ineffective.", "",
           "## SUSPECT and weakened routes", "", "| Route | Classification | Evidence | Owner action |", "|---|---|---|---|"]
    acts = {"POST /razorpay-abandoned-checkout": "Merge and deploy PR #4042 (needs release owner).", "POST /webhook/sinch-rcs": "Add a webhook secret to the Sinch app and `wecare/sinch/rcs.webhook_secret` (owner action in Sinch console); then handler fails closed.",
            "POST /razorpay-webhook": "Rotate the Razorpay webhook secret in Dashboard and `wecare/razorpay-webhook` (payment path: owner approval).", "POST /plivo/answer": "Rotate Plivo auth token (owner approval)."}
    for r in routes:
        k = r["route"]
        if k in OVERRIDE:
            md.append("| `%s` | %s | %s | %s |" % (k, OVERRIDE[k][0], OVERRIDE[k][1], acts[k]))
        elif k in PLIVO_WEAK:
            md.append("| `%s` | WEBHOOK-SIGNED (weakened) | Same Plivo auth token exposure as `POST /plivo/answer`; V3 signature required, fails closed. | Rotate Plivo auth token. |" % k)
    md += ["", "## Public and provider-facing routes (non-preflight)", "", "| Route | Function | Classification | Control in code |", "|---|---|---|---|"]
    for r in routes:
        if r["register_class"] in ("PUBLIC", "PROVIDER-SIGNED") and r["public_kind"] != "cors-preflight":
            md.append("| `%s` | %s | %s | %s |" % (r["route"], r["function"].replace(":live", ""), cls(r), "; ".join(r["controls"]).replace("|", "/")[:400]))
    md += ["", "## Google MCP routes (not yet in the committed register)", "",
           "| Route | Classification | Evidence |", "|---|---|---|"]
    for r in routes:
        if not r["registered"]:
            md.append("| `%s` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |" % r["route"])
    md += ["", "## CORS preflight (OPTIONS)", "", "%d OPTIONS routes are public by design and return headers only." % cnt["PUBLIC (cors preflight)"], "",
           "## Staff and customer routes (app-level auth in code)", "", "Gateway auth is NONE; each Lambda calls `require_auth` / customer-session checks. Counts per function:", "", "| Function | Staff | Customer |", "|---|---|---|"]
    per = collections.defaultdict(lambda: [0, 0])
    for r in routes:
        if r["register_class"] == "STAFF": per[r["function"].replace(":live", "")][0] += 1
        if r["register_class"] == "CUSTOMER-OWNER": per[r["function"].replace(":live", "")][1] += 1
    for f, (s, c) in sorted(per.items(), key=lambda x: -sum(x[1])):
        md.append("| %s | %d | %d |" % (f, s, c))
    md += ["", "Authorization architecture risk (**verified**): because the gateway authorizer is absent on 388 routes, every route relies on each Lambda remembering to authenticate. The register shows 0 gaps today and the negative probes below confirm 401 on sampled staff routes (**verified**).", "",
           "`POST /dastavez/legal/ai` -> `wecare-dastavez-sonnet-Draft-updnGsllz0DD` (CUSTOMER-OWNER): customer-pool access token required; register records a global daily cap of 100 and per-customer cap of 2. Unauthenticated probe returns 401 (**verified** again this audit). The function has no `live` alias, no source in this repo, and a `Draft` name: provenance **unverified**.", "",
           "## Negative probes run this audit", "", "| Request | Status | Expected | Result |", "|---|---|---|---|"]
    md += ["| `%s` | %s | %s | %s |" % (p["request"], p["status"], "/".join(map(str, p["expected"])), "pass" if p["ok"] else "UNEXPECTED") for p in P]
    md += ["", "432 on `/wa-business/flow-data` is Meta Flows' own 'signature invalid' status. `POST /razorpay-abandoned-checkout` was deliberately not probed (known to accept unsigned requests and would write a row)."]
    OUT.write_text("\n".join(md) + "\n"); print("rendered", dict(cnt))

main()
