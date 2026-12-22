"""Offline F009 contracts with synthetic data and no Graph or AWS traffic."""
import io
import json
import sys
from datetime import date, timedelta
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


def test_published_wdf1_contract():
    doc = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    assert doc["screens"][0]["id"] == "TRIP"
    action = doc["screens"][-1]["layout"]["children"][-1]["on-click-action"]
    assert action["name"] == "complete" and "request" in action["payload"]
    assert doc["screens"][-1]["terminal"] and doc["screens"][-1]["success"]
    assert action["payload"]["flow_key"] == BASE["flow_key"]
    assert flight.FLOW_ID == "1829483885020943"
    assert flight.canonical_flows.published_flow_by_id("1701410018383986") is None
    assert flight.canonical_flows.published_flow_by_id("2684704509047883") is None
    assert flight.canonical_flows.canonical_flow_status(flight.CAPABILITY) == "PUBLISHED"
    assert flight.payload({"type": "interactive", "interactive": {
        "type": "nfm_reply", "nfm_reply": {"response_json": json.dumps(BASE)}}}) == BASE
    assert flight.payload({"type": "text"}) is None


def test_no_result_urls():
    one = flight.clean(dict(BASE, to_2="XYZ", phone="ignored"), TODAY)
    assert one["legs"] == [["DEL", "BOM", "2030-01-02"]]
    assert "searchUrl" not in one and "http" not in json.dumps(one)
    ret = flight.clean(dict(BASE, trip="Return", return_date="2030-01-03", cabin="Premium economy"), TODAY)
    assert ret["legs"][1] == ["BOM", "DEL", "2030-01-03"]
    assert flight._query(ret)["travel_class"] == "PREMIUM_ECONOMY"
    for n in range(2, 7):
        data = dict(BASE, trip="Multi-city", leg_count=n, cabin="Business", infant_seats="1")
        for i in range(2, n+1):
            data.update({f"from_{i}": "BOM", f"to_{i}": "CCU", f"date_{i}": f"2030-01-0{i+1}"})
        params = flight._query(flight.clean(data, TODAY))
        assert len(params["dates"].split(",")) == n
        assert params["infants_with_seat"] == "1" and params["travel_class"] == "BUSINESS"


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
    assert (row["flowId"], row["flowName"]) == ("1829483885020943", "1-WA-WD-Flight")
    assert "spoof" not in row["formData"] and "marketingOptIn" not in row["formData"]
    assert card["flowSubmissionId"] == row["submissionId"] and len(card["flowAnswers"]) == 8
    search_id = row["flightSearchId"]
    assert flight._search_reference(search_id) == search_id
    assert json.loads(row["formData"])["flightSearchId"] == search_id
    assert flight._query(form)["tfl_id"] == search_id
    assert card["flowAnswers"][-1] == {"question": "Flight search ID", "answer": search_id}
    assert table.put_item.call_args.kwargs["ConditionExpression"]
    error = Exception()
    error.response = {"Error": {"Code": "ConditionalCheckFailedException"}}
    table.put_item.side_effect = error
    table.get_item.return_value = {"Item": row}
    assert flight.save(*args) == card
    # A legacy winner without a search UUID remains intact.
    table.get_item.return_value = {"Item": {k: v for k, v in row.items() if k != "flightSearchId"}}
    legacy = flight.save(*args)
    assert len(legacy["flowAnswers"]) == 7 and "flightSearchId" not in form


@pytest.fixture
def published_flight(monkeypatch):
    monkeypatch.setitem(flight.canonical_flows.CANONICAL_FLOWS, flight.CAPABILITY,
                        (flight.FLOW_ID, "PUBLISHED", "1-WA-WD-Flight"))


def test_launch_controls(published_flight):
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
    assert "mode" not in reply["interactive"]["action"]["parameters"]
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
    text = flight._results(form, "15550101234", client, Mock())["interactive"]["body"]["text"]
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
    assert "Flight 1" not in doc and "Open the link" not in doc and "here in WhatsApp" not in doc
    assert "Search airports" in doc and "＋ Add another flight" in doc and "Flight planning, excluding fares" not in doc
    assert json.loads(doc)["screens"][0]["title"] == "Trips"
    assert all(s["title"] == "Itinerary" for s in json.loads(doc)["screens"][1:] if s["id"] not in ("REVIEW", "TRAVELLERS", "CONFIRMATION"))
    assert "Search reference" not in doc and "WD-FLT-" not in doc


@pytest.mark.parametrize("n", [2, 6])
def test_whole_itinerary(n):
    data = dict(BASE, trip="Multi-city", leg_count=n)
    for i in range(2, n+1):
        data.update({f"from_{i}": "DEL", f"to_{i}": "BOM", f"date_{i}": "2030-01-02"})
    offer = _offer()
    offer["bounds"] *= n
    text = flight._results(flight.clean(data, TODAY), "15550101234", _client([offer]))["interactive"]["body"]["text"]
    assert text.count("DEL") == n and len(text) <= 1024
    assert flight._query(flight.clean(dict(BASE, trip="Return", return_date="2030-01-06"), TODAY))[
        "origins"] == "DEL,BOM"


def test_result_failures():
    form = flight.clean(BASE, TODAY)
    for client, expected in [(_client([]), "No flights found"), (_client([], 429), "limit"),
                             (_client([], 503), "try again"), (_client([], errors={"AI": "bad"}), "try again"),
                             (_client([{"deep_link": "fake"}]), "try again")]:
        assert expected in flight._results(form, "15550101234", client)["interactive"]["body"]["text"]


def _buttons(response):
    return {b["reply"]["title"]: b["reply"]["id"] for b in response["interactive"]["action"]["buttons"]}


def test_pagination_is_bound_to_sender_search_and_expiry(monkeypatch, published_flight):
    sender = "15550101234"
    db = Mock()
    store = {}
    def put(Item, **_):
        store[Item["id"]] = Item
    def read(Key, **_):
        if "flowId" in Key:
            return {"Item": dict(flight.CONTRACT, flowId=flight.FLOW_ID, status="PUBLISHED", metaStatus="PUBLISHED")}
        if Key["id"] == "flow_triggers_config":
            return {"Item": {"configValue": {"flight_search": {
                "enabled": True, "audience": "all", "delivery": "whatsapp_results"}}}}
        return {"Item": store.get(Key["id"])}
    db.Table.return_value.put_item.side_effect = put
    db.Table.return_value.get_item.side_effect = read
    monkeypatch.setattr(flight.time, "time", lambda: 10000)
    client = _client([_offer(4500 + i) for i in range(150)])
    def reply(action="", who=sender):
        return flight.session_reply(db, "test", sender=who, client=client, action=action,
                                    form=None if action else flight.clean(BASE, TODAY))
    first = reply()
    assert set(_buttons(first)) == {"More options", "Search again"}
    key = _buttons(first)["More options"]
    assert sender not in json.dumps(store) and sender not in key and "http" not in json.dumps(store)
    assert next(iter(store.values()))["expiresAt"] == 10900
    assert reply(key, "15550101235")["interactive"]["body"]["text"] == flight.EXPIRED
    assert reply(key.rsplit(":", 1)[0] + ":999")["interactive"]["body"]["text"] == flight.EXPIRED
    assert reply("f009_page:invalid:1") is None
    second = reply(key)
    assert reply(_buttons(second)["Previous options"]) == first
    assert reply(key) == second
    page = first
    for i in range(50):
        body = page["interactive"]["body"]["text"]
        assert f"{3*i+1}–{3*i+3} of 150" in body
        assert len(body) <= 1024 and len(_buttons(page)) <= 3
        if i < 49:
            page = reply(_buttons(page)["More options"])
    assert set(_buttons(page)) == {"Previous options", "Search again"}
    monkeypatch.setattr(flight.time, "time", lambda: 10900)
    assert reply(key)["interactive"]["body"]["text"] == flight.EXPIRED
    client.invoke.assert_called_once()


