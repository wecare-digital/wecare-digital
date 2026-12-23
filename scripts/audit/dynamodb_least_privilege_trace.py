#!/usr/bin/env python3
"""Static trace of the DynamoDB tables and operations each Lambda's import closure can reach.

Read-only; touches no AWS API. Used to derive the scoped `Tables` statements in
infra/{inbound-whatsapp,whatsapp-business-api,razorpay-webhook}-role.yml.

    python scripts/audit/dynamodb_least_privilege_trace.py [--json]

For each function it walks the AST import closure (handler dir + lambda_utils modules, including
function-level imports), then reports per module: table names (string literals and env-var
defaults that look like `stack-wecare-digital-<Name>`) and DynamoDB operation calls. It cannot bind an
operation to one table when a module touches several, so a module's operations are attributed to
every table named in that module (an over-approximation: safe for deriving an allow-list).
"""
from __future__ import annotations
import argparse, ast, json, pathlib, re, sys

REPO = pathlib.Path(__file__).resolve().parents[2]
FUNCS = REPO / "amplify/functions"
SHARED = FUNCS / "shared"
FUNCTIONS = {
    "wecare-inbound-whatsapp": FUNCS / "messaging/inbound-whatsapp-handler",
    "wecare-whatsapp-business-api": FUNCS / "messaging/whatsapp-business-api",
    "wecare-razorpay-webhook": FUNCS / "payments/razorpay-webhook",
}
OPS = {"get_item": "GetItem", "put_item": "PutItem", "update_item": "UpdateItem", "delete_item": "DeleteItem",
       "query": "Query", "scan": "Scan", "batch_get_item": "BatchGetItem", "batch_write_item": "BatchWriteItem",
       "transact_write_items": "TransactWriteItems", "transact_get_items": "TransactGetItems"}
TABLE_RE = re.compile(r"stack-wecare-digital-([A-Za-z0-9_\-]+)")


def mod_path(name: str):
    p = SHARED / pathlib.Path(*name.split("."))
    if p.with_suffix(".py").exists():
        return p.with_suffix(".py")
    if (p / "__init__.py").exists():
        return p / "__init__.py"
    return None


def imports(path: pathlib.Path, local_root: pathlib.Path):
    tree = ast.parse(path.read_text())
    found = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            found |= {a.name for a in n.names}
        elif isinstance(n, ast.ImportFrom):
            base = n.module or ""
            if n.level:  # relative: resolve against file's package inside local_root
                rel = path.parent.relative_to(local_root).parts if path.parent != local_root else ()
                base = ".".join(list(rel[: len(rel) - n.level + 1]) + ([n.module] if n.module else []))
            found.add(base)
            found |= {f"{base}.{a.name}" for a in n.names}
    return found


def closure(entry_dir: pathlib.Path):
    seen, todo = {}, [entry_dir / "handler.py"]
    local = {p.relative_to(entry_dir).with_suffix("").as_posix().replace("/", "."): p
             for p in entry_dir.rglob("*.py")}
    while todo:
        p = todo.pop()
        if p in seen.values():
            continue
        key = str(p.relative_to(REPO))
        seen[key] = p
        for name in imports(p, entry_dir if entry_dir in p.parents or p.parent == entry_dir else SHARED):
            for cand in (name, name.split(".")[0]):
                t = local.get(cand) or local.get(cand.replace("modules.", "")) or mod_path(cand)
                if t and t not in seen.values():
                    todo.append(t)
            if name.startswith("lambda_utils"):
                pkg = mod_path(name)
                if pkg and pkg not in seen.values():
                    todo.append(pkg)
    return seen


def scan_module(path: pathlib.Path):
    src = path.read_text()
    tree = ast.parse(src)
    tables, ops = set(), {}
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant) and isinstance(n.value, str):
            tables |= {m for m in TABLE_RE.findall(n.value)}
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr in OPS:
            ops.setdefault(OPS[n.func.attr], []).append(n.lineno)
    return sorted(tables), ops


def string_constants(path: pathlib.Path):
    out = []
    for n in ast.walk(ast.parse(path.read_text())):
        if isinstance(n, ast.Constant) and isinstance(n.value, str):
            out.append(n.value)
    return out


def live_suffix_hits(path: pathlib.Path, live_suffixes):
    """Live table suffixes named as a whole word in a string constant (catches names built
    from TABLE_PREFIX / shared_tables, which the literal regex cannot see)."""
    consts = string_constants(path)
    return sorted(sfx for sfx in live_suffixes
                  if any(re.search(rf"(?<![A-Za-z0-9]){re.escape(sfx)}(?![A-Za-z0-9])", c) for c in consts))


