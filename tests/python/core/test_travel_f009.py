"""Offline F009 contracts with synthetic data and no Graph or AWS traffic."""
import io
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


def test_published_contract():
    doc = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    assert doc["screens"][0]["id"] == "TRIP"
    action = doc["screens"][-1]["layout"]["children"][-1]["on-click-action"]
    assert action["name"] == "complete" and set(BASE) <= action["payload"].keys()
    assert action["payload"]["flow_key"] == BASE["flow_key"]
    assert flight.FLOW_ID == "2283776075514691"
    assert flight.canonical_flows.canonical_flow_status(flight.CAPABILITY) == "PUBLISHED"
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


def test_launch_controls():
    db = Mock()
    row = dict(flight.CONTRACT, flowId=flight.FLOW_ID, status="PUBLISHED", metaStatus="PUBLISHED")
    config = {"enabled": True}
    def read(Key, **kwargs):
        return {"Item": row if "flowId" in Key else {"configValue": {"flight_search": config}}}
    db.Table.return_value.get_item.side_effect = read
    assert flight.session_reply(db, "wamid.test") is None
    config["delivery"] = "whatsapp_results"
    config["audience"] = "test"
    assert flight.session_reply(db, "test", sender="15550101234") is None
    config["testSenderSha256"] = flight.hashlib.sha256(b"15550101234").hexdigest()
    assert flight.session_reply(db, "test", sender="15550101234")["type"] == "interactive"
    assert flight.session_reply(db, "test", sender="15550101235") is None
    assert flight.session_reply(db, "test", flight.clean(BASE, TODAY), sender="15550101235") is None
    assert flight.session_reply(db, "test", invalid=True, sender="15550101235") is None
    config["audience"] = "all"
    reply = flight.session_reply(db, "wamid.test")
    assert reply["interactive"]["action"]["parameters"]["flow_id"] == flight.FLOW_ID
    form = flight.clean(BASE, TODAY)
    result = flight.session_reply(db, "test", form, sender="15550101234", client=_client([_offer()]))
    assert result["interactive"]["type"] == "button"
    assert "INR 4,580" in result["interactive"]["body"]["text"]
    assert "http" not in json.dumps(result)
    assert result["interactive"]["footer"]["text"] == "WECARE.DIGITAL"
    config["enabled"] = False
    assert flight.session_reply(db, "test") is None
    config["enabled"] = True
    row["metaStatus"] = "DRAFT"
    assert flight.session_reply(db, "test", form) is None


def test_inbound_projection(monkeypatch):
    """Exercise the actual inbound handler in isolation from other Lambda imports."""
    import importlib.util
    import time
    from datetime import datetime, timezone
    from unittest.mock import patch

    path = ROOT / "amplify/functions/messaging/inbound-whatsapp-handler"
    monkeypatch.syspath_prepend(str(path))
    for key in list(sys.modules):
        if key == "modules" or key.startswith("modules."):
            monkeypatch.delitem(sys.modules, key)
    spec = importlib.util.spec_from_file_location("f009_inbound", path / "handler.py")
    handler = importlib.util.module_from_spec(spec)
    with patch("boto3.resource"), patch("boto3.client"), patch("urllib.request.urlopen") as network:
        spec.loader.exec_module(handler)
        handler._get_or_create_contact = Mock(return_value={"contactId": "owner"})
        handler._message_exists = Mock(return_value=False)
        handler._update_contact_timestamp = Mock()
        handler.put_message = Mock()
        handler._flight_session_reply = Mock()
        monkeypatch.setattr(handler.message_dedup, "should_skip_duplicate", Mock(side_effect=[False, True]))
        data = dict(BASE, date_1=datetime.now(timezone.utc).date().isoformat())
        msg = {"id": "wamid.mock", "from": "919999999999", "type": "interactive",
               "timestamp": int(time.time()), "interactive": {"type": "nfm_reply",
               "nfm_reply": {"response_json": json.dumps(data)}}}
        for _ in range(2):
            handler._process_message(msg, {"phone_number_id": handler.PHONE1_META_ID}, "test", "",
                                     handler.PHONE_NUMBER_ID_1, [flight.CONTRACT["wabaId"]])
        handler.put_message.assert_called_once()
        card = handler.put_message.call_args.kwargs
        assert card["flowCode"] == flight.FLOW_CODE and card["message_type"] == "flow_response"
        assert card["flowSubmissionId"].startswith("WD-FLT-")
        handler._flight_session_reply.assert_called_once()
        network.assert_not_called()