def test_snapshot_failure_and_long_boundaries():
    db = Mock()
    db.Table.return_value.put_item.side_effect = RuntimeError()
    first = flight._paginate(db, "15550101234", "Long trip", ["X" * 600] * 3)
    assert set(_buttons(first)) == {"Search again"}
    assert "Search again for more flights." in first["interactive"]["body"]["text"]
    db.Table.return_value.put_item.side_effect = None
    flight._paginate(db, "15550101234", "Long trip", ["X" * 600] * 3)
    pages = db.Table.return_value.put_item.call_args.kwargs["Item"]["pages"]
    assert len(pages) == 3 and all(len(page) <= 1024 for page in pages)


def test_f009_pattern_inputs_include_meta_required_helper_text():
    flow = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())

    def check(node):
        if node.get("pattern"):
            assert node.get("helper-text", "").strip(), node["name"]
        for child in node.get("children", []):
            check(child)

    for screen in flow["screens"]:
        check(screen["layout"])


@pytest.mark.parametrize("trip,count", [("One-way", 1), ("Return", 1), ("Multi-city", 2), ("Multi-city", 6)])
def test_journey_to_inbound(monkeypatch, trip, count):
    from lambda_utils import flight_journey as journey
    token = "flight_search:" + "a" * 32
    db = Mock()
    db.Table.return_value.get_item.return_value = {"Item": {"expiresAt": flight.time.time() + 500,
        "digest": flight.hashlib.sha256(b"f009:123").hexdigest()}}
    monkeypatch.setattr(journey.boto3, "resource", lambda name: db)
    monkeypatch.setattr(journey.boto3, "client", Mock())
    journey.verify_launch(token, db, "123")
    with pytest.raises(ValueError):
        journey.verify_launch(token, db, "456")
    day = flight.datetime.now(flight.timezone.utc).date().isoformat()
    history = "[]"
    for i in range(count):
        src, dst = ("DEL", "CCU") if i % 2 else ("CCU", "DEL")
        data = dict(trip=trip, history=history, q_from=src, q_to=dst, op="find")
        lookup = Mock(return_value=([{"id": src, "title": src}], [{"id": dst, "title": dst}]))
        monkeypatch.setattr(journey, "airports", lookup)
        screen = journey.LEGS[i]
        options = flight.exchange("data_exchange", screen, data, token)
        assert options["data"]["ready"]
        data.update(src=src, dst=dst, departure=day, return_date=day,
                    op="add" if i < count - 1 else "next")
        result = flight.exchange("data_exchange", screen, data, token)
        history = result["data"]["history"]
        if i < count - 1:
            assert result["screen"] == journey.LEGS[i+1] and result["data"]["origin"] == dst
    assert result["screen"] == "TRAVELLERS"
    review = flight.exchange("data_exchange", "TRAVELLERS", dict(result["data"], **journey.DEFAULTS), token)
    assert review["screen"] == "CHECK"
    confirmation = flight.exchange("data_exchange", "CHECK", review["data"], token)
    assert confirmation["screen"] == "CONFIRMATION"
    assert set(confirmation["data"]) == {"request"}
    params = dict(flow_token=token, flow_key="wd_f009_flight", schema_version="2",
                  request=confirmation["data"]["request"])
    parsed = flight.payload({"type":"interactive", "interactive":{"type":"nfm_reply",
                             "nfm_reply":{"response_json":json.dumps(params)}}})
    assert len(flight.clean(parsed)["legs"]) == (2 if trip == "Return" else count)
    assert flight.session_reply(Mock(), "test") is None


def test_airports_use_private_lookup_and_limit_results():
    from lambda_utils import flight_journey as journey
    client = Mock()
    body = {"places": [{"iataCode": "LHR", "name": "Heathrow"}, {"iataCode": "LGW", "name": "Gatwick"}]}
    client.invoke.return_value = {"Payload": io.BytesIO(json.dumps(
        {"statusCode": 200, "body": json.dumps(body)}).encode())}
    assert [x["id"] for x in journey._places(client, "a"*64, "London")] == ["LHR", "LGW"]
    assert json.loads(client.invoke.call_args.kwargs["Payload"])["queryStringParameters"] == {
        "keyword": "London", "subType": "AIRPORT"}


def test_draft_launch_is_scoped_and_expires(monkeypatch):
    monkeypatch.setitem(flight.canonical_flows.CANONICAL_FLOWS, flight.CAPABILITY,
                        (flight.FLOW_ID, "DRAFT", "Test draft"))
    db = Mock()
    sender = "15550101234"
    table = db.Table.return_value
    grant = dict(flowId=flight.FLOW_ID, mode="draft", expiresAt=11000)
    key = flight._key("draft", sender)
    table.get_item.side_effect = lambda Key, **kw: {"Item": grant} if Key["id"] == key else {}
    monkeypatch.setattr(flight.time, "time", lambda: 10000)
    assert flight.session_reply(db, "test", sender="15550101235") is None
    reply = flight.session_reply(db, "test", sender=sender)
    assert reply["interactive"]["action"]["parameters"]["mode"] == "draft"
    assert table.put_item.call_args.kwargs["Item"]["expiresAt"] == grant["expiresAt"]
    grant["expiresAt"] = 10000
    assert flight.session_reply(db, "test", sender=sender) is None
    assert table.put_item.call_count == 1


def test_optional_flight_removal_preserves_only_completed_legs():
    flow = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    for count, screen in enumerate(flow["screens"][1:7]):
        fields = screen["layout"]["children"][-1]["children"]
        assert json.dumps(fields).count('"EmbeddedLink"') <= 2
        if 2 <= count < 5:
            assert fields[-1]["on-click-action"]["payload"]["op"] == "${form.step}"
        remove = [c for c in fields if c.get("text") == "Remove flight"]
        assert len(remove) == int(count >= 2)
        if remove:
            action = remove[0]["on-click-action"]
            assert action["name"] == "navigate"
            assert action["next"]["name"] == "TRAVELLERS"
            assert action["payload"] == {"trip": "${data.trip}", "history": "${data.history}", "notice": "",
                                         **{k: "${data." + k + "}" for k in ("adults", "children", "infants", "infant_seats", "cabin")}}
        assert ("＋ Add another flight" in json.dumps(fields, ensure_ascii=False)) == (count < 5)
    assert flow["routing_model"]["TRAVELLERS"] == ["REVIEW"]


@pytest.mark.parametrize("query", [
    "Delhi to Mumbai 28 Jan, back 4 Feb, 2 adults, economy",
    "Delhi to Mumbai 28 Jan then Goa 2 Feb",
    "CCU to DEL 28 Jan",
])
def test_description_matches_website(query):
    import subprocess
    import shutil
    from lambda_utils.flight_description import parse
    trip, legs, pax = parse(query, date(2026, 12, 19))
    if not shutil.which("node") or int(subprocess.check_output(["node", "-p", "process.versions.node.split('.')[0]"])) < 23:
        pytest.skip("Website parser needs Node with TypeScript support")
    js = """import {parseFlightQuery} from './src/components/flight/parseQuery.ts';
    console.log(JSON.stringify(parseFlightQuery(process.argv[1],new Date(2026,11,19))))"""
    web = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js, query], cwd=ROOT))
    assert trip == {"oneway":"One-way","return":"Return","multi":"Multi-city"}[web["trip"]]
    expected = [[l["from"].lower(), l["to"].lower(), l["date"]] for l in web["legs"]]
    if web["returnDate"]:
        expected.append([expected[0][1], expected[0][0], web["returnDate"]])
    assert legs == expected
    assert int(pax.get("adults", 1)) == web.get("adults", 1)


