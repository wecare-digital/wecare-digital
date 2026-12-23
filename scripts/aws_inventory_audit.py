#!/usr/bin/env python3
"""Read-only AWS inventory for the WECARE.DIGITAL platform hub.

  aws_inventory_audit.py [--profile wecare-admin] [--region us-east-1] [--out docs/platform-hub/aws-inventory.json]

Only List/Get/Describe calls. Records resource names, counts and configuration flags. It never reads
secret values, object contents, table items or log events, and it makes no mutating call. A service that
is not subscribed or not permitted is recorded as such, not treated as an error.
Status vocabulary: operational | configured | existing | missing | unnecessary | unknown.
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "docs" / "platform-hub" / "aws-inventory.json"


def _names(items, key):
    return sorted(i[key] for i in items if isinstance(i, dict) and key in i)


class Auditor:
    def __init__(self, session, region):
        self.s, self.region, self.rows = session, region, {}

    def client(self, name, region=None):
        return self.s.client(name, region_name=region or self.region)

    def record(self, key, status, **detail):
        self.rows[key] = {"status": status, **detail}

    def probe(self, key, fn):
        """Run one read-only probe. Not-subscribed/denied is data, not a crash."""
        try:
            fn()
        except Exception as exc:  # noqa: BLE001 - boundary: record the error class only
            code = getattr(exc, "response", {}).get("Error", {}).get("Code", type(exc).__name__)
            state = "missing" if code in {"InvalidAccessException", "SubscriptionRequiredException",
                                          "ResourceNotFoundException", "NoSuchEntity"} else "unknown"
            self.record(key, state, error=code)

    # ---- compute / edge ----
    def lambdas(self):
        c = self.client("lambda")
        fns = [f for p in c.get_paginator("list_functions").paginate() for f in p["Functions"]]
        by_rt = {}
        for f in fns:
            by_rt[f.get("Runtime", "image")] = by_rt.get(f.get("Runtime", "image"), 0) + 1
        self.record("lambda", "operational", count=len(fns), runtimes=by_rt,
                    wecare_google_mcp=[f["FunctionName"] for f in fns if f["FunctionName"] == "wecare-google-mcp"])

    def apigw(self):
        c = self.client("apigateway")
        apis = c.get_rest_apis(limit=500)["items"]
        v2 = self.client("apigatewayv2").get_apis()["Items"]
        self.record("apigateway", "operational", rest=_names(apis, "name"), http=_names(v2, "Name"))

    def cloudfront(self):
        c = self.client("cloudfront", "us-east-1")
        d = c.list_distributions().get("DistributionList", {}).get("Items", [])
        self.record("cloudfront", "operational" if d else "missing",
                    distributions=[{"id": x["Id"], "aliases": x.get("Aliases", {}).get("Items", []),
                                    "waf": bool(x.get("WebACLId"))} for x in d])

    # ---- data ----
    def dynamodb(self):
        c = self.client("dynamodb")
        t = [n for p in c.get_paginator("list_tables").paginate() for n in p["TableNames"]]
        self.record("dynamodb", "operational", count=len(t), tables=t)

    def rds(self):
        c = self.client("rds")
        i, k = c.describe_db_instances()["DBInstances"], c.describe_db_clusters()["DBClusters"]
        self.record("rds_aurora", "operational" if (i or k) else "unnecessary",
                    instances=_names(i, "DBInstanceIdentifier"), clusters=_names(k, "DBClusterIdentifier"))

    def s3(self):
        c = self.client("s3")
        b = _names(c.list_buckets()["Buckets"], "Name")
        self.record("s3", "operational", count=len(b), buckets=b)

    def backup(self):
        c = self.client("backup")
        p, v = c.list_backup_plans()["BackupPlansList"], c.list_backup_vaults()["BackupVaultList"]
        self.record("backup", "configured" if p else "missing", plans=_names(p, "BackupPlanName"),
                    vaults=_names(v, "BackupVaultName"))

    # ---- identity ----
    def cognito(self):
        c = self.client("cognito-idp")
        pools = c.list_user_pools(MaxResults=60)["UserPools"]
        self.record("cognito", "operational" if pools else "unnecessary", pools=_names(pools, "Name"))

    def identity_center(self):
        c = self.client("sso-admin")
        inst = c.list_instances()["Instances"]
        self.record("iam_identity_center", "operational" if inst else "missing", instances=len(inst))

    def iam(self):
        c = self.client("iam", "us-east-1")
        a = c.get_account_summary()["SummaryMap"]
        self.record("iam", "operational", users=a["Users"], roles=a["Roles"], policies=a["Policies"],
                    root_access_keys=a["AccountAccessKeysPresent"], root_mfa=bool(a["AccountMFAEnabled"]))

    def kms(self):
        c = self.client("kms")
        k = [x for p in c.get_paginator("list_aliases").paginate() for x in p["Aliases"]
             if not x["AliasName"].startswith("alias/aws/")]
        self.record("kms", "operational", customer_aliases=_names(k, "AliasName"))

    def secrets(self):
        c = self.client("secretsmanager")
        s = [x for p in c.get_paginator("list_secrets").paginate() for x in p["SecretList"]]
        self.record("secrets_manager", "operational", count=len(s), names=sorted(x["Name"] for x in s),
                    rotation_enabled=sorted(x["Name"] for x in s if x.get("RotationEnabled")),
                    values_read=False)

    # ---- AI ----
    def bedrock(self):
        c = self.client("bedrock")
        m = c.list_foundation_models()["modelSummaries"]
        prof = c.list_inference_profiles(typeEquals="SYSTEM_DEFINED")["inferenceProfileSummaries"]
        self.record("bedrock", "existing", models=len(m), inference_profiles=len(prof),
                    invocation_verified=False, note="catalog only; see ai_gateway_audit.py for permissions")
        ag = self.client("bedrock-agent")
        a, k, f = (ag.list_agents()["agentSummaries"], ag.list_knowledge_bases()["knowledgeBaseSummaries"],
                   ag.list_flows()["flowSummaries"])
        self.record("bedrock_agents", "unnecessary" if not (a or k or f) else "existing",
                    agents=len(a), knowledge_bases=len(k), flows=len(f))
        ac = self.client("bedrock-agentcore-control")
        rt, gw = ac.list_agent_runtimes()["agentRuntimes"], ac.list_gateways()["items"]
        self.record("bedrock_agentcore", "unnecessary" if not (rt or gw) else "existing",
                    runtimes=len(rt), gateways=len(gw))

    def opensearch(self):
        d = self.client("opensearch").list_domain_names()["DomainNames"]
        sv = self.client("opensearchserverless").list_collections()["collectionSummaries"]
        self.record("opensearch", "existing" if (d or sv) else "unnecessary", domains=len(d), serverless=len(sv))

    # ---- analytics ----
    def analytics(self):
        g = self.client("glue")
        dbs = _names(g.get_databases()["DatabaseList"], "Name")
        tables = {d: _names(g.get_tables(DatabaseName=d)["TableList"], "Name") for d in dbs}
        a = self.client("athena")
        wgs = {}
        for w in a.list_work_groups()["WorkGroups"]:
            cfg = a.get_work_group(WorkGroup=w["Name"])["WorkGroup"]["Configuration"]
            wgs[w["Name"]] = {"enforced": cfg.get("EnforceWorkGroupConfiguration", False),
                              "bytes_scanned_cutoff": cfg.get("BytesScannedCutoffPerQuery"),
                              "managed_results": cfg.get("ManagedQueryResultsConfiguration", {}).get("Enabled", False),
                              "encryption": cfg.get("ResultConfiguration", {}).get("EncryptionConfiguration", {}).get("EncryptionOption")}
        self.record("athena_glue", "operational", databases=tables, workgroups=wgs)
        rs = self.client("redshift").describe_clusters()["Clusters"]
        rss = self.client("redshift-serverless").list_workgroups()["workgroups"]
        self.record("redshift", "existing" if (rs or rss) else "unnecessary", clusters=len(rs), serverless=len(rss))

    def quicksight(self):
        r = self.client("quicksight").list_users(AwsAccountId=self.account, Namespace="default")
        self.record("quicksight", "existing", users=len(r["UserList"]))

    # ---- orchestration ----
    def orchestration(self):
        ev = self.client("events")
        rules = ev.list_rules()["Rules"]
        sch = self.client("scheduler").list_schedules()["Schedules"]
        sf = self.client("stepfunctions").list_state_machines()["stateMachines"]
        q = self.client("sqs").list_queues().get("QueueUrls", [])
        t = self.client("sns").list_topics()["Topics"]
        self.record("eventbridge", "operational", rules=len(rules), enabled=sum(r["State"] == "ENABLED" for r in rules))
        self.record("scheduler", "operational", schedules=_names(sch, "Name"))
        self.record("step_functions", "existing" if sf else "unnecessary", state_machines=_names(sf, "name"))
        self.record("sqs", "operational", count=len(q), dlqs=sorted(u.rsplit("/", 1)[-1] for u in q if "dlq" in u))
        self.record("sns", "operational", topics=sorted(x["TopicArn"].rsplit(":", 1)[-1] for x in t))

    def messaging(self):
        ses = self.client("sesv2").get_account()
        self.record("ses", "operational" if ses.get("ProductionAccessEnabled") else "configured",
                    production_access=ses.get("ProductionAccessEnabled"), sending=ses.get("SendingEnabled"))
        p = self.client("pinpoint-sms-voice-v2")
        nums = p.describe_phone_numbers()["PhoneNumbers"]
        self.record("end_user_messaging", "operational" if nums else "missing",
                    numbers=[{"type": n.get("NumberType"), "status": n.get("Status")} for n in nums])
        inst = self.client("connect").list_instances()["InstanceSummaryList"]
        self.record("connect", "existing" if inst else "unnecessary", instances=len(inst))

    def cicd(self):
        cb = self.client("codebuild").list_projects()["projects"]
        cp = self.client("codepipeline").list_pipelines()["pipelines"]
        cf = [s["StackName"] for p in self.client("cloudformation").get_paginator("list_stacks").paginate(
            StackStatusFilter=["CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE", "IMPORT_COMPLETE"])
            for s in p["StackSummaries"]]
        self.record("codebuild", "operational", projects=sorted(cb))
        self.record("codepipeline", "existing" if cp else "unnecessary", pipelines=_names(cp, "name"))
        self.record("cloudformation", "operational", stacks=sorted(cf))

    # ---- observability / security ----
    def observability(self):
        cw = self.client("cloudwatch")
        al = [a for p in cw.get_paginator("describe_alarms").paginate() for a in p["MetricAlarms"]]
        states = {}
        for a in al:
            states[a["StateValue"]] = states.get(a["StateValue"], 0) + 1
        self.record("cloudwatch_alarms", "operational", count=len(al), states=states,
                    action_topics=sorted({t.rsplit(":", 1)[-1] for a in al for t in a.get("AlarmActions", [])}))
        lg = self.client("logs")
        n = sum(len(p["logGroups"]) for p in lg.get_paginator("describe_log_groups").paginate())
        self.record("cloudwatch_logs", "operational", log_groups=n)
        tr = self.client("cloudtrail").describe_trails()["trailList"]
        self.record("cloudtrail", "operational" if tr else "missing",
                    trails=[{"name": t["Name"], "multi_region": t["IsMultiRegionTrail"],
                             "log_validation": t.get("LogFileValidationEnabled")} for t in tr])
        xr = self.client("xray").get_sampling_rules()["SamplingRuleRecords"]
        self.record("xray", "configured", sampling_rules=len(xr))

    def security(self):
        gd = self.client("guardduty").list_detectors()["DetectorIds"]
        self.record("guardduty", "operational" if gd else "missing", detectors=len(gd))
        self.probe("security_hub", lambda: self.record("security_hub", "configured",
                   hub=bool(self.client("securityhub").describe_hub())))
        st = self.client("inspector2").batch_get_account_status(accountIds=[self.account])["accounts"]
        self.record("inspector", "missing" if all(a["state"]["status"] == "DISABLED" for a in st) else "operational",
                    scan_state=[a["state"]["status"] for a in st])
        regional = self.client("wafv2").list_web_acls(Scope="REGIONAL")["WebACLs"]
        cfront = self.client("wafv2", "us-east-1").list_web_acls(Scope="CLOUDFRONT")["WebACLs"]
        self.record("waf", "missing" if not (regional or cfront) else "operational",
                    regional=len(regional), cloudfront=len(cfront))

    def cost(self):
        ce = self.client("ce", "us-east-1")
        import datetime as dt
        end = dt.date.today().replace(day=1)
        start = (end - dt.timedelta(days=1)).replace(day=1)
        r = ce.get_cost_and_usage(TimePeriod={"Start": start.isoformat(), "End": end.isoformat()},
                                  Granularity="MONTHLY", Metrics=["UnblendedCost"],
                                  GroupBy=[{"Type": "DIMENSION", "Key": "SERVICE"}])
        groups = sorted(((g["Keys"][0], round(float(g["Metrics"]["UnblendedCost"]["Amount"]), 2))
                         for g in r["ResultsByTime"][0]["Groups"]), key=lambda x: -x[1])[:12]
        self.record("cost_explorer", "operational", period=f"{start}..{end}", top_services_usd=dict(groups))
        b = self.client("budgets", "us-east-1").describe_budgets(AccountId=self.account).get("Budgets", [])
        self.record("budgets", "configured" if b else "missing", budgets=_names(b, "BudgetName"))

    def run(self):
        self.account = self.s.client("sts").get_caller_identity()["Account"]
        steps = [self.lambdas, self.apigw, self.cloudfront, self.dynamodb, self.rds, self.s3, self.backup,
                 self.cognito, self.identity_center, self.iam, self.kms, self.secrets, self.bedrock,
                 self.opensearch, self.analytics, self.quicksight, self.orchestration, self.messaging,
                 self.cicd, self.observability, self.security, self.cost]
        for fn in steps:
            self.probe(fn.__name__, fn)
        return {"account": self.account, "region": self.region, "mode": "read-only", "services": self.rows}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--profile", default="wecare-admin")
    ap.add_argument("--region", default="us-east-1")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    args = ap.parse_args(argv)
    import boto3
    result = Auditor(boto3.Session(profile_name=args.profile, region_name=args.region), args.region).run()
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(result, indent=1, sort_keys=True) + "\n")
    for k, v in sorted(result["services"].items()):
        print(f"{v['status']:<12} {k}" + (f"  [{v['error']}]" if "error" in v else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
