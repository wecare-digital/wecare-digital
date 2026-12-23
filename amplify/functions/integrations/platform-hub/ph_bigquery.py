"""BigQuery read tools for project wecaredigitalbw only.

Auth: Workload Identity Federation token for the read-only service account (no key). Scope bigquery.readonly.
Queries are SELECT-only and always dry-run first: the dry run reports totalBytesProcessed, the call is refused when
that exceeds the caller's cap (default 100 MB, hard maximum 1 GiB), and the real job is sent with the same value
as maximumBytesBilled so BigQuery itself also refuses to bill more. Literals go in named parameters, never in SQL text.
"""
import re
from typing import Any, Dict, List

import ph_core as core
import ph_gapi as g
from ph_core import HubError

SCOPE = "https://www.googleapis.com/auth/bigquery.readonly"
BASE = "https://bigquery.googleapis.com/bigquery/v2/projects/%s/" % g.GCP_PROJECT
DEFAULT_BYTES = 100 * 1000 ** 2
MAX_BYTES = 1024 ** 3
MAX_ROWS = 200
MAX_SQL = 10_000
MAX_PARAMS = 20
PARAM_TYPES = ("STRING", "INT64", "FLOAT64", "BOOL", "DATE", "TIMESTAMP")
_DATASET = re.compile(r"[A-Za-z0-9_]{1,1024}")
_TABLE = re.compile(r"[\w\-]{1,1024}")
_LOCATION = re.compile(r"[A-Za-z0-9\-]{2,30}")
_PARAM_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
_START = re.compile(r"\s*(SELECT|WITH)\b", re.I)
_FORBIDDEN = re.compile(r"\b(INSERT|UPDATE|DELETE|MERGE|DROP|CREATE|ALTER|TRUNCATE|GRANT|REVOKE|CALL|EXECUTE|EXPORT|LOAD|"
                        r"ASSERT|EXTERNAL_QUERY)\b|\b(ML|AI)\s*\.|@@", re.I)
_PROJECT_REF = re.compile(r"(?<![\w.`\-])`?([a-z][a-z0-9\-]{4,28}[a-z0-9])`?\.`?[\w\-]+`?\.`?[\w\-]+`?")
_BACKTICK = re.compile(r"`([^`]+)`")


def check_sql(sql: Any) -> str:
    if not isinstance(sql, str) or not sql.strip() or len(sql) > MAX_SQL:
        raise HubError("sql must be a non-empty string of at most %d characters" % MAX_SQL)
    if any(t in sql for t in (";", "--", "/*", "#")):
        raise HubError("sql must be a single statement without comments (no ';', '--', '/*', '#'); use parameters for literals")
    if not _START.match(sql):
        raise HubError("only SELECT queries are allowed")
    if _FORBIDDEN.search(sql):
        raise HubError("sql uses a statement, function or variable that is not allowed in read-only queries")
    refs = [m.group(1) for m in _PROJECT_REF.finditer(sql)]
    for quoted in _BACKTICK.findall(sql):
        parts = quoted.split(".")
        if len(parts) >= 3:
            refs.append(parts[0])
    if any(r != g.GCP_PROJECT for r in refs):
        raise HubError("queries may only reference project %s" % g.GCP_PROJECT)
    return sql


def check_params(params: Any) -> List[Dict[str, Any]]:
    if params is None:
        return []
    if not isinstance(params, list) or len(params) > MAX_PARAMS:
        raise HubError("params must be a list of at most %d items" % MAX_PARAMS)
    out, seen = [], set()
    for p in params:
        if not isinstance(p, dict) or set(p) - {"name", "type", "value"} or {"name", "type", "value"} - set(p):
            raise HubError("each param needs exactly name, type and value")
        name, typ, val = p["name"], p["type"], p["value"]
        if not isinstance(name, str) or not _PARAM_NAME.fullmatch(name) or name in seen:
            raise HubError("param names must be unique identifiers")
        if typ not in PARAM_TYPES:
            raise HubError("param type must be one of: " + ", ".join(PARAM_TYPES))
        if isinstance(val, bool):
            ok = typ == "BOOL"
        elif isinstance(val, int):
            ok = typ in ("INT64", "FLOAT64")
        elif isinstance(val, float):
            ok = typ == "FLOAT64"
        else:
            ok = isinstance(val, str) and len(val) <= 1000 and typ in ("STRING", "DATE", "TIMESTAMP")
        if not ok:
            raise HubError("param %s value does not match type %s" % (name, typ))
        seen.add(name)
        out.append({"name": name, "parameterType": {"type": typ},
                    "parameterValue": {"value": str(val).lower() if isinstance(val, bool) else str(val)}})
    return out


def _schema(fields: Any) -> List[Dict[str, Any]]:
    out = []
    for f in fields or []:
        item = {"name": f.get("name"), "type": f.get("type"), "mode": f.get("mode", "NULLABLE")}
        if f.get("fields"):
            item["fields"] = _schema(f["fields"])
        out.append(item)
    return out


