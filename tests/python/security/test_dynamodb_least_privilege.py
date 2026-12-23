"""Guard: the scoped DynamoDB policies in infra/*-role.yml cover everything the code reaches.

Offline. Regenerates the policy from the source tree with scripts/audit/dynamodb_least_privilege_trace.py
(using the committed table-name snapshot) and compares it with what the CloudFormation templates grant.
A new table, or a new Scan/DeleteItem, in these three payment-path functions fails here until the
template is updated, instead of failing in production with AccessDeniedException.
"""
import importlib.util
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location(
    "ddb_trace", ROOT / "scripts/audit/dynamodb_least_privilege_trace.py")
trace = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(trace)
SNAPSHOT = ROOT / "scripts/audit/data/dynamodb-tables-20261224.json"
trace.LIVE.extend(t.split("stack-wecare-digital-", 1)[1] for t in json.loads(SNAPSHOT.read_text())
                  if t.startswith("stack-wecare-digital-"))

TEMPLATES = {
    "wecare-inbound-whatsapp": "infra/inbound-whatsapp-role.yml",
    "wecare-whatsapp-business-api": "infra/whatsapp-business-api-role.yml",
    "wecare-razorpay-webhook": "infra/razorpay-webhook-role.yml",
}
ARN = re.compile(r"table/stack-wecare-digital-([A-Za-z0-9_\-*]+)(/index/\*)?'")
IAM_MANAGED_POLICY_LIMIT = 6144   # non-whitespace characters
IAM_INLINE_LIMIT = 10240          # per role, all inline policies together


def granted(fn):
    """{sid-kind: {table: has_index_arn}} from the TablesPolicyN managed policies only."""
    text = (ROOT / TEMPLATES[fn]).read_text()
    out = {"TablesReadWrite": {}, "TablesScan": {}, "TablesDelete": {}}
    kind = None
    in_policies = False
    for line in text.splitlines():
        if re.match(r"^  TablesPolicy\d+:", line):
            in_policies = True
        elif re.match(r"^\S", line) or re.match(r"^  (?!TablesPolicy)\w+:", line):
            in_policies = False
        if not in_policies:
            continue
        m = re.search(r"Sid: (TablesReadWrite|TablesScan|TablesDelete)\d+", line)
        if m:
            kind = m.group(1)
        a = ARN.search(line)
        if a and kind:
            out[kind][a.group(1)] = out[kind].get(a.group(1), False) or bool(a.group(2))
    return out


@pytest.mark.parametrize("fn", sorted(TEMPLATES))
def test_template_grants_exactly_the_traced_tables(fn):
    want = trace.policy(fn)
    got = granted(fn)
    assert sorted(got["TablesReadWrite"]) == want["readWrite"]
    assert sorted(got["TablesScan"]) == want["scan"]
    assert sorted(got["TablesDelete"]) == want["delete"]
    assert all(got["TablesReadWrite"].values()), "Query on a GSI needs the /index/* ARN"


@pytest.mark.parametrize("fn", sorted(TEMPLATES))
def test_no_wildcard_table_grant_outside_the_rollout_switch(fn):
    text = (ROOT / TEMPLATES[fn]).read_text()
    wild = [i for i, l in enumerate(text.splitlines()) if "stack-wecare-digital-*" in l and "!Sub" in l]
    assert wild, "legacy wildcard should still be present behind KeepWildcardTables for rollback"
    lines = text.splitlines()
    first_if = next(i for i, l in enumerate(lines) if "- !If" in l)
    for i in wild:
        assert i > first_if and "Sid: Tables" in "\n".join(lines[first_if:i]), \
            "wildcard must only appear inside the KeepWildcard condition"
    assert "Default: 'true'" in text  # first deploy changes nothing at runtime


@pytest.mark.parametrize("fn", sorted(TEMPLATES))
def test_managed_policies_fit_the_iam_size_limit(fn):
    text = (ROOT / TEMPLATES[fn]).read_text()
    chunks = re.split(r"(?m)^  (?=TablesPolicy\d+:)", text)[1:]
    assert chunks
    for chunk in chunks:
        chunk = re.split(r"(?m)^(?:Outputs:|  \w+:\n    Type: AWS::IAM::(?!ManagedPolicy))", chunk)[0]
        arns = re.findall(r"table/stack-wecare-digital-[A-Za-z0-9_\-]+(?:/index/\*)?", chunk)
        # resolved ARN: arn:aws:dynamodb:us-east-1:775261844268:<arn tail> + quotes and comma
        size = sum(len("arn:aws:dynamodb:us-east-1:775261844268:") + len(a) + 3 for a in arns)
        assert size + 600 < IAM_MANAGED_POLICY_LIMIT, size


def test_payment_path_tables_are_still_granted():
    rp = granted("wecare-razorpay-webhook")["TablesReadWrite"]
    for table in ("PaymentsTable", "PaymentAttemptsTable", "OrderTable", "InvoicesTable",
                  "RazorpayWebhookLogTable", "CommerceKeys", "WebhookDedup"):
        assert table in rp


def test_scan_and_delete_are_narrower_than_the_old_wildcard():
    for fn in TEMPLATES:
        g = granted(fn)
        assert 0 < len(g["TablesReadWrite"]) < 45          # old grant: all 82 tables
        assert len(g["TablesScan"]) < 20 and len(g["TablesDelete"]) < 20
        assert "StaffSessions" not in str(g) and "AuditLog" not in str(g)
