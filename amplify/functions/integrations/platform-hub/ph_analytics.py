"""Governed analytics over the existing Glue database and Athena workgroup.

No free-form SQL. Callers pick a named, pre-written aggregate query and pass validated parameters, so the
tool can never SELECT customer identifiers, phone numbers or message ids. Execution is pinned to the
governed workgroup, which enforces its own result location and a bytes-scanned cutoff; the adapter refuses
to run if the workgroup is not enforced or has no cutoff.
"""
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
import ph_core as core
from ph_core import HubError

DATABASE = "wecare_analytics"
WORKGROUP = "wecare-analytics-governed"
MAX_CUTOFF_BYTES = 10 * 1024 ** 3      # refuse a workgroup whose cutoff is looser than 10 GiB
MAX_DAYS = 90
MAX_ROWS = 200
POLL_SECONDS = 25
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# name -> (description, SQL with {since} placeholder). Every query aggregates and filters on the partition
# column snapshot_date, so Athena prunes partitions. No identifier column is ever selected.
NAMED_QUERIES: Dict[str, Tuple[str, str]] = {
    "whatsapp_delivery_status_daily": (
        "WhatsApp message delivery events by day, direction and status (counts only).",
        "SELECT snapshot_date, direction, status, COUNT(*) AS events FROM {db}.whatsapp_delivery_lifecycle "
        "WHERE snapshot_date >= '{since}' GROUP BY 1,2,3 ORDER BY 1 DESC, 4 DESC"),
    "whatsapp_template_delivery": (
        "Template sends by template name and status (counts only).",
        "SELECT template_name, template_category, status, COUNT(*) AS events FROM {db}.whatsapp_delivery_lifecycle "
        "WHERE snapshot_date >= '{since}' AND is_template = true GROUP BY 1,2,3 ORDER BY 4 DESC"),
    "whatsapp_orders_payment_daily": (
        "Orders and paid amount by day and payment status (counts and INR totals only).",
        "SELECT snapshot_date, payment_status, COUNT(*) AS orders, ROUND(SUM(amount_paise)/100.0, 2) AS amount_inr "
        "FROM {db}.whatsapp_orders WHERE snapshot_date >= '{since}' GROUP BY 1,2 ORDER BY 1 DESC"),
    "whatsapp_orders_by_channel": (
        "Orders by source, channel and finalization stage (counts only).",
        "SELECT source, channel, finalization_stage, COUNT(*) AS orders FROM {db}.whatsapp_orders "
        "WHERE snapshot_date >= '{since}' GROUP BY 1,2,3 ORDER BY 4 DESC"),
    "whatsapp_flow_submissions_daily": (
        "WhatsApp Flow submissions by flow code, status and payment status (counts only).",
        "SELECT snapshot_date, flow_code, status, payment_status, COUNT(*) AS submissions "
        "FROM {db}.whatsapp_flow_submissions WHERE snapshot_date >= '{since}' GROUP BY 1,2,3,4 ORDER BY 1 DESC"),
    "whatsapp_template_health": (
        "Template quality and rejection events by status, quality and error code (counts only).",
        "SELECT status, quality, category, error_code, COUNT(*) AS events FROM {db}.whatsapp_template_lifecycle "
        "WHERE snapshot_date >= '{since}' GROUP BY 1,2,3,4 ORDER BY 5 DESC"),
}
# Domains the owner asked for that have no table yet. Reported honestly; creating tables needs approval.
MISSING_DOMAINS = {
    "marketing": "no table (Google Ads / GA4 / Meta exports are not landed in S3)",
    "conversions": "no table (OpenAI/Meta/Google conversion delivery is not logged to S3)",
    "customer_operations": "no table (CRM contacts stay in DynamoDB; export needs a privacy review)",
    "infrastructure": "no table (CUR/Cost Explorer export and CloudWatch metric streams are not configured)",
}


