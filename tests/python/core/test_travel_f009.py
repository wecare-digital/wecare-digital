"""Offline F009 contracts with synthetic data and no Graph or AWS traffic."""
import json
import sys
from datetime import date
from pathlib import Path
from unittest.mock import Mock

import pytest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "amplify/functions/shared"))
from lambda_utils import flight_search_response as flight

TODAY = date(2030, 1, 1)
BASE = dict(flow_key="wd_f009_flight", schema_version="1", trip="One-way",
            from_1="del", to_1="BOM", date_1="2030-01-02", adults="1", children="0",
            infants="0", infant_seats="0", cabin="Economy")


def test_draft_contract():
    doc = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    assert doc["screens"][0]["id"] == "TRIP"
    action = doc["screens"][-1]["layout"]["children"][-1]["on-click-action"]
    assert action["name"] == "complete" and set(BASE) <= action["payload"].keys()
    assert action["payload"]["flow_key"] == BASE["flow_key"]
    assert flight.FLOW_ID == "2283776075514691"
    assert flight.session_reply(None, "test") is None
    assert flight.payload({"type": "interactive", "interactive": {
        "type": "nfm_reply", "nfm_reply": {"response_json": json.dumps(BASE)}}}) == BASE
    assert flight.payload({"type": "text"}) is None


def test_links():
    assert flight.clean(dict(BASE, to_2="XYZ", phone="ignored"), TODAY)["searchUrl"].endswith(
        "?s=o~DEL-BOM-20300102~1.0.0.0~E")
    assert flight.clean(dict(BASE, trip="Return", return_date="2030-01-03", cabin="Premium economy"),
                        TODAY)["searchUrl"].endswith("?s=r~DEL-BOM-20300102_BOM-DEL-20300103~1.0.0.0~P")
    for n in range(2, 7):
        data = dict(BASE, trip="Multi-city", leg_count=n, cabin="Business", infant_seats="1")
        for i in range(2, n+1):
            data.update({f"from_{i}": "BOM", f"to_{i}": "CCU", f"date_{i}": f"2030-01-0{i+1}"})
        url = flight.clean(data, TODAY)["searchUrl"]
        assert url.count("_") == n-1 and url.endswith("~1.0.0.1~B")


@pytest.mark.parametrize("changes", [
    dict(adults="0"), dict(children="9"), dict(infants="2"), dict(infant_seats="-1"),
    dict(trip="Multi-city", leg_count=7), dict(trip="Return", return_date="2030-01-01"),
    dict(date_1="2031-02-01"), dict(date_1="2029-12-31"), dict(from_1="BOM"),
    dict(to_1="BOM&"), dict(schema_version="2"), dict(cabin=[]), dict(date_1="2030-02-30"),
])
def test_invalid(changes):
    with pytest.raises(ValueError):
        flight.clean(dict(BASE, **changes), TODAY)


def test_persistence(monkeypatch):
    table = Mock()
    monkeypatch.setattr(flight.flow_completion, "_table", lambda: table)
    form = flight.clean(dict(BASE, phone="spoof", contactId="spoof", marketingOptIn=True), TODAY)
    args = (form, {"contactId": "owner"}, "sender", "name", "wamid.test", "request")
    card = flight.save(*args)
    row = table.put_item.call_args.kwargs["Item"]
    assert row["phone"] == "sender" and row["contactId"] == "owner"
    assert "spoof" not in row["formData"] and "marketingOptIn" not in row["formData"]
    assert card["flowSubmissionId"] == row["submissionId"] and len(card["flowAnswers"]) == 7
    assert table.put_item.call_args.kwargs["ConditionExpression"]
    error = Exception()
    error.response = {"Error": {"Code": "ConditionalCheckFailedException"}}
    table.put_item.side_effect = error
    table.get_item.return_value = {"Item": row}
    assert flight.save(*args) == card


def test_launch_controls(monkeypatch):
    monkeypatch.setitem(flight.canonical_flows.CANONICAL_FLOWS, flight.CAPABILITY,
                        (flight.FLOW_ID, "PUBLISHED", "WD-F009-Flight"))
    db = Mock()
    row = dict(flight.CONTRACT, flowId=flight.FLOW_ID, status="PUBLISHED", metaStatus="PUBLISHED")
    config = {"enabled": True}
    def read(Key, **kwargs):
        return {"Item": row if "flowId" in Key else {"configValue": {"flight_search": config}}}
    db.Table.return_value.get_item.side_effect = read
    reply = flight.session_reply(db, "wamid.test")
    assert reply["interactive"]["action"]["parameters"]["flow_id"] == flight.FLOW_ID
    form = flight.clean(BASE, TODAY)
    assert flight.session_reply(db, "test", form)["text"]["body"].endswith(form["searchUrl"])
    config["enabled"] = False
    assert flight.session_reply(db, "test") is None
    config["enabled"] = True
    row["metaStatus"] = "DRAFT"
    assert flight.session_reply(db, "test", form) is None