def test_no_repeat_after_ambiguous_send(monkeypatch):
    from unittest.mock import patch
    from lambda_utils.meta_client import MetaGraphClient
    with patch("boto3.client"), patch("urllib.request.urlopen", side_effect=TimeoutError()) as network:
        client = MetaGraphClient()
        monkeypatch.setattr(client, "_creds", lambda *_: ("test", "test"))
        result = client.graph_api("test/messages", method="POST", payload={}, single_attempt=True)
        assert "error" in result
        network.assert_called_once()


def _offer(price=4580):
    return {"deep_link": "https://example.invalid/never-forward", "merchant": "AI",
            "bounds": [{"flights": [{"flight_number": "101", "origin": {"airport": "DEL"},
                        "destination": {"airport": "BOM"}, "departs_at": "2030-01-02T22:55:00",
                        "arrives_at": "2030-01-03T01:05:00"}]}],
            "fare": {"currency": "INR", "itinerary_price": {"total_fare": price}}}


def _client(results, status=200, errors=None):
    client = Mock()
    response = {"statusCode": status, "body": json.dumps({"results": results, "errors": errors})}
    client.invoke.return_value = {"Payload": io.BytesIO(json.dumps(response).encode())}
    return client


def test_in_chat_only():
    form = flight.clean(BASE, TODAY)
    client = _client([_offer(x) for x in (4580, 4580, 5000, 6000, 7000)])
    text = flight._results(form, "15550101234", client)
    assert text.count("INR") == 3 and "03 Jan 01:05" in text and "nonstop" in text
    assert "http" not in text and len(text) <= 1024
    args = client.invoke.call_args.kwargs
    assert args["FunctionName"] == "wecare-travel-flights:live"
    assert b"15550101234" not in args["Payload"] and b"http" not in args["Payload"]
    assert flight.is_launch({"type": "text", "text": {"body": " Flight "}})
    assert not flight.is_launch({"type": "text", "text": {"body": "late flight"}})
    button = flight._button(text)["interactive"]["action"]["buttons"][0]["reply"]
    assert flight.is_launch({"type": "interactive", "interactive": {"type": "button_reply",
                                                                    "button_reply": button}})
    doc = (ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text()
    assert "Flight 1" not in doc and "Open the link" not in doc and "here in WhatsApp" in doc


@pytest.mark.parametrize("n", [2, 6])
def test_whole_itinerary(n):
    data = dict(BASE, trip="Multi-city", leg_count=n)
    for i in range(2, n+1):
        data.update({f"from_{i}": "DEL", f"to_{i}": "BOM", f"date_{i}": "2030-01-02"})
    offer = _offer()
    offer["bounds"] *= n
    text = flight._results(flight.clean(data, TODAY), "15550101234", _client([offer]))
    assert text.count("DEL") == n and len(text) <= 1024
    assert flight._query(flight.clean(dict(BASE, trip="Return", return_date="2030-01-06"), TODAY))[
        "origins"] == "DEL,BOM"


def test_result_failures():
    form = flight.clean(BASE, TODAY)
    for client, expected in [(_client([]), "No flights found"), (_client([], 429), "limit"),
                             (_client([], 503), "try again"), (_client([], errors={"AI": "bad"}), "try again"),
                             (_client([{"deep_link": "fake"}]), "try again")]:
        assert expected in flight._results(form, "15550101234", client)
