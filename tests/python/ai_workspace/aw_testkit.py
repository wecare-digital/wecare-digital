"""In-memory DynamoDB table that evaluates the exact condition/update strings the AI Workspace stores generate.
It supports only the grammar those stores emit (attribute_exists / attribute_not_exists / begins_with / = <> > <= joined
by AND, one OR in the spend ledger; SET and ADD updates), so a typo in a generated expression fails a test here.
Operations take one lock, so concurrent callers see the same atomicity DynamoDB gives a single conditional update."""
import copy
import re
import threading
from botocore.exceptions import ClientError
import aw_approvals as ap
import aw_policy as p
import aw_store as store
def ccf(op):
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, op)
class FakeTable:
    def __init__(self, key_attr):
        self.key_attr, self.rows, self.lock, self.fail = key_attr, {}, threading.Lock(), False
    def _check(self):
        if self.fail:
            raise ClientError({"Error": {"Code": "InternalServerError"}}, "op")
    @staticmethod
    def _atom(expr, row, names, vals):
        expr = expr.strip()
        n = lambda s: names.get(s, s)  # noqa: E731
        m = re.fullmatch(r"attribute_(not_)?exists\((\S+)\)", expr)
        if m:
            return (row is not None and n(m.group(2)) in row) != bool(m.group(1))
        m = re.fullmatch(r"begins_with\((\S+), (:\w+)\)", expr)
        if m:
            return row is not None and str(row.get(n(m.group(1)), "")).startswith(vals[m.group(2)])
        m = re.fullmatch(r"(\S+) (=|<>|>|<=) (:\w+)", expr)
        assert m, "unsupported expression: " + expr
        have, op, want = (row or {}).get(n(m.group(1))), m.group(2), vals[m.group(3)]
        if op == "=":
            return have is not None and have == want
        if op == "<>":
            return have != want
        return have is not None and (have > want if op == ">" else have <= want)
    def _cond(self, expr, row, names, vals):
        if not expr:
            return True
        return all(any(self._atom(o, row, names, vals) for o in a.split(" OR ")) for a in expr.split(" AND "))
    def put_item(self, Item, ConditionExpression=None, ExpressionAttributeNames=None, **_):
        self._check()
        with self.lock:
            k = Item[self.key_attr]
            if ConditionExpression and not self._cond(ConditionExpression, self.rows.get(k), ExpressionAttributeNames or {}, {}):
                raise ccf("PutItem")
            self.rows[k] = copy.deepcopy(Item)
    def get_item(self, Key, **_):
        self._check()
        with self.lock:
            r = self.rows.get(Key[self.key_attr])
            return {"Item": copy.deepcopy(r)} if r is not None else {}
    def update_item(self, Key, UpdateExpression, ConditionExpression=None, ExpressionAttributeNames=None,
                    ExpressionAttributeValues=None, **_):
        self._check()
        names, vals = ExpressionAttributeNames or {}, ExpressionAttributeValues or {}
        with self.lock:
            k = Key[self.key_attr]
            row = self.rows.get(k)
            if not self._cond(ConditionExpression, row, names, vals):
                raise ccf("UpdateItem")
            row = copy.deepcopy(row) if row is not None else {self.key_attr: k}
            for clause in re.findall(r"(SET|ADD) (.+?)(?= SET | ADD |$)", UpdateExpression):
                kind, body = clause
                for part in body.split(", "):
                    a, v = part.split(" = ") if kind == "SET" else part.split(" ")
                    a = names.get(a, a)
                    if kind == "SET":
                        row[a] = copy.deepcopy(vals[v])
                    else:
                        row[a] = row.get(a, 0) + vals[v]
            self.rows[k] = row
            return {"Attributes": copy.deepcopy(row)}
    def scan(self, FilterExpression=None, ProjectionExpression=None, ExpressionAttributeNames=None,
             ExpressionAttributeValues=None, **_):
        self._check()
        names, vals = ExpressionAttributeNames or {}, ExpressionAttributeValues or {}
        with self.lock:
            out = []
            for r in self.rows.values():
                if self._cond(FilterExpression, r, names, vals):
                    keep = [names.get(x, x) for x in (ProjectionExpression or "").split(",") if x]
                    out.append(copy.deepcopy({a: r[a] for a in keep if a in r}) if keep else copy.deepcopy(r))
            return {"Items": out}
class Clock:
    def __init__(self, t=1_800_000_000):
        self.t = t
    def __call__(self):
        return self.t
def approval_service(approvers=("boss", "boss2"), clock=None, table=None):
    table = table or FakeTable("planHash")
    clock = clock or Clock()
    svc = ap.ApprovalService(store.ApprovalStore(table), lambda s: s in approvers, clock)
    return svc, table, clock
BOSS = p.Principal("boss", "Admin", mfa=True)
BOSS2 = p.Principal("boss2", "Admin", mfa=True)