def test_describe_review_and_ambiguity(monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j.boto3, "client", Mock())
    monkeypatch.setattr(j, "_places", lambda c, d, p: [{"id": p.upper()}])
    day = flight.datetime.now(flight.timezone.utc).strftime("%d %b %Y")
    query = f"CCU to DEL {day}, 2 adults, business"
    result = j._describe(query, "digest")
    assert result["screen"] == "PREFILL"
    assert result["data"]["from1"] == "CCU" and result["data"]["adults"] == "2"
    result = j._edited({**result["data"], "to1": "BOM"})
    assert j.unpack(result["data"]["request"])["to_1"] == "BOM"
    assert j.unpack(result["data"]["request"])["cabin"] == "Business"
    monkeypatch.setattr(j, "_places", lambda *args: [{"id":"LHR"}, {"id":"LGW"}])
    assert j._describe("London to Delhi 28 Jan", "digest")["screen"] == "PICK"
    for bad in ["", "x"*201, "DEL to BOM 31 Feb", "DEL to BOM 10 Jan, 20 adults"]:
        assert j._describe(bad, "digest")["screen"] == "TRIP"


def test_description_year_boundary():
    from lambda_utils.flight_description import parse
    _, legs, people = parse("CCU to DEL 29 Dec, back 2 Jan, 2 children, 1 infant", date(2026, 1, 15))
    assert legs[-1][-1] == "2027-01-02"
    assert people == {"children": "2", "infants": "1"}


@pytest.mark.parametrize("returning", [True, False])
def test_first_screen_through_editable_itinerary(monkeypatch, returning):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j.boto3, "client", Mock())
    monkeypatch.setattr(j.boto3, "resource", Mock())
    monkeypatch.setattr(j, "verify_launch", lambda *args: "approved")
    monkeypatch.setattr(j, "_places", lambda c, d, p: [{"id": p.upper()}])
    day = flight.datetime.now(flight.timezone.utc).strftime("%d %b %Y")
    query = f"DEL to BOM {day}, " + ("back " if returning else "then CCU ") + day
    filled = j.route("data_exchange", "TRIP", {"query": query}, "test")
    assert filled["screen"] == "PREFILL"
    assert filled["data"]["show2"] is not returning
    assert filled["data"]["back" if returning else "date2"] == filled["data"]["date1"]
    edited = dict(filled["data"], adults="2")
    result = j.route("data_exchange", "PREFILL", edited, "test")
    assert result["screen"] == "CHECK"
    assert j.unpack(result["data"]["request"])["adults"] == "2"


@pytest.mark.parametrize("trip,count", [("One-way", 1), ("Return", 2), ("Multi-city", 2), ("Multi-city", 6)])
def test_review_repeat_edits_preserve_other_section(monkeypatch, trip, count):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "_AIRPORT_NAMES", {"DEL": "Delhi", "BOM": "Mumbai", "CCU": "Kolkata"})
    day = flight.datetime.now(flight.timezone.utc).date()
    legs = [[*(("DEL", "BOM") if i % 2 == 0 else ("BOM", "DEL")), day.isoformat()] for i in range(count)]
    form = j._form(trip, legs, dict(j.DEFAULTS, adults="2", children="1", infants="1", infant_seats="1"))
    review = j._review(form, trip, legs)["data"]
    assert "Delhi → Mumbai" in review["journey"] and day.strftime("%A") in review["journey"]
    assert review["summary"] and not review["editing"] and not review["passengers"]
    editing = j._check(dict(op="journey", request=review["request"]), None)["data"]
    assert editing["editing"] and editing["returning"] == (trip == "Return")
    assert editing["show6"] == (count == 6)
    invalid = j._check(dict(editing, from1="BOM"), None)["data"]
    assert invalid["warning"] and invalid["editing"] and invalid["request"] == editing["request"]
    changed = j._check(dict(invalid, from1="CCU", adults="9", cabin="First"), None)["data"]
    assert changed["summary"] and changed["adults"] == "2" and changed["cabin"] == "Economy"
    people = j._check(dict(op="people", request=changed["request"]), None)["data"]
    assert people["passengers"] and not people["editing"]
    bad = j._check(dict(people, adults="9"), None)["data"]
    assert bad["warning"] and bad["passengers"] and bad["adults"] == "9"
    final = j._check(dict(bad, adults="3", cabin="Business", from1="DEL"), None)["data"]
    assert final["summary"] and final["from1"] == "CCU" and final["adults"] == "3"
    confirmation = j._check(final, None)
    assert confirmation["screen"] == "CONFIRMATION"
    request = json.loads(confirmation["data"]["request"])
    assert request["cabin"] == "Business" and request["infant_seats"] == "1"
    legs[0][0] = "CCU"
    if trip == "Return":
        legs[1][1] = "CCU"
    assert request["legs"] == legs


def test_single_continue_for_description_and_manual_entry():
    from lambda_utils.flight_description import parse
    screen = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())["screens"][0]
    assert next(x["text"] for x in screen["layout"]["children"][-1]["children"] if x["type"] == "TextBody") == (
        "Example: DEL to BOM 28 Jan, back 4 Feb, 2 adults.")
    items = screen["layout"]["children"][-1]["children"]
    assert [x.get("label") for x in items if "on-click-action" in x] == ["Next"]
    assert not any(x.get("required") for x in items)
    assert items[-1]["on-click-action"]["payload"] == {
        "entry": "itinerary", "query": "${form.query}"}
    assert all(x.get("name") != "trip" for x in items)
    assert parse("DEL to BOM 28 Jan", TODAY)[0] == "One-way"
    trip, legs, _ = parse("DEL to BOM 28 Jan, back 4 Feb", TODAY)
    assert trip == "Return" and legs[1][:2] == ["bom", "del"]


def test_edit_links_and_footer_contract():
    doc = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    assert "CHECK" not in {s["id"] for s in doc["screens"]}
    assert "Continue" not in json.dumps(doc)
    assert doc["routing_model"]["REVIEW"] == ["CONFIRMATION"]
    assert doc["screens"][-2]["data"]["actions"]["__example__"][0]["title"] == "Next"
    screen, = [s for s in doc["screens"] if s["id"] == "REVIEW"]
    fields = screen["layout"]["children"][-1]["children"]
    conditional = [x for x in fields if "visible" in x and "name" in x]
    assert len(conditional) == 27
    for x in conditional:
        assert x["required"] == x["visible"], x["name"]
    assert {x["text"]: x["on-click-action"]["payload"]["op"] for x in fields
            if x["type"] == "EmbeddedLink"} == {"Edit journey": "journey", "Edit travellers & cabin": "people"}
    footer = fields[-1]
    assert footer["condition"] == "${data.summary} && (${form.next_step} == 'search')"
    assert footer["else"][0]["on-click-action"]["name"] == "data_exchange"
    assert footer["then"][0]["label"] == "Next"
    assert footer["then"][0]["on-click-action"]["next"]["name"] == "CONFIRMATION"
    assert doc["screens"][-1]["layout"]["children"][-1]["label"] == "Search flights"