LIVE = []
# Names the code mentions that are not DynamoDB tables in the account (checked 2026-12-24 against
# `aws dynamodb list-tables`: 82 tables, neither exists). Never granted.
NOT_TABLES = {"CustomersTable", "inbound-dlq"}
# Scans whose table is passed in by the caller, so the literal-in-module attribution cannot see it.
# Found by reading the call sites (see docs/platform-hub/audit/DYNAMODB-LEAST-PRIVILEGE.md).
EXTRA_SCAN = {
    "wecare-whatsapp-business-api": {"FlowSubmissionTable",            # lambda_utils/staff_record_search.search_page
                                     "WhatsAppTemplateFlowMappingTable"},  # flows/template_flow_sync.reconcile
    "wecare-razorpay-webhook": {"OrderTable"},                          # ecommerce/customer_order_link.reconcile_metrics
}


def trace(fn: str):
    out = {}
    for key, p in closure(FUNCTIONS[fn]).items():
        tables, ops = scan_module(p)
        tables = sorted(set(tables) | set(live_suffix_hits(p, LIVE)))
        if tables or ops:
            out[key] = {"tables": tables, "ops": {k: v for k, v in sorted(ops.items())}}
    return out


def policy(fn: str):
    """Scoped table groups for one function: read/write, Scan-only and DeleteItem-only table lists.
    A module's operations are attributed to every table it names, so each list is a superset of
    what the code really does (safe for an allow-list, never smaller than the code needs).
    A module that imports a module containing Scan/DeleteItem calls (a generic helper such as
    lambda_utils.dynamo_reads that receives the table from its caller) also gets that operation
    attributed to the tables it names."""
    entry = FUNCTIONS[fn]
    clo = closure(entry)
    mods = trace(fn)
    by_path = {p: k for k, p in clo.items()}
    def resolves_to(path):
        local = {q.relative_to(entry).with_suffix("").as_posix().replace("/", "."): q for q in entry.rglob("*.py")}
        out = set()
        for name in imports(path, entry if entry in path.parents or path.parent == entry else SHARED):
            for cand in (name, name.split(".")[0]):
                t = local.get(cand) or local.get(cand.replace("modules.", "")) or mod_path(cand)
                if t in by_path:
                    out.add(by_path[t])
        return out
    importers = {key: resolves_to(p) for key, p in clo.items()}
    rw, scan, delete = set(), set(EXTRA_SCAN.get(fn, ())), set()
    for key, m in mods.items():
        rw |= set(m["tables"])
    for op, bucket in (("Scan", scan), ("DeleteItem", delete)):
        helper_keys = {k for k, m in mods.items() if op in m["ops"]}
        for key, m in mods.items():
            if op in m["ops"] or importers.get(key, set()) & helper_keys:
                bucket |= set(m["tables"])
    rw = (rw | scan | delete) - NOT_TABLES
    return {"readWrite": sorted(rw), "scan": sorted(scan - NOT_TABLES), "delete": sorted(delete - NOT_TABLES)}
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--policy", action="store_true", help="print the scoped table groups per function")
    ap.add_argument("--live-tables", help="JSON list from `aws dynamodb list-tables` (table names)")
    a = ap.parse_args()
    if a.live_tables:
        LIVE.extend(t.split("stack-wecare-digital-", 1)[1] for t in json.load(open(a.live_tables))
                    if t.startswith("stack-wecare-digital-"))
    if a.policy:
        json.dump({fn: policy(fn) for fn in FUNCTIONS}, sys.stdout, indent=1)
        print()
        return
    result = {fn: trace(fn) for fn in FUNCTIONS}
    if a.json:
        json.dump(result, sys.stdout, indent=1)
        return
    for fn, mods in result.items():
        print(f"== {fn}: {len(closure(FUNCTIONS[fn]))} modules")
        tables, ops = set(), {}
        for key, m in mods.items():
            tables |= set(m["tables"])
            for o in m["ops"]:
                ops.setdefault(o, []).append(key)
            print(f"  {key}: tables={m['tables']} ops={list(m['ops'])}")
        print(f"  TABLES ({len(tables)}): {sorted(tables)}")
        print(f"  OPS: { {k: len(v) for k, v in ops.items()} }")


if __name__ == "__main__":
    main()
