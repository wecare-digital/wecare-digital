#!/usr/bin/env python3
"""Read-only snapshot of security services, budgets, anomaly monitors, Athena workgroup, EventBridge Scheduler
schedules and last-30-day cost by service. Output: <out>/security_cost.json"""
import datetime, json
from audit_common import *

def guard(fn):
    try: return fn()
    except Exception as e:
        return {"error": type(e).__name__ + ": " + scrub(str(e))[:140]}

def main():
    a = parser(__doc__).parse_args(); s = session(a.profile); R = {"date": today()}
    gd = client(s, "guardduty")
    def _gd():
        ids = gd.list_detectors()["DetectorIds"]
        out = []
        for i in ids:
            d = gd.get_detector(DetectorId=i)
            feats = {f["Name"]: f["Status"] for f in d.get("Features", [])}
            n = gd.get_findings_statistics(DetectorId=i, FindingStatisticTypes=["COUNT_BY_SEVERITY"], FindingCriteria={"Criterion": {"service.archived": {"Eq": ["false"]}}}).get("FindingStatistics", {}).get("CountBySeverity", {})
            fids = gd.list_findings(DetectorId=i, FindingCriteria={"Criterion": {"service.archived": {"Eq": ["false"]}}})["FindingIds"][:10]
            types = sorted({f["Type"] + " sev=" + str(f["Severity"]) for f in gd.get_findings(DetectorId=i, FindingIds=fids)["Findings"]}) if fids else []
            out.append({"finding_types": types, "id": i, "status": d["Status"], "features": feats, "active_findings_by_severity": n})
        return out or "no detector"
    R["guardduty"] = guard(_gd)
    sh = client(s, "securityhub")
    R["securityhub"] = guard(lambda: {k: v for k, v in sh.describe_hub().items() if k in ("HubArn", "AutoEnableControls", "ControlFindingGenerator", "SubscribedAt")})
    insp = client(s, "inspector2")
    R["inspector"] = guard(lambda: insp.batch_get_account_status(accountIds=[ACCOUNT])["accounts"][0]["resourceState"])
    cfg = client(s, "config")
    R["config"] = guard(lambda: {"recorders": [{"name": r["name"], "allSupported": r["recordingGroup"].get("allSupported")} for r in cfg.describe_configuration_recorders()["ConfigurationRecorders"]],
                                "status": [{"recording": r["recording"], "lastStatus": r.get("lastStatus")} for r in cfg.describe_configuration_recorder_status()["ConfigurationRecordersStatus"]]})
    bk = client(s, "backup")
    R["backup"] = guard(lambda: {"plans": [p["BackupPlanName"] for p in bk.list_backup_plans()["BackupPlansList"]], "vaults": [v["BackupVaultName"] for v in bk.list_backup_vaults()["BackupVaultList"]]})
    R["waf"] = {}
    w = client(s, "wafv2")
    for scope in ("REGIONAL", "CLOUDFRONT"):
        R["waf"][scope] = guard(lambda: [x["Name"] for x in w.list_web_acls(Scope=scope)["WebACLs"]])
    ct = client(s, "cloudtrail")
    def _ct():
        out = []
        for t in ct.describe_trails()["trailList"]:
            st = ct.get_trail_status(Name=t["TrailARN"])
            out.append({"name": t["Name"], "multi_region": t.get("IsMultiRegionTrail"), "validation": t.get("LogFileValidationEnabled"), "kms": bool(t.get("KmsKeyId")), "logging": st.get("IsLogging"), "s3": t.get("S3BucketName")})
        return out
    R["cloudtrail"] = guard(_ct)
    bd = client(s, "budgets")
    R["budgets"] = guard(lambda: [{"name": b["BudgetName"], "limit": b["BudgetLimit"]["Amount"] + " " + b["BudgetLimit"]["Unit"], "type": b["BudgetType"], "unit": b["TimeUnit"], "actual": b.get("CalculatedSpend", {}).get("ActualSpend", {}).get("Amount")} for b in paginate(bd, "describe_budgets", "Budgets", AccountId=ACCOUNT)])
    ce = client(s, "ce")
    R["anomaly_monitors"] = guard(lambda: [{"name": m["MonitorName"], "type": m["MonitorType"]} for m in ce.get_anomaly_monitors()["AnomalyMonitors"]])
    R["anomaly_subscriptions"] = guard(lambda: [{"name": m["SubscriptionName"], "frequency": m["Frequency"], "threshold": m.get("Threshold") or m.get("ThresholdExpression")} for m in ce.get_anomaly_subscriptions()["AnomalySubscriptions"]])
    at = client(s, "athena")
    def _at():
        w_ = at.get_work_group(WorkGroup="wecare-analytics-governed")["WorkGroup"]["Configuration"]
        return {"enforce": w_.get("EnforceWorkGroupConfiguration"), "bytes_scanned_cutoff": w_.get("BytesScannedCutoffPerQuery"), "managed_results": bool(w_.get("ManagedQueryResultsConfiguration", {}).get("Enabled")), "result_location": (w_.get("ResultConfiguration") or {}).get("OutputLocation")}
    R["athena"] = guard(_at)
    sc = client(s, "scheduler")
    def _sc():
        out = {}
        groups = {x["Name"]: x.get("GroupName", "default") for x in paginate(sc, "list_schedules", "Schedules")}
        for n in ("wecare-seo-freshness-daily", "wecare-cloud-qa-weekly"):
            try:
                x = sc.get_schedule(Name=n, GroupName=groups.get(n, "default"))
                out[n] = {"group": groups.get(n), "state": x["State"], "expr": x["ScheduleExpression"], "target": x["Target"]["Arn"].split(":")[-1], "role": x["Target"]["RoleArn"].split("/")[-1]}
            except Exception as e:
                out[n] = {"error": type(e).__name__}
        out["all_schedules"] = [x["Name"] for x in paginate(sc, "list_schedules", "Schedules")]
        return out
    R["scheduler"] = guard(_sc)
    end = datetime.date.today(); start = end - datetime.timedelta(days=30)
    def _ce():
        def by_service(flt):
            rows = {}
            kw = {"Filter": flt} if flt else {}
            for p in ce.get_cost_and_usage(TimePeriod={"Start": start.isoformat(), "End": end.isoformat()}, Granularity="MONTHLY", Metrics=["UnblendedCost"], GroupBy=[{"Type": "DIMENSION", "Key": "SERVICE"}], **kw)["ResultsByTime"]:
                for g in p["Groups"]:
                    rows[g["Keys"][0]] = rows.get(g["Keys"][0], 0) + float(g["Metrics"]["UnblendedCost"]["Amount"])
            return {"total_usd": round(sum(rows.values()), 2), "by_service": {k: round(v, 2) for k, v in sorted(rows.items(), key=lambda x: -x[1]) if abs(v) >= 0.01}}
        gross = by_service({"Not": {"Dimensions": {"Key": "RECORD_TYPE", "Values": ["Credit", "Refund"]}}})
        return {"period": "%s..%s (end exclusive)" % (start, end), "gross_before_credits": gross, "net_after_credits": by_service(None)}
    R["cost_30d"] = guard(_ce)
    save(a.out, "security_cost.json", R)

    import json as _j; print(scrub(_j.dumps(R, indent=1, default=str, sort_keys=True)))

main()