def test_tags_across_pages_and_currency_safety():
    form = flight.clean(BASE, TODAY)
    db = Mock()
    flight._results(form, "test", _client([_offer(x) for x in (6000, 4500, 5000, 4000)]), db)
    first, second = db.Table.return_value.put_item.call_args.kwargs["Item"]["pages"]
    assert first.startswith("*Cheapest · One-way*")
    assert first.index("4,000") < first.index("4,500") < first.index("5,000")
    assert "_Cheapest · One-way · Economy_" in first and "_Cheapest" not in second
    assert "No offers returned" not in first and "Lowest total" not in first
    assert "6,000" in second and "http" not in first + second
    usd = _offer(50)
    usd["fare"]["currency"] = "USD"
    mixed = flight._results(form, "test", _client([_offer(), usd]), db)
    assert "Cheapest" not in mixed["interactive"]["body"]["text"]


def test_exact_airport_code_and_city_labels():
    from lambda_utils import flight_journey as j
    body = {"places": [{"iataCode": "SJD", "cityName": "San Jose del Cabo"},
                       {"iataCode": "DEL", "cityName": "DELHI", "name": "INDIRA GANDHI INTL"}]}
    client = Mock()
    client.invoke.return_value = {"Payload": io.BytesIO(json.dumps(
        {"statusCode": 200, "body": json.dumps(body)}).encode())}
    assert j._places(client, "a"*64, "del") == [
        {"id": "DEL", "title": "DEL · Delhi", "description": "Indira Gandhi Intl"}]


def test_changed_city_cannot_keep_stale_airport(monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "_SELECTIONS", {})
    monkeypatch.setattr(j, "airports", lambda *args: ([{"id": "DEL"}], [{"id": "BOM"}]))
    result = j._leg("ITINERARY", "One-way", [], dict(q_from="Delhi", q_to="Mumbai",
                    src="CCU", dst="BOM", op="next"), "test")
    assert result["screen"] == "ITINERARY" and "route changed" in result["data"]["notice"]
    assert not j._matches("someone else", "Delhi", "DEL")


def test_invalid_prefilled_code_keeps_other_inputs(monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "_verify_codes", lambda *args: False)
    monkeypatch.setattr(j, "_SELECTIONS", {})
    data = dict(j.DEFAULTS, trip="One-way", count="1", from1="XXX", to1="DEL",
                date1=flight.datetime.now(flight.timezone.utc).date().isoformat())
    result = j._edited(data, "test")
    assert result["screen"] == "PREFILL" and result["data"]["notice"]
    assert result["data"]["to1"] == "DEL" and result["data"]["date1"] == data["date1"]


def test_whatsapp_emphasis():
    result = flight._results(flight.clean(BASE, TODAY), "test", _client([_offer()]), Mock())
    message = result["interactive"]["body"]["text"]
    assert "*AI 101*" in message and "_nonstop_" in message and "*1. INR 4,580*" in message


def test_trip_switch_restores_dates_legs_and_passengers():
    from lambda_utils import flight_journey as j
    day = flight.datetime.now(flight.timezone.utc).date()
    dates = [(day + timedelta(days=i+1)).isoformat() for i in range(7)]
    codes = "DEL BOM CCU BLR HYD MAA DEL".split()
    legs = [[codes[i], codes[i+1], dates[i]] for i in range(6)]
    pax = dict(j.DEFAULTS, adults="3", children="1", infants="1", infant_seats="1", cabin="Business")
    state = j._review(j._form("Multi-city", legs, pax), "Multi-city", legs)["data"]

    def step(**updates):
        nonlocal state
        state = j._check(dict(state, **updates), None)["data"]
        for key, value in pax.items():
            assert state[key] == value
        return state

    assert step(next_step="One-way")["count"] == "1"
    assert len(json.loads(state["request"])["legs"]) == 1
    assert step(next_step="Return")["returning"]
    assert step(back=day.isoformat())["warning"]
    assert step(back=dates[6])["summary"]
    assert step(next_step="swap1")["from1"] == "BOM"
    assert json.loads(state["request"])["legs"][1] == ["DEL", "BOM", dates[6]]
    step(next_step="swap1")
    assert step(next_step="One-way")["back"] == ""
    assert step(next_step="Return")["back"] == dates[6]
    step()
    assert step(next_step="Multi-city")["show6"]
    assert json.loads(step()["request"])["legs"] == legs
    assert step(next_step="swap6")["to6"] == "MAA"
    final = j._check(state, None)
    assert final["screen"] == "CONFIRMATION" and "memory" not in final["data"]["request"]


def test_new_multicity_leg_and_edit_description_with_airport_choice(monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j.boto3, "client", Mock())
    monkeypatch.setattr(j, "_places", lambda c, d, p: (
        [{"id": "BOM"}, {"id": "NMI"}] if p.lower() == "mumbai" else [{"id": p.upper()}]))
    day = flight.datetime.now(flight.timezone.utc).date()
    query = f"DEL to Mumbai {day:%d %b %Y}"
    pick = j._describe(query, "digest")["data"]
    assert [r["id"] for r in pick["matches"]] == ["BOM", "NMI"]
    assert j._describe(query, "digest", dict(pick, airport="XXX"))["screen"] == "PICK"
    pre = j._describe(query, "digest", dict(pick, airport="NMI"))["data"]
    assert pre["to1"] == "NMI"
    state = j._edited(dict(pre, adults="2", cabin="First"))["data"]
    edit = j._check(dict(state, next_step="describe"), None)["data"]
    assert edit["description"].startswith("DEL to NMI")
    chosen = j._check(dict(edit, description=query), "digest")["data"]
    assert chosen["picking"]
    result = j._check(dict(chosen, original=query, airport="BOM"), "digest")["data"]
    assert result["adults"] == "2" and result["cabin"] == "First" and result["to1"] == "BOM"
    add = j._check(dict(result, next_step="Multi-city"), None)["data"]
    assert add["from2"] == "BOM" and add["show2"]
    review = j._check(dict(add, to2="CCU", date2=day.isoformat()), None)["data"]
    assert review["summary"] and review["trip"] == "Multi-city"


@pytest.mark.parametrize("suffix,trip", [("", "One-way"), (", back 4 Feb", "Return"), (" then CCU 4 Feb", "Multi-city")])
def test_preview_uses_guided_itinerary(monkeypatch, suffix, trip):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "verify_launch", lambda *_: "owner")
    monkeypatch.setattr(j.boto3, "resource", Mock())
    monkeypatch.setattr(j, "airports", lambda _, a, b: (
        [{"id": a}], [{"id": "BOM"}, {"id": "NMI"}] if b == "Mumbai" else [{"id": b}]))
    flow = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    screens = {s["id"]: s for s in flow["screens"]}
    assert not {"PICK", "PREFILL"} & screens.keys()
    assert flow["routing_model"]["TRIP"] == ["ITINERARY"]
    query = f"DEL to Mumbai 28 Jan{suffix}, 2 adults, business"
    step = j.route("data_exchange", "TRIP", dict(query=query, entry="itinerary"), "test")
    assert step["screen"] == "ITINERARY"
    state = step["data"]
    assert state["trip"] == trip and state["src"] == "DEL" and state["dst"] == ""
    assert state["departure"].endswith("-01-28")
    assert state["return_date"].endswith("-02-04") == (trip == "Return")
    for i in range(2 if trip == "Multi-city" else 1):
        state = step["data"]
        screen = screens[step["screen"]]
        assert screen["data"].keys() <= state.keys()
        if i:
            assert state["src"] == "NMI" and state["dst"] == "CCU"
        form = screen["layout"]["children"][-1]
        values = {k: state[v[7:-1]] for k, v in form["init-values"].items()}
        if not i:
            values["dst"] = "NMI"
        footer = form["children"][-1]
        if footer["type"] == "If":
            footer = footer["then" if trip == "Multi-city" else "else"][0]
        payload = footer["on-click-action"]["payload"]
        body = {k: state[v[7:-1]] if v.startswith("${data.") else
                values[v[7:-1]] if v.startswith("${form.") else v for k,v in payload.items()}
        step = j.route("data_exchange", step["screen"], body, "test")
    assert step["screen"] == "TRAVELLERS"
    assert step["data"]["adults"] == "2" and step["data"]["cabin"] == "Business"
    legs = json.loads(step["data"]["history"])
    if trip == "Return":
        assert legs[1][:2] == ["NMI", "DEL"]


