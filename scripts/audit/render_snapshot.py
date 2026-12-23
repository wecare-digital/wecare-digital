#!/usr/bin/env python3
"""Render docs/platform-hub/audit/SECURITY-AND-COST-SNAPSHOT.md from secrets.json and security_cost.json (offline)."""
import json, pathlib
from audit_common import parser
OUT = pathlib.Path(__file__).resolve().parents[2] / "docs/platform-hub/audit/SECURITY-AND-COST-SNAPSHOT.md"
J = lambda n: json.load(open("/tmp/audit-out/" + n))

def main():
    parser(__doc__).parse_args()
    S, C = J("secrets.json"), J("security_cost.json")
    gd = C["guardduty"][0]; ct = C["cloudtrail"][0]; b = C["budgets"]; g = C["cost_30d"]["gross_before_credits"]; n = C["cost_30d"]["net_after_credits"]
    md = ["# Security services, secrets and cost snapshot", "",
          "Evidence date: 2026-12-23 (UTC), account 775261844268, us-east-1, SSO profile `wecare-admin`. Read-only: `scripts/audit/secrets_inventory.py`, `security_cost_snapshot.py`. All items below are **verified** unless labelled.", "",
          "## Security services", "",
          "| Service | State | Detail |", "|---|---|---|",
          "| GuardDuty | **enabled** (detector `%s`) | CloudTrail, DNS, flow logs, S3 data events, EBS malware, Lambda network logs, RDS login, EKS audit on; runtime monitoring and AI protection off. 1 active finding: %s |" % (gd["id"], ", ".join(gd["finding_types"])),
          "| Security Hub | **not subscribed** | `DescribeHub` -> InvalidAccessException (Security Hub CSPM and V2 not enabled) |",
          "| Inspector v2 | **all scan types disabled** | EC2, ECR, Lambda, Lambda code, code repository, AMI all DISABLED |",
          "| AWS Config | **no recorder** | no configuration recorder or delivery channel status |",
          "| AWS Backup | plan `%s`, vault `%s` | PITR is also on for all 82 DynamoDB tables. Plan targets/coverage not inspected (**unverified**) |" % (C["backup"]["plans"][0], C["backup"]["vaults"][0]),
          "| WAFv2 | **no web ACLs** | REGIONAL: %d, CLOUDFRONT: %d. `scripts/provision_travel_waf.py` is referenced in code but no ACL exists live |" % (len(C["waf"]["REGIONAL"]), len(C["waf"]["CLOUDFRONT"])),
          "| CloudTrail | trail `%s` | multi-region %s, log file validation %s, logging %s, KMS-encrypted **%s**, bucket `%s`. Event selectors (data events) not inspected (**unverified**) |" % (ct["name"], ct["multi_region"], ct["validation"], ct["logging"], ct["kms"], ct["s3"]),
          "| Root account | MFA enabled; **1 root access key exists** | `iam get-account-summary`. Owner decision: root key remediation is the final hardening task. GuardDuty's RootCredentialUsage finding (severity low) is consistent with this |", "",
          "## Budgets and anomaly detection", "", "| Budget | Limit | Actual spend this month |", "|---|---|---|"]
    md += ["| %s | %s | $%.2f |" % (x["name"], x["limit"], float(x["actual"])) for x in b]
    md += ["", "Both budgets are monthly cost budgets; `wecare-all-services-before-credits` is already over its $200 limit (**verified**). Whether alert actions are attached to the budgets was not inspected (**unverified**).", "",
           "Cost Anomaly Detection: monitor `%s` (dimensional, per service). Subscriptions: " % C["anomaly_monitors"][0]["name"] + "; ".join("`%s` daily, threshold %s" % (s["name"], s["threshold"] if not isinstance(s["threshold"], dict) else "$100 and 40% (AND)") for s in C["anomaly_subscriptions"]) + ".", "",
           "## Athena and schedules", "",
           "- Workgroup `wecare-analytics-governed`: enforced configuration **%s**, scan cutoff %d bytes (1 GiB), managed query results %s. The `primary` workgroup is not enforced (previously reported)." % (C["athena"]["enforce"], C["athena"]["bytes_scanned_cutoff"], C["athena"]["managed_results"]),
           "- EventBridge Scheduler (2 schedules): `wecare-seo-freshness-daily` (default group) %s, `%s`, target `%s` role `%s`; `wecare-cloud-qa-weekly` (group `wecare-cloud-qa`) %s, `%s`, target `%s`." % (
               C["scheduler"]["wecare-seo-freshness-daily"]["state"], C["scheduler"]["wecare-seo-freshness-daily"]["expr"], C["scheduler"]["wecare-seo-freshness-daily"]["target"], C["scheduler"]["wecare-seo-freshness-daily"]["role"],
               C["scheduler"]["wecare-cloud-qa-weekly"]["state"], C["scheduler"]["wecare-cloud-qa-weekly"]["expr"], C["scheduler"]["wecare-cloud-qa-weekly"]["target"]),
           "- Lambda account concurrency: 1000 total, 966 unreserved (only `wecare-google-mcp` has reserved concurrency among the audited functions).", "- CloudWatch: no alarm with prefix `wecare` is currently outside OK.", "",
           "## Cost, last 30 days (%s)" % C["cost_30d"]["period"], "",
           "Gross (credits and refunds excluded): **$%.2f**. Net after credits: **$%.2f**. The gap is credits, so the real run-rate is the gross number." % (g["total_usd"], n["total_usd"]), "",
           "| Service | Gross USD |", "|---|---|"] + ["| %s | %.2f |" % kv for kv in g["by_service"].items()]
    md += ["", "Two Amplify lines appear (`AWS Amplify` and `Amplify`) because Cost Explorer reports them under different service names (credit application differs). Kiro is the largest single line at $195.27.", "",
           "## Secrets inventory (metadata and key names only; values never read into output)", "",
           "All %d secrets: rotation **disabled** on every one; `wecare/openai-conversions-api` exists: **%s**. `LastAccessedDate` is unusable today (this audit read each secret once)." % (S["count"], S["openai_conversions_api_exists"]), "",
           "| Secret | Last changed | KMS key | Shape | Key names |", "|---|---|---|---|---|"]
    for s in S["secrets"]:
        kms = "default aws/secretsmanager" if s["KmsKeyId"].startswith("aws/") else "customer-managed CMK"
        keys = ", ".join("`%s`" % k + ("*" if k in s.get("EmptyKeys", []) else "") for k in s.get("Keys", [])) or "-"
        md.append("| `%s` | %s | %s | %s | %s |" % (s["Name"], s["LastChangedDate"][:10], kms, s["Shape"], keys))
    md += ["", "`*` = key present with an empty value (only `wecare/github/actions-read.token`). Raw-string secrets hold a single opaque value (no key names). Secrets that carry permanent private material: `wecare/seo/google-oauth` (service account private key, previously reported as owner-role), `wecare/flow-private-key`, `wecare/backup/recovery-passphrase`. `wecare/meta-system-user-token` bundles 23 fields (two apps, Threads, SIP password) in one secret readable by at least 9 of the 16 audited Lambda roles."]
    OUT.write_text("\n".join(md) + "\n"); print("rendered")

main()
