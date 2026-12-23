"""Service registry. One row per service the hub manages or reuses.

`implemented` means code for the capability exists in this package (or the reused connection is
complete). It does NOT mean the service works: only live probe evidence moves a service past
"registered" (see ph_capability).
"""
from ph_capability import Descriptor

G_OAUTH = ("wecare/seo/google-oauth", ("client_email", "private_key"))

DESCRIPTORS = (
    # ---- priority 1: tracking -------------------------------------------------
    Descriptor("google-tag-manager", "Google Tag Manager (web + server)", "Google", 1,
               "Workload Identity Federation -> SA impersonation (prod); isolated gcloud + stored SA key (operator probe only)",
               implemented=True, secrets=(G_OAUTH,),
               required_tests=("list_containers", "live_version", "audit_tracking"),
               operational_path="production",
               next_step="Create the WIF pool/provider (docs/platform-hub/SETUP-GOOGLE.md) then retire the stored SA key."),
    Descriptor("openai-ads", "OpenAI Ads conversion tracking (CAPI + pixel)", "Cross-platform", 1,
               "Bearer API key from Secrets Manager (no OAuth available)", reuse="lambda_utils.openai_capi (same secret)",
               implemented=True, secrets=(("wecare/openai-conversions-api", ("api_key",)),),
               required_tests=("audit_tracking", "capi_validate_only"),
               operational_path="production",
               next_step="Create secret wecare/openai-conversions-api {api_key} from Ads Manager > Conversions; server-side purchases are not being sent until it exists."),
    # ---- priority 2: reused connections and revenue truth --------------------------
    Descriptor("razorpay", "Razorpay payments, settlements, attribution truth", "Razorpay", 2,
               "Basic auth key pair from Secrets Manager (read-only calls)", reuse="wecare/razorpay/api, razorpay_verify.py, razorpay_refund.py",
               implemented=True, secrets=(("wecare/razorpay/api", ("key_id", "key_secret")),),
               required_tests=("list_payments", "list_settlements"),
               operational_path="production",
               next_step="Refund wrapper intentionally not in hub: use existing razorpay_refund (FINANCIAL, approval)."),
    Descriptor("aws-core", "AWS Core (Lambda, API Gateway, DynamoDB, S3, CloudWatch)", "AWS", 2,
               "IAM Identity Center / role credentials (short-lived)", reuse="aws-mcp server in ~/.kiro/settings/mcp.json",
               implemented=True, required_tests=("aws_mcp_run_script", "sts_identity", "lambda_list", "dynamodb_list", "cloudwatch_alarms", "apigw_list"),
               next_step="Read-only is the default; deployments stay behind approval."),
    Descriptor("aws-data-analytics", "AWS Data Analytics MCP", "AWS", 2, "n/a",
               reuse="no AWS Data Analytics MCP entry found in ~/.kiro/settings/mcp.json",
               next_step="Connection not discovered. Add the awslabs data-processing MCP only if wanted; otherwise use aws-core."),
    Descriptor("github", "GitHub (repos, PRs, Actions, OIDC deploys)", "GitHub", 2,
               "gh CLI keyring login (operator); Actions OIDC for pipelines", reuse="existing gh login (wecare-digital)",
               implemented=True, required_tests=("get_user", "get_repo", "list_workflows"),
               next_step="Create the AWS OIDC deploy role (infra/platform-hub.yml) and a GCP WIF provider for Actions."),
    Descriptor("google-ga4", "Google Analytics 4", "Google", 2, "Owner OAuth via wecare-google-mcp", reuse="wecare-google-mcp (not deployed)",
               secrets=(("wecare/google/mcp-oauth", ("client_secret",)),),
               next_step="Deploy wecare-google-mcp and complete owner OAuth."),
    Descriptor("google-search-console", "Google Search Console", "Google", 2, "Owner OAuth via wecare-google-mcp", reuse="wecare-google-mcp (not deployed)",
               secrets=(("wecare/google/mcp-oauth", ("client_secret",)),), next_step="Deploy wecare-google-mcp and complete owner OAuth."),
    Descriptor("google-ads", "Google Ads (all campaign types)", "Google", 2, "Owner OAuth + developer token", reuse="wecare-google-mcp (read-only GAQL)",
               secrets=(("wecare/google/ads", ("developer_token", "customer_id")),),
               next_step="Deploy wecare-google-mcp; budget/campaign mutations need a BUDGET-risk tool and approval."),
    # ---- priority 3: not yet built -------------------------------------------------
    Descriptor("bing-webmaster", "Bing Webmaster Tools API", "Microsoft", 3, "API key from Secrets Manager",
               secrets=(("wecare/bing/api", ("api_key",)),), implemented=True, required_tests=("get_user_sites", "url_submission_quota", "sitemaps"),
               operational_path="production",
               next_step="Read-only tools exist (sites, crawl stats, quota, sitemaps). Not mounted in the owner MCP: its role cannot read wecare/bing/api."),
    Descriptor("indexnow", "IndexNow", "Microsoft", 3, "Key file hosted on the site (+ secret wecare/indexnow)", implemented=True,
               secrets=(("wecare/indexnow", ("key",)),), operational_path="production",
               next_step="Tool exists (WRITE, dry-run, approval). Create the key, host https://wecare.digital/<key>.txt, store secret wecare/indexnow {key}."),
    Descriptor("microsoft-advertising", "Microsoft Advertising (Bing Ads) + UET", "Microsoft", 3,
               "Entra ID OAuth (delegated, refresh token) + developer token", next_step="Not built. See docs/platform-hub/SETUP-MICROSOFT.md."),
    Descriptor("microsoft-entra", "Microsoft Entra ID app registration", "Microsoft", 3, "OAuth 2.0 auth code + PKCE",
               next_step="Not built. Create the app registration per SETUP-MICROSOFT.md."),
    Descriptor("meta-ads", "Meta Ads + Conversions API", "Cross-platform", 3, "System-user token + appsecret_proof (Secrets Manager)",
               reuse="wecare/meta-system-user-token (token has ads_read AND ads_management: every write must be approval-gated)",
               secrets=(("wecare/meta-system-user-token", ("access_token", "app_secret")),), implemented=True, required_tests=("permissions", "ad_accounts"),
               operational_path="production",
               next_step="Read-only insights tools exist. CAPI reconciliation and any budget tool (BUDGET risk, approval) not built."),
    Descriptor("google-merchant", "Google Merchant Center", "Google", 3, "WIF -> SA (Merchant API; add the SA as a Merchant Center user)",
               next_step="Not built. See docs/platform-hub/MODULES.md."),
    Descriptor("google-bigquery", "BigQuery", "Google", 3, "WIF -> SA (roles/bigquery.dataViewer + jobUser, read-only)",
               reuse="No connector exists in this repo; data lives in project wecaredigitalbw (VayuLok runs on Cloud Run)",
               next_step="Not built. Reuse the project, add a read-only WIF service account."),
    Descriptor("google-vertex", "Vertex AI", "Google", 3, "WIF -> SA", next_step="Not built."),
    Descriptor("google-firebase", "Firebase", "Google", 3, "WIF -> SA", next_step="Not built."),
    Descriptor("google-maps", "Google Maps Platform", "Google", 3, "API key (restricted)", secrets=(("wecare/google-maps", ("api_key",)),),
               required_tests=("geocode",), next_step="Probe only. Restrict the key to the Maps APIs and server IPs/referrers in Cloud Console."),
    Descriptor("schema-seo", "Schema.org / JSON-LD audit", "SEO", 2, "none (public HTTP, allowlisted host)", implemented=True,
               operational_path="production", required_tests=("audit_home", "no_schema_errors_home"),
               next_step="Mounted in the owner MCP as schema_audit_url. Sitemap/canonical/indexing audit and JSON-LD generation not built."),
)

BY_ID = {d.id: d for d in DESCRIPTORS}

# Which offline test modules cover which services (for the unit-test column only).
UNIT_TEST_MODULES = {
        "test_platform_hub_gtm": ("google-tag-manager",),
    "test_platform_hub_openai_ads": ("openai-ads",),
    "test_platform_hub_razorpay": ("razorpay",),
    "test_platform_hub_schema_bing_meta": ("schema-seo", "bing-webmaster", "indexnow", "meta-ads"),
    "test_platform_hub_google_auth": ("google-tag-manager",),
}