def test_continue_and_terminal_review_keep_edits(monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "verify_launch", lambda *_: "owner")
    monkeypatch.setattr(j.boto3, "resource", Mock())
    monkeypatch.setattr(j, "_verify_codes", lambda *_: True)
    monkeypatch.setattr(j, "_summary", lambda *_: "DEL to BOM")
    def send(screen, **data):
        return j.route("data_exchange", screen, data, "test")

    for kind in flight.TRIPS:
        manual = send("TRIP", entry="unified", trip=kind, query="  ")
        assert manual["screen"] == "ITINERARY" and manual["data"]["trip"] == kind
    for text in ("", "not a route", "DEL to BOM 28 Jan, back 4 Feb"):
        retry = send("TRIP", entry="unified", trip="One-way" if text else "", query=text)
        assert retry["screen"] == "TRIP" and retry["data"]["notice"]
    day = flight.datetime.now(flight.timezone.utc).date().isoformat()
    review = send("TRAVELLERS", trip="One-way", history=json.dumps([["DEL","BOM",day]]),
                  single_review=True, **j.DEFAULTS)
    assert review["screen"] == "REVIEW"
    for op, changes in (("people", dict(adults="2", cabin="Business")), ("journey", dict(to1="CCU"))):
        edit = send("REVIEW", op=op, request=review["data"]["request"], memory=review["data"]["memory"])
        assert edit["screen"] == "REVIEW" and not edit["data"]["summary"]
        review = send("REVIEW", **dict(edit["data"], **changes))
        assert review["screen"] == "REVIEW" and review["data"]["summary"]
        assert review["data"]["actions"][0] == {"id": "search", "title": "Next"}
    add = send("REVIEW", **dict(review["data"], next_step="Return"))
    assert add["screen"] == "REVIEW" and add["data"]["returning"]
    saved = send("REVIEW", **dict(add["data"], back=day))
    assert saved["screen"] == "REVIEW" and saved["data"]["summary"]
    request = json.loads(saved["data"]["request"])
    assert request["legs"] == [["DEL","CCU",day],["CCU","DEL",day]]
    assert request["adults"] == "2" and request["cabin"] == "Business"


def test_five_step_manual_return_swap_and_confirmation(monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "verify_launch", lambda *_: "owner")
    monkeypatch.setattr(j.boto3, "resource", Mock())
    monkeypatch.setattr(j, "_AIRPORT_NAMES", {"DEL": "Delhi", "BOM": "Mumbai"})
    monkeypatch.setattr(j, "_SELECTIONS", {})
    monkeypatch.setattr(j, "airports", lambda _, a, b: ([{"id": a}], [{"id": b}]))
    day = flight.datetime.now(flight.timezone.utc).date()
    def send(screen, **data):
        return j.route("data_exchange", screen, data, "test")
    manual = send("TRIP", entry="itinerary")
    assert manual["screen"] == "ITINERARY" and manual["data"]["return_date"] == ""
    pre = send("TRIP", entry="itinerary", query=f"DEL to BOM {day:%d %b %Y} returning {day:%d %b %Y}")
    assert pre["data"]["trip"] == "Return" and pre["data"]["return_date"] == day.isoformat()
    payload = dict(trip="Return", history="[]", q_from="DEL", q_to="BOM", src="DEL", dst="BOM",
                   departure=day.isoformat(), return_date=day.isoformat())
    swap = send("ITINERARY", op="swap", **payload)["data"]
    assert (swap["src"],swap["dst"],swap["return_date"]) == ("BOM","DEL",day.isoformat())
    for invalid in ("", (day-timedelta(days=1)).isoformat(), (day+timedelta(days=367)).isoformat()):
        assert send("ITINERARY", **dict(payload, return_date=invalid))["data"]["notice"]
    people = send("ITINERARY", **payload)
    review = send("TRAVELLERS", single_review=True, **people["data"])
    assert review["screen"] == "REVIEW"
    flow = json.loads((ROOT / "docs/whatsapp/flows/WD-F009-Flight.json").read_text())
    action = flow["screens"][-2]["layout"]["children"][-1]["children"][-1]["then"][0]["on-click-action"]
    confirmation = {k: review["data"][v[7:-1]] for k, v in action["payload"].items()}
    assert "DEL → BOM" in confirmation["outward"] and "BOM → DEL" in confirmation["inward"]
    assert set(confirmation) == set(flow["screens"][-1]["data"])
    assert "memory" not in confirmation and "plan" not in confirmation
    multi = send("ITINERARY", **dict(payload, trip="Multi-city", plan=f"DEL to BOM {day:%d %b %Y}, 2 adults"))
    assert multi["screen"] == "SECOND" and multi["data"]["adults"] == "2"
    assert multi["data"]["origin"] == "BOM" and multi["data"]["destination"] == ""


@pytest.mark.parametrize("query", [
    "DEL to BOM 28 Jan, back 4 Feb, 2 adults.",
    "DEL-BOM 28Jan returning 4th Feb 2 adults",
    "DEL to BOM 28/01/2030 return 04/02/30 2 adults",
    "Flights from DEL to BOM on January 28, 2030 return Feb 4 for 2 adults.",
    "DEL to BOM 2030-01-28 back 2030-02-04, 2 adults",
])
def test_wdf1_description_punctuation_and_dates(query):
    from lambda_utils.flight_description import parse
    assert parse(query, TODAY) == ("Return", [
        ["del", "bom", "2030-01-28"], ["bom", "del", "2030-02-04"]], {"adults": "2"})


def test_wdf1_partial_and_relative_prefill(monkeypatch):
    from lambda_utils import flight_journey as j
    from lambda_utils.flight_description import parse
    assert parse("Delhi to Mumbai tomorrow 2 adults and 1 child in premium economy", TODAY) == (
        "One-way", [["delhi", "mumbai", "2030-01-02"]],
        {"adults": "2", "children": "1", "cabin": "Premium economy"})
    assert parse("DEL to BOM 28 Jan return trip", TODAY)[:2] == (
        "Return", [["del", "bom", "2030-01-28"], ["bom", "del", ""]])
    lookup = Mock(return_value=([{"id": "DEL"}], [{"id": "BOM"}, {"id": "NMI"}]))
    monkeypatch.setattr(j, "airports", lookup)
    data = j._continue_trip(dict(entry="itinerary", query="Delhi to Mumbai"), "owner")["data"]
    assert (data["src"], data["destination"], data["dst"], data["departure"]) == ("DEL", "Mumbai", "", "")
    assert not data["notice"]
    for invalid in ("DEL to BOM 31 Feb", "not a trip", "DEL to BOM 28 Jan, 20 adults"):
        result = j._continue_trip(dict(entry="itinerary", query=invalid), "owner")
        assert result["screen"] == "ITINERARY"
        assert result["data"]["notice"] and result["data"]["plan"] == ""
        assert not result["data"]["ready"] and not result["data"]["departure"]
    assert lookup.call_count == 1


@pytest.mark.parametrize("text", ["KOLKATA-DEHII 28 JAN", "Calcutta → Dehli 28 Jan",
                                  "Kolkata – New Delhi 2030-01-28", "KOLKATTA->DELHI 28/01/30"])