class BigQueryAdapter:
    def __init__(self, tokens, http=None):
        self.api = g.GoogleCaller(tokens, http)

    def _get(self, what, path):
        return self.api.call(what, "GET", BASE + path, [SCOPE])

    def list_datasets(self, args):
        g.reject_unknown(args, g.PAGING)
        size, token = g.paging(args)
        q = "datasets?maxResults=%d" % size + ("&pageToken=" + token if token else "")
        d = self._get("BigQuery list datasets", q)
        return {"project": g.GCP_PROJECT,
                "datasets": [{"datasetId": x["datasetReference"]["datasetId"], "location": x.get("location")}
                             for x in d.get("datasets", [])], "nextPageToken": d.get("nextPageToken")}

    def list_tables(self, args):
        g.reject_unknown(args, ("dataset_id",) + tuple(g.PAGING))
        ds = g.need_str(args, "dataset_id", _DATASET)
        size, token = g.paging(args)
        q = "datasets/%s/tables?maxResults=%d" % (ds, size) + ("&pageToken=" + token if token else "")
        d = self._get("BigQuery list tables", q)
        return {"dataset": ds, "tables": [{"tableId": t["tableReference"]["tableId"], "type": t.get("type")}
                                          for t in d.get("tables", [])], "nextPageToken": d.get("nextPageToken")}

    def table_schema(self, args):
        g.reject_unknown(args, ("dataset_id", "table_id"))
        ds, tb = g.need_str(args, "dataset_id", _DATASET), g.need_str(args, "table_id", _TABLE)
        d = self._get("BigQuery get table", "datasets/%s/tables/%s?selectedFields=schema,numRows,numBytes,type" % (ds, tb))
        return {"dataset": ds, "table": tb, "type": d.get("type"), "numRows": d.get("numRows"), "numBytes": d.get("numBytes"),
                "schema": _schema((d.get("schema") or {}).get("fields"))}

    def query(self, args):
        g.reject_unknown(args, ("sql", "params", "max_bytes_billed", "max_rows", "default_dataset", "location", "dry_run_only"))
        sql = check_sql(args.get("sql"))
        params = check_params(args.get("params"))
        cap = g.need_int(args, "max_bytes_billed", 1, MAX_BYTES, DEFAULT_BYTES)
        rows = g.need_int(args, "max_rows", 1, MAX_ROWS, 50)
        dry_only = args.get("dry_run_only", False)
        if not isinstance(dry_only, bool):
            raise HubError("dry_run_only must be a boolean")
        body: Dict[str, Any] = {"query": sql, "useLegacySql": False, "useQueryCache": True}
        if params:
            body.update(parameterMode="NAMED", queryParameters=params)
        ds = g.need_str(args, "default_dataset", _DATASET, required=False)
        if ds:
            body["defaultDataset"] = {"projectId": g.GCP_PROJECT, "datasetId": ds}
        loc = g.need_str(args, "location", _LOCATION, required=False)
        if loc:
            body["location"] = loc
        dry = self.api.call("BigQuery dry run", "POST", BASE + "queries", [SCOPE], dict(body, dryRun=True))
        try:
            estimate = int(dry.get("totalBytesProcessed", "x"))
        except (TypeError, ValueError):
            raise HubError("BigQuery dry run returned no byte estimate; query not run")
        if estimate > cap:
            raise HubError("dry run estimates %d bytes, above the cap of %d; query not run" % (estimate, cap))
        if dry_only:
            return {"dryRun": True, "estimatedBytes": estimate, "maxBytesBilled": cap}
        res = self.api.call("BigQuery query", "POST", BASE + "queries", [SCOPE],
                            dict(body, dryRun=False, maximumBytesBilled=str(cap), maxResults=rows, timeoutMs=20000))
        if not res.get("jobComplete"):
            raise HubError("query did not finish within 20 seconds; narrow it")
        names = [f.get("name") for f in (res.get("schema") or {}).get("fields", [])]
        data = [dict(zip(names, [c.get("v") for c in r.get("f", [])])) for r in res.get("rows", [])][:rows]
        total = res.get("totalRows")
        return {"rows": data, "schema": _schema((res.get("schema") or {}).get("fields")), "estimatedBytes": estimate,
                "maxBytesBilled": cap, "totalBytesProcessed": res.get("totalBytesProcessed"),
                "totalRows": total, "truncated": bool(total and int(total) > len(data))}

    def tools(self) -> List[core.ToolSpec]:
        S, R, o = "google-bigquery", core.READ, core.object_schema
        ds = {"type": "string", "pattern": _DATASET.pattern}
        return [
            core.ToolSpec("bigquery_list_datasets", S, "List BigQuery datasets in project %s." % g.GCP_PROJECT, R, o(dict(g.PAGING)), self.list_datasets),
            core.ToolSpec("bigquery_list_tables", S, "List tables in a BigQuery dataset.", R, o(dict(g.PAGING, dataset_id=ds), ("dataset_id",)), self.list_tables),
            core.ToolSpec("bigquery_table_schema", S, "Schema, row count and size of one table (no row data).", R,
                          o({"dataset_id": ds, "table_id": {"type": "string", "pattern": _TABLE.pattern}}, ("dataset_id", "table_id")), self.table_schema),
            core.ToolSpec("bigquery_query", S,
                          "Run one parameterised SELECT in project %s. Dry-runs first and refuses above max_bytes_billed "
                          "(default 100 MB, max 1 GiB). Put literals in params, not in sql." % g.GCP_PROJECT, R,
                          o({"sql": {"type": "string", "maxLength": MAX_SQL},
                             "params": {"type": "array", "maxItems": MAX_PARAMS, "items": o({
                                 "name": {"type": "string"}, "type": {"type": "string", "enum": list(PARAM_TYPES)},
                                 "value": {"type": ["string", "number", "boolean"]}}, ("name", "type", "value"))},
                             "max_bytes_billed": {"type": "integer", "minimum": 1, "maximum": MAX_BYTES},
                             "max_rows": {"type": "integer", "minimum": 1, "maximum": MAX_ROWS},
                             "default_dataset": ds, "location": {"type": "string"}, "dry_run_only": {"type": "boolean"}}, ("sql",)),
                          self.query),
        ]