class AnalyticsAdapter:
    def __init__(self, athena, glue, sleep: Callable[[float], None] = time.sleep):
        self.athena, self.glue, self.sleep = athena, glue, sleep

    # ---- governance ----
    def governance(self) -> Dict[str, Any]:
        cfg = self.athena.get_work_group(WorkGroup=WORKGROUP)["WorkGroup"]["Configuration"]
        cutoff = cfg.get("BytesScannedCutoffPerQuery")
        problems: List[str] = []
        if not cfg.get("EnforceWorkGroupConfiguration"):
            problems.append("workgroup configuration is not enforced")
        if not cutoff:
            problems.append("no bytes-scanned cutoff")
        elif cutoff > MAX_CUTOFF_BYTES:
            problems.append("cutoff above %d GiB" % (MAX_CUTOFF_BYTES // 1024 ** 3))
        managed = cfg.get("ManagedQueryResultsConfiguration", {}).get("Enabled", False)
        explicit = cfg.get("ResultConfiguration", {}).get("OutputLocation")
        if not (managed or explicit):
            problems.append("no result storage configured")
        return {"workgroup": WORKGROUP, "enforced": bool(cfg.get("EnforceWorkGroupConfiguration")),
                "bytesScannedCutoff": cutoff, "managedResults": managed, "problems": problems}

    def tables(self) -> List[Dict[str, Any]]:
        out = []
        for t in self.glue.get_tables(DatabaseName=DATABASE)["TableList"]:
            out.append({"table": t["Name"], "columns": len(t["StorageDescriptor"]["Columns"]),
                        "partitions": [p["Name"] for p in t.get("PartitionKeys", [])]})
        return out

    # ---- execution ----
    def run_named(self, name: str, days: int) -> Dict[str, Any]:
        if name not in NAMED_QUERIES:
            raise HubError("unknown query; choose one of: " + ", ".join(sorted(NAMED_QUERIES)))
        if not isinstance(days, int) or isinstance(days, bool) or not 1 <= days <= MAX_DAYS:
            raise HubError("days must be an integer from 1 to %d" % MAX_DAYS)
        gov = self.governance()
        if gov["problems"]:
            raise HubError("governed workgroup refused: " + "; ".join(gov["problems"]))
        since = time.strftime("%Y-%m-%d", time.gmtime(time.time() - days * 86400))
        if not _DATE.match(since):  # defence in depth: the only interpolated value is a formatted date
            raise HubError("invalid date")
        sql = NAMED_QUERIES[name][1].format(db=DATABASE, since=since)
        qid = self.athena.start_query_execution(QueryString=sql, WorkGroup=WORKGROUP,
                                                QueryExecutionContext={"Database": DATABASE})["QueryExecutionId"]
        deadline = time.time() + POLL_SECONDS
        while True:
            ex = self.athena.get_query_execution(QueryExecutionId=qid)["QueryExecution"]
            state = ex["Status"]["State"]
            if state in ("SUCCEEDED", "FAILED", "CANCELLED"):
                break
            if time.time() > deadline:
                self.athena.stop_query_execution(QueryExecutionId=qid)
                raise HubError("query exceeded %ds and was cancelled" % POLL_SECONDS)
            self.sleep(1)
        if state != "SUCCEEDED":
            raise HubError("query %s (%s)" % (state.lower(), ex["Status"].get("StateChangeReason", "")[:120]))
        # Row 0 is the header, so ask for MAX_ROWS data rows plus one extra to detect truncation.
        rows = self.athena.get_query_results(QueryExecutionId=qid, MaxResults=MAX_ROWS + 2)["ResultSet"]["Rows"]
        header = [c.get("VarCharValue", "") for c in rows[0]["Data"]]
        data = [dict(zip(header, [c.get("VarCharValue") for c in r["Data"]])) for r in rows[1:MAX_ROWS + 1]]
        return {"query": name, "sinceDate": since, "rows": data, "truncated": len(rows) - 1 > MAX_ROWS,
                "bytesScanned": ex.get("Statistics", {}).get("DataScannedInBytes")}

    # ---- MCP tools ----
    def tools(self) -> List[core.ToolSpec]:
        def describe(args):
            if args:
                raise HubError("unexpected argument: " + sorted(args)[0])
            return {"database": DATABASE, "governance": self.governance(), "tables": self.tables(),
                    "queries": {k: v[0] for k, v in NAMED_QUERIES.items()}, "missingDomains": MISSING_DOMAINS,
                    "note": "Each snapshot_date partition is a full snapshot of current state, so counts are state as of that day, not new events."}

        def run(args):
            extra = set(args) - {"query", "days"}
            if extra:
                raise HubError("unexpected argument: " + sorted(extra)[0])
            return self.run_named(args.get("query", ""), args.get("days", 7))
        return [
            core.ToolSpec("analytics_describe", "aws-data-analytics",
                          "Show the governed Athena workgroup limits, available tables and named aggregate queries.",
                          core.READ, core.object_schema({}), describe),
            core.ToolSpec("analytics_run_named_query", "aws-data-analytics",
                          "Run one named aggregate query on the governed workgroup. Returns counts and totals only.",
                          core.READ, core.object_schema({"query": {"type": "string", "enum": sorted(NAMED_QUERIES)},
                                                         "days": {"type": "integer", "minimum": 1, "maximum": MAX_DAYS}},
                                                        ("query",)), run),
        ]