def test_wdf1_city_normalisation(text):
    from lambda_utils.flight_description import parse
    assert parse(text, TODAY) == ("One-way", [["kolkata", "delhi", "2030-01-28"]], {})
    assert parse("CCU-DEL 28 Jan", TODAY)[1][0][:2] == ["ccu", "del"]
    assert parse("Port-au-Prince to New York 28 Jan", TODAY)[1][0][0] == "port-au-prince"


def test_wdf1_prefill_and_keywords(monkeypatch):
    from lambda_utils import flight_journey as j
    lookup = Mock(return_value=([{"id": "CCU"}], [{"id": "DEL"}]))
    monkeypatch.setattr(j, "airports", lookup)
    state = j._continue_trip({"entry": "itinerary", "query": "KOLKATA-DEHII 28 JAN"}, "owner")["data"]
    lookup.assert_called_once_with("owner", "Kolkata", "Delhi")
    assert state["departure"].endswith("-01-28") and state["src"] == "CCU" and state["dst"] == "DEL"
    for keyword in ("Flights!", "SEARCH   FLIGHTS", "✈️ Flight fares", "FLIGTH", "Find flights", "air", "AIR TICKETS", "हवाई टिकट", "ফ্লাইট"):
        assert flight.is_launch({"type": "text", "text": {"body": keyword}})
    for other in ("late flight", "cancel flight", "flight status", "flights delayed", "air quality", "air pollution", "air conditioning"):
        assert not flight.is_launch({"type": "text", "text": {"body": other}})


def test_wdf1_period_minima_across_pages():
    assert [flight._period(h) for h in (4, 5, 11, 12, 16, 17, 20, 21)] == [
        "Night", "Morning", "Morning", "Afternoon", "Afternoon", "Evening", "Evening", "Night"]
    db = Mock()
    offers = []
    for h, price in [(7, 6000), (12, 4500), (18, 5000), (8, 4000), (22, 7000)]:
        offer = _offer(price)
        offer["bounds"][0]["flights"][0]["departs_at"] = f"2030-01-02T{h:02d}:00:00+05:30"
        offers.append(offer)
    flight._results(flight.clean(BASE, TODAY), "test", _client(offers), db)
    first, more = db.Table.return_value.put_item.call_args.kwargs["Item"]["pages"]
    for line in ("Morning · ₹4,000 (#1)", "Afternoon · ₹4,500 (#2)",
                 "Evening · ₹5,000 (#3)", "Night · ₹7,000 (#5)"):
        assert line in first
    assert "_Night_" in more and "Lowest total" not in more
    assert max(len(first), len(more)) <= 1024
    offers[-1]["fare"]["currency"] = "USD"
    flight._results(flight.clean(BASE, TODAY), "test", _client(offers), db)
    assert all("Lowest total" not in page and "Cheapest" not in page
               for page in db.Table.return_value.put_item.call_args.kwargs["Item"]["pages"])


@pytest.mark.parametrize("description,lap,seated,total,infant", [
    ("1 infant on lap", "1", "0", 43073, "Lap infant ₹6,657"),
    ("1 baby with a seat", "0", "1", 54624, "Seated infant ₹18,208"),
])
def test_family_prefill_validation_and_fares(monkeypatch, description, lap, seated, total, infant):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "verify_launch", lambda *_: "owner")
    monkeypatch.setattr(j.boto3, "resource", Mock())
    monkeypatch.setattr(j, "airports", lambda *_: ([{"id": "CCU"}], [{"id": "DEL"}]))
    monkeypatch.setattr(j, "_summary", lambda *_: "CCU to DEL")
    query = f"Kolkata-Dehii 2 Jan return 4 Jan, 1 adult, 1 child, {description}"
    state = j._continue_trip(dict(entry="itinerary", query=query), "owner")["data"]
    assert (state["infants"], state["infant_seats"]) == (lap, seated)
    people = j._leg("ITINERARY", "Return", [], dict(state, q_from="Kolkata", q_to="Delhi"), "owner")["data"]
    both = dict(people, single_review=True, infants="1", infant_seats="1")
    retry = j.route("data_exchange", "TRAVELLERS", both, "test")
    assert retry["screen"] == "TRAVELLERS" and "Count each infant once" in retry["data"]["notice"]
    assert retry["data"]["infants"] == retry["data"]["infant_seats"] == "1"
    review = j.route("data_exchange", "TRAVELLERS", dict(people, single_review=True), "test")
    assert review["screen"] == "REVIEW"
    form = flight.clean(j.unpack(review["data"]["request"]))
    offer = _offer(total)
    offer["bounds"] *= 2
    offer["fare"]["per_person"] = dict(adults=18208, children=18208, infants=6657, infant_seats=18208)
    client = _client([offer])
    body = flight._results(form, "test", client)["interactive"]["body"]["text"]
    params = json.loads(client.invoke.call_args.kwargs["Payload"])["queryStringParameters"]
    assert (params["infants"], params["infants_with_seat"]) == (lap, seated)
    assert "Adult ₹18,208 · Child ₹18,208" in body and infant in body and len(body) <= 1024
    offer["fare"]["per_person"]["children"] = 1
    for prices in (offer["fare"]["per_person"], {}):
        offer["fare"]["per_person"] = prices
        fallback = flight._results(form, "test", _client([offer]))["interactive"]["body"]["text"]
        assert f"INR {total:,}" in fallback and "Adult ₹" not in fallback
        assert "unavailable" not in fallback and "breakdown" not in fallback


def test_whatsapp_fare_conditions_by_direction():
    form = flight.clean(BASE, TODAY)
    item = _offer()
    item["bounds"][0]["terms"] = "Checked baggage: 15 kg · No refund before departure"
    item["bounds"].append(dict(item["bounds"][0]))
    text = flight._option(item, 2, form)[1]
    assert text.count("Checked baggage") == text.count("No refund before departure") == 1
    item["bounds"][1]["terms"] = "Checked baggage: 23 kg"
    text = flight._option(item, 2, form)[1]
    assert text.index("15 kg") < text.rindex("AI 101") < text.index("23 kg")
    item["bounds"] *= 3
    assert len(flight._option(item, 6, form)[1]) < 750


@pytest.mark.parametrize("text", ["elhi kolkat tomoorw", "delhi kolkat tomoorw",
                                  "delhi se kolkata kal", "दिल्ली से कोलकाता कल",
                                  "দিল্লি থেকে কলকাতা কাল", "tomorrow Delhi/Kolkata"])
def test_interpreted_trip(text, monkeypatch):
    from lambda_utils import flight_journey as j
    monkeypatch.setattr(j, "airports", lambda *_: ([{"id": "DEL"}], [{"id": "CCU"}]))
    data = j._continue_trip(dict(entry="itinerary", query=text), "owner")["data"]
    day = j.flight.datetime.now(j.INDIA).date() + timedelta(days=1)
    assert (data["src"], data["dst"], data["departure"]) == ("DEL", "CCU", day.isoformat())
    assert not data["notice"]
    assert data["summary"] == "Your trip · Delhi → Kolkata · " + day.strftime("%d %b %Y")


