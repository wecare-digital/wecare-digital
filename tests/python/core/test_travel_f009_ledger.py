"""WhatsApp F009 ledger path: the travel-flights handler writes a channel=whatsapp search row, offline."""
import importlib.util
import json
import pathlib

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"
OWNER = "11111111-2222-4333-8444-555555555555"
TFL = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
OTHER = "99999999-8888-4777-8666-555555555555"


class FakeTable:
    def __init__(self):
        self.items = {}

    def put_item(self, Item, ConditionExpression=None):
        self.items[Item["referenceId"]] = Item

    def get_item(self, Key, ConsistentRead=False):
        return {"Item": self.items.get(Key["referenceId"])}


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "false")
    monkeypatch.syspath_prepend(str(HANDLER.parents[2] / "shared"))
    spec = importlib.util.spec_from_file_location("travel_f009_ledger_under_test", HANDLER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    table = FakeTable()
    monkeypatch.setattr(mod, "_cap_enforced", lambda: True)
    monkeypatch.setattr(mod, "_bump", lambda *_: 1)
    monkeypatch.setattr(mod, "_enforce_ip_rate_limit", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_enforce_daily_caps", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_airline_names", lambda *a, **k: {})
    monkeypatch.setattr(mod, "_get", lambda path, timeout=None: (200, {"results": []}))
    monkeypatch.setattr(mod.boto3, "resource", lambda *a, **k: type("R", (), {"Table": lambda self, name: table})())
    mod.FLIGHTS_CACHE._items.clear()
    return mod, table


def _event(tfl=TFL):
    params = {"origins": "DEL", "destinations": "CCU", "dates": "2099-01-01"}
    if tfl:
        params["tfl_id"] = tfl
    return {"f009SenderDigest": "a" * 64, "f009CheckoutOwner": OWNER, "queryStringParameters": params}


def test_f009_writes_whatsapp_ledger_row_with_same_id(env):
    mod, table = env
    out = mod.handler(_event(), None)
    assert out["statusCode"] == 200
    assert json.loads(out["body"])["tflId"] == TFL
    row = table.items[TFL]
    assert (row["channel"], row["customerId"], row["kind"], row["referenceId"]) == ("whatsapp", OWNER, "search", TFL)


def test_f009_missing_or_mismatched_id_is_400_and_writes_nothing(env, monkeypatch):
    mod, table = env
    assert mod.handler(_event(tfl=None), None)["statusCode"] == 400
    monkeypatch.setattr(mod, "_tfl_id", lambda params: OTHER)  # reply id differs from the requested id
    out = mod.handler(_event(), None)
    assert out["statusCode"] == 400 and "mismatch" in json.loads(out["body"])["error"]
    assert table.items == {}