def test_intent_safe_direction():
    from lambda_utils import flight_description as d
    assert d.resolve("mubmai chnnai tomorrw", TODAY)["legs"][0][:2] == ["mumbai", "chennai"]
    assert d.normalise_city("ELH") == "elh"
    assert d._repair("bali", {"balo", "bala"}) == "bali"
    q = "heading to kolkata from delhi tomorrow morning indigo under 5k"
    choose = Mock(return_value="UNKNOWN")
    result = d.resolve(q, TODAY, choose)
    choose.assert_not_called()
    assert result["legs"][0][:2] == ["delhi", "kolkata"]
    assert d.prepare(result["plan"], TODAY)[1] == {"airlines": ["6E"], "times": ["morning"], "maxPrice": 5000}
    assert result["assisted"] is False
    # Unrecognised phrasing remains a masked direction-only fallback.
    q = "leaving delhi for kolkata tomorrow"
    choose = Mock(return_value="AB")
    assert d.resolve(q, TODAY, choose)["legs"][0][:2] == ["delhi", "kolkata"]
    choose.assert_called_once_with("leaving A for B DATE")
    for guess in ("UNKNOWN", "DEL"):
        with pytest.raises(ValueError):
            d.resolve(q, TODAY, lambda _: guess)


@pytest.mark.parametrize("prefix", ["book flights from", "please find a flight from"])
def test_flight_prefix_and_next_week(prefix):
    from lambda_utils.flight_description import resolve
    result = resolve(prefix + " delhi to mumbai next week", date(2026, 12, 19))
    assert result["legs"] == [["delhi", "mumbai", "2026-12-21"]]


@pytest.mark.parametrize("phrase,day", [
    ("this Friday", "2026-12-25"), ("coming Fri", "2026-12-25"), ("upcoming Friday", "2026-12-25"),
    ("on sat", "2026-12-19"), ("Saturday", "2026-12-19"), ("next Saturday", "2026-12-26"),
])
def test_weekday_modifiers(phrase, day):
    from lambda_utils.flight_description import resolve
    today = date(2026, 12, 19)
    for text in ("Delhi to Mumbai " + phrase, phrase + " Delhi to Mumbai"):
        assert resolve(text, today)["legs"] == [["delhi", "mumbai", day]]
    assert resolve("SAT to DEL tomorrow", today)["legs"][0][0] == "sat"


def test_wdf_airport_cache_is_public_bounded_and_charges_each_hit(monkeypatch):
    import hashlib
    from lambda_utils import flight_journey as j
    client, db = Mock(), Mock()
    monkeypatch.setattr(j, "_airport_client", lambda service: db)
    monkeypatch.setattr(j.time, "time", lambda: 1200)
    monkeypatch.setattr(j, "_AIRPORT_NAMES", {})
    db.get_item.return_value = {}
    places = [{"iataCode": code, "cityName": "London", "private": "never store"}
              for code in ("LHR", "LGW")]
    def respond(**kwargs):
        return {"Payload": io.BytesIO(json.dumps(
            {"statusCode": 200, "body": json.dumps({"places": places})}).encode())}
    client.invoke.side_effect = respond
    first = j._lookup(client, "a"*64, "London")
    assert [row["id"] for row in first] == ["LHR", "LGW"]
    item = db.put_item.call_args.kwargs["Item"]
    assert item["lastUpdatedAt"]["N"] == str(1200 + 86400)
    assert "never store" not in str(item) and "a"*64 not in str(item)
    assert "London" not in item["id"]["S"]
    db.get_item.return_value = {"Item": item}
    j._AIRPORT_NAMES.clear()
    for sender in ("b"*64, "c"*64):
        assert j._lookup(client, sender, "LONDON") == first
        charge = db.update_item.call_args.kwargs
        visitor = hashlib.sha256(("wa-" + sender).encode()).hexdigest()[:32]
        assert charge["Key"]["id"]["S"] == f"wa-places:ipmin:{visitor}:20"
        assert charge["ExpressionAttributeValues"][":limit"]["N"] == "24"
        assert "messageCount < :limit" in charge["ConditionExpression"]
    assert j._AIRPORT_NAMES["LHR"] == "London"
    assert client.invoke.call_count == 1 and db.update_item.call_count == 2
    db.update_item.side_effect = RuntimeError("counter blocked")
    with pytest.raises(RuntimeError):
        j._lookup(client, "b"*64, "London")
    assert client.invoke.call_count == 1
    item["lastUpdatedAt"]["N"] = "1200"
    assert j._lookup(client, "a"*64, "London") == first
    assert client.invoke.call_count == 2
    db.get_item.side_effect = RuntimeError("unavailable")
    db.put_item.side_effect = RuntimeError("unavailable")
    assert j._lookup(client, "a"*64, "London") == first
    assert client.invoke.call_count == 3


def test_wdf_airport_cache_skips_empty_failures_and_free_text(monkeypatch):
    from lambda_utils import flight_journey as j
    client, db = Mock(), Mock()
    monkeypatch.setattr(j, "_airport_client", lambda service: db)
    db.get_item.return_value = {}
    def reply(status):
        return {"Payload": io.BytesIO(json.dumps(
            {"statusCode": status, "body": '{"places":[]}'}).encode())}
    client.invoke.side_effect = [reply(200), reply(200), reply(429)]
    assert not j._lookup(client, "a"*64, "unknown city")
    db.get_item.assert_not_called()
    assert not j._lookup(client, "a"*64, "DEL")
    with pytest.raises(ValueError):
        j._lookup(client, "a"*64, "DEL")
    db.put_item.assert_not_called()
    db.update_item.assert_not_called()


@pytest.mark.parametrize("query,origin,destination,day,people", [
    ("mujhe kal delhi se kolkata jana hai 2 adults","delhi","kolkata","2026-12-22",{"adults":"2"}),
    ("दिल्ली से कोलकाता कल २ वयस्क","delhi","kolkata","2026-12-22",{"adults":"2"}),
    ("কলকাতা থেকে দিল্লি আগামীকাল ২ জন প্রাপ্তবয়স্ক","kolkata","delhi","2026-12-22",{"adults":"2"}),
    ("mumbai se delhi 24 jan 2 adults 1 baccha","mumbai","delhi","2027-01-24",{"adults":"2","children":"1"}),
    ("दिल्ली से मुंबई 28 जनवरी दो वयस्क","delhi","mumbai","2027-01-28",{"adults":"2"}),
])
def test_local_language_flight_description(query, origin, destination, day, people):
    from lambda_utils.flight_description import resolve
    result = resolve(query, date(2026,12,21))
    assert result["legs"] == [[origin,destination,day]] and result["pax"] == people
    assert result["assisted"] is False


@pytest.mark.parametrize('query,origin,destination', [
    ("मुंबईहून दिल्लीला उद्या २ प्रौढ", "mumbai", "delhi"),
    ("અમદાવાદ થી Mumbai આવતીકાલે ૨ adults", "ahmedabad", "mumbai"),
    ("ਦਿੱਲੀ ਤੋਂ ਮੁੰਬਈ ਭਲਕੇ ੨ ਬਾਲਗ", "delhi", "mumbai"),
    ("சென்னையிலிருந்து மும்பைக்கு நாளை 2 adults", "chennai", "mumbai"),
    ("హైదరాబాద్ నుంచి Delhi రేపు ౨ పెద్దలు", "hyderabad", "delhi"),
    ("ಬೆಂಗಳೂರಿನಿಂದ ದೆಹಲಿಗೆ ನಾಳೆ ೨ ವಯಸ್ಕರು", "bengaluru", "delhi"),
    ("കൊച്ചി നിന്ന് Mumbai നാളെ 2 മുതിർന്നവർ", "kochi", "mumbai"),
    ("ଭୁବନେଶ୍ୱର ରୁ Delhi ଆସନ୍ତାକାଲି ୨ ବୟସ୍କ", "bhubaneswar", "delhi"),
    ("গুৱাহাটী পৰা Kolkata কাইলৈ ২ adults", "guwahati", "kolkata"),
    ("دہلی سے ممبئی 22 Dec ۲ بالغ", "delhi", "mumbai"),
    ("Delhi se Mumbai kal do adults", "delhi", "mumbai"),
])
def test_f009_additional_indian_language_description(query, origin, destination):
    from lambda_utils.flight_description import resolve
    result = resolve(query, date(2026, 12, 21))
    assert result['legs'] == [[origin, destination, '2026-12-22']]
    assert result['pax'] == {'adults': '2'}
    assert result['assisted'] is False


def test_f009_multilingual_infant_and_privacy():
    from lambda_utils.flight_description import baby_question, safe_prompt
    assert baby_question('मुंबई से दिल्ली 22 dec 1 शिशु')
    assert safe_prompt('heading to kolkata from delhi 1234567890', date(2026, 12, 21)) is None
    assert safe_prompt('heading to kolkata from delhi tomorrow morning', date(2026, 12, 21))[0] == 'heading to A from B DATE'


def test_f009_workspace_routing_readback_matches_gate():
    row = dict(flight.CONTRACT, flowId=flight.FLOW_ID, status="PUBLISHED", metaStatus="PUBLISHED")
    db = Mock()
    config = dict(enabled=False, delivery="whatsapp_results", audience="all", keywords=["flight"])
    def read(Key, **kwargs):
        return {"Item": row if "flowId" in Key else {"configValue": {"flight_search": config}}}
    db.Table.return_value.get_item.side_effect = read
    sender = "15550101234"
    status = flight.routing_controls(row, config)
    assert status["state"] == "paused" and status["reason"] == "runtime_disabled"
    assert not flight._published_enabled(db, sender)
    assert status["configuredKeywords"] == ["flight"]
    assert "flight search" in status["matchedKeywords"] and "air" in status["matchedKeywords"]
    config.update(enabled=True, audience="test")
    assert flight.routing_controls(row, config)["reason"] == "test_sender_not_configured"
    assert not flight._published_enabled(db, sender)
    config["testSenderSha256"] = flight.hashlib.sha256(sender.encode()).hexdigest()
    status = flight.routing_controls(row, config)
    assert status["state"] == "test_only"
    assert "testSenderSha256" not in status and config["testSenderSha256"] not in json.dumps(status)
    assert flight._published_enabled(db, sender)
    assert not flight._published_enabled(db, "15550101235")
    config["audience"] = "all"
    assert flight.routing_controls(row, config)["state"] == "public"
    assert flight._published_enabled(db, sender)
    row["metaStatus"] = "DEPRECATED"
    assert flight.routing_controls(row, config)["state"] == "paused"
    assert not flight._published_enabled(db, sender)


@pytest.mark.parametrize("query", [
    "heading to Kolkata from Delhi tomorrow 2 adults",
    "going to Kolkata from Delhi tomorrow 2 adults",
    "I want to fly from Delhi to Kolkata tomorrow 2 adults",
    "to Kolkata from Delhi tomorrow 2 adults",
])
def test_f009_conversational_explicit_direction(query):
    from lambda_utils.flight_description import resolve
    result = resolve(query, date(2026, 12, 21))
    assert result["legs"] == [["delhi", "kolkata", "2026-12-22"]]
    assert result["pax"] == {"adults": "2"}
    assert result["assisted"] is False


def test_f009_acknowledged_reply_is_mirrored_without_tokens(monkeypatch):
    import importlib.util
    import time
    from unittest.mock import patch
    path = ROOT / "amplify/functions/messaging/inbound-whatsapp-handler"
    monkeypatch.syspath_prepend(str(path))
    for key in list(sys.modules):
        if key == "modules" or key.startswith("modules."):
            monkeypatch.delitem(sys.modules, key)
    spec = importlib.util.spec_from_file_location("f009_outbound", path / "handler.py")
    handler = importlib.util.module_from_spec(spec)
    with patch("boto3.resource"), patch("boto3.client"), patch("urllib.request.urlopen"):
        spec.loader.exec_module(handler)
        message = {"id": "wamid.input", "from": "15550101234", "timestamp": int(time.time())}
        reply = {"type": "interactive", "interactive": {"body": {"text": "Flight results"},
                 "action": {"parameters": {"flow_token": "never-store-token"}}}}
        handler.flight_search_response = Mock()
        handler.flight_search_response.session_reply.return_value = reply
        handler.MetaGraphClient = Mock()
        handler.MetaGraphClient.return_value.graph_api.return_value = {"messages": [{"id": "wamid.output"}]}
        handler.put_message = Mock(return_value="wamid.output")
        handler._flight_session_reply(message, {}, contact_id="owner", submission_id="WD-FLT-12345678")
        row = handler.put_message.call_args.kwargs
        assert row["content"] == "Flight results" and row["contact_id"] == "owner"
        assert row["status"] == "sent" and row["whatsapp_message_id"] == "wamid.output"
        assert row["flowSubmissionId"] == "WD-FLT-12345678"
        assert "never-store-token" not in str(row)
        handler.MetaGraphClient.return_value.graph_api.assert_called_once()
        handler.put_message.reset_mock()
        handler.MetaGraphClient.return_value.graph_api.return_value = {}
        handler._flight_session_reply(message, {}, contact_id="owner")
        handler.put_message.assert_not_called()
        handler.MetaGraphClient.return_value.graph_api.reset_mock()
        handler.flight_search_response.session_reply.return_value = None
        handler._flight_session_reply(message, {}, contact_id="owner")
        handler.MetaGraphClient.return_value.graph_api.assert_not_called()


def test_f009_search_reference_echo_and_no_false_confirmation():
    import uuid
    form = flight.clean(BASE, TODAY)
    search_id = str(uuid.uuid5(uuid.NAMESPACE_URL, "synthetic-request"))
    form["flightSearchId"] = search_id
    client = Mock()
    def reply(reference, offers):
        client.invoke.return_value = {"Payload": io.BytesIO(json.dumps({"statusCode": 200,
            "body": json.dumps({"tflId": reference, "results": offers})}).encode())}
        return flight._results(form, "15550101234", client, Mock())["interactive"]["body"]["text"]
    text = reply(search_id, [_offer()])
    assert search_id in text and len(text) <= 1024
    params = json.loads(client.invoke.call_args.kwargs["Payload"])["queryStringParameters"]
    assert params["tfl_id"] == search_id
    assert search_id in reply(search_id, [])
    assert search_id not in reply(str(uuid.uuid4()), [_offer()])
    assert not flight._search_reference("not-a-uuid")


def test_linked_checkout_owner_only_from_verified_contact(monkeypatch):
    import uuid
    table = Mock()
    monkeypatch.setattr(flight.flow_completion, "_table", lambda: table)
    owner = str(uuid.uuid4())
    public = str(uuid.uuid4())
    sender = "15550101234"
    form = flight.clean(dict(BASE, _verifiedCheckoutOwner=public), TODAY)
    flight.save(form, {"contactId": "owner", "checkoutCustomerId": owner,
                      "customerUuid": public, "phone": "+" + sender}, sender, "name", "wamid.linked", "request")
    assert form["_verifiedCheckoutOwner"] == owner
    assert "_verifiedCheckoutOwner" not in table.put_item.call_args.kwargs["Item"]["formData"]
    client = _client([_offer()])
    flight._results(form, sender, client)
    payload = json.loads(client.invoke.call_args.kwargs["Payload"])
    assert payload["f009CheckoutOwner"] == owner and public not in json.dumps(payload)
    flight.save(form, {"contactId": "owner", "checkoutCustomerId": owner,
                      "phone": "+15550101235"}, sender, "name", "wamid.other", "request")
    assert "_verifiedCheckoutOwner" not in form
