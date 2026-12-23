"""Call recording: answer XML, /plivo/recording callback, and the presigned read link.
Offline: no network, no AWS call.
"""
import importlib.util
import os
import sys
import xml.dom.minidom as minidom
from pathlib import Path

import pytest

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("AWS_REGION", "us-east-1")
ROOT = Path(__file__).resolve().parents[3] / "amplify/functions"


def _load(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


answer = _load("plivo_answer_recording", "messaging/plivo-answer/handler.py")
cdr = _load("voice_cdr_read_recording", "messaging/voice-cdr-read/handler.py")
from lambda_utils import media_paths  # noqa: E402


def test_dial_xml_records_session_with_notice_before_dial(monkeypatch):
    monkeypatch.setattr(answer, "PLIVO_RECORD_CALLS", True)
    xml = answer._dial_user_xml("agent1")
    minidom.parseString(xml)
    assert 'recordSession="true"' in xml and 'startOnDialAnswer="true"' in xml
    assert 'callbackUrl="https://wecare.digital/api/plivo/recording"' in xml
    assert xml.index("<Speak") < xml.index("<Record") < xml.index("<Dial")


def test_dial_xml_without_recording_when_disabled(monkeypatch):
    monkeypatch.setattr(answer, "PLIVO_RECORD_CALLS", False)
    xml = answer._dial_user_xml("agent1")
    assert "<Record" not in xml and "<Speak" not in xml
    minidom.parseString(xml)


def test_greeting_only_answer_is_not_recorded():
    assert "<Record" not in answer._ivr_xml("https://wecare.digital/get/o/x.wav")


@pytest.mark.parametrize("url,ok", [
    ("https://media.plivo.com/a.mp3", True),
    ("https://evil.com/a.mp3", False),
    ("http://media.plivo.com/a.mp3", False),
    ("https://plivo.com.evil.io/a.mp3", False),
    ("https://evilplivo.com/a.mp3", False),
])
def test_recording_url_must_be_plivo_https(url, ok):
    assert answer._safe_recording_url(url) is ok


def test_route_registered_and_signature_required():
    assert answer._ROUTES["/plivo/recording"] == (answer._route_recording, True)


@pytest.mark.parametrize("params", [
    {}, {"CallUUID": "a"}, {"RecordUrl": "https://media.plivo.com/a.mp3"},
    {"CallUUID": "../x", "RecordUrl": "https://media.plivo.com/a.mp3"},
    {"CallUUID": "a", "RecordUrl": "https://evil.com/a.mp3"},
    {"CallUUID": "a", "RecordUrl": "https://media.plivo.com/a.mp3", "RecordingID": "a/b"},
])
def test_recording_rejects_bad_requests(params):
    assert answer._route_recording(params, "r")["statusCode"] == 400


class _Resp:
    def __init__(self, data): self._d = data
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def read(self, n=-1): return self._d[:n] if n >= 0 else self._d


class _S3:
    def __init__(self): self.puts = []
    def put_object(self, **kw): self.puts.append(kw)


class _Table:
    def __init__(self): self.updates = []
    def update_item(self, **kw): self.updates.append(kw)


@pytest.fixture
def stores(monkeypatch):
    s3, table = _S3(), _Table()
    import boto3
    monkeypatch.setattr(boto3, "client", lambda *a, **k: s3)
    monkeypatch.setattr(answer, "_table", lambda: table)
    return s3, table


def _ok_params():
    return {"CallUUID": "uuid-1", "RecordingID": "rec-1", "RecordingDuration": "12",
            "RecordUrl": "https://media.plivo.com/a.mp3"}


def test_recording_is_stored_privately_and_linked(monkeypatch, stores):
    s3, table = stores
    import urllib.request
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: _Resp(b"mp3data"))
    out = answer._route_recording(_ok_params(), "r")
    assert out["statusCode"] == 200
    put = s3.puts[0]
    assert put["Bucket"] == media_paths.BUCKET
    assert put["Key"].startswith("secure/d/internal/voice-recordings/")
    assert put["Key"].endswith("/uuid-1-rec-1.mp3")
    assert put["Body"] == b"mp3data" and put["ContentType"] == "audio/mpeg"
    upd = table.updates[0]
    assert upd["Key"] == {"id": "plivo#uuid-1"}
    assert upd["ExpressionAttributeValues"][":k"] == put["Key"]
    assert int(upd["ExpressionAttributeValues"][":d"]) == 12


def test_download_failure_returns_503_for_retry(monkeypatch, stores):
    import urllib.request

    def boom(*a, **k): raise OSError("down")
    monkeypatch.setattr(urllib.request, "urlopen", boom)
    assert answer._route_recording(_ok_params(), "r")["statusCode"] == 503


def test_oversize_recording_refused(monkeypatch, stores):
    import urllib.request
    monkeypatch.setattr(answer, "RECORDING_MAX_BYTES", 3)
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: _Resp(b"toolarge"))
    s3, _ = stores
    assert answer._route_recording(_ok_params(), "r")["statusCode"] == 413
    assert s3.puts == []


def test_cdr_record_carries_presigned_url_only_for_recording_prefix(monkeypatch):
    class S3:
        def generate_presigned_url(self, op, Params, ExpiresIn):
            return f"https://signed/{Params['Key']}?e={ExpiresIn}"
    monkeypatch.setattr(cdr, "_s3", S3())
    key = media_paths.VOICE_RECORDINGS_PREFIX + "2026/12/u-r.mp3"
    rec = cdr._format_record({"id": "plivo#u", "recordingKey": key,
                              "recordingDurationSec": 12})
    assert rec["recordingUrl"] == f"https://signed/{key}?e=3600"
    assert rec["recordingDurationSec"] == 12.0
    assert cdr._format_record({"id": "x"})["recordingUrl"] == ""
    assert cdr._format_record({"id": "x", "recordingKey": "secure/u/other.mp3"})["recordingUrl"] == ""


def test_prefix_is_the_same_in_both_functions():
    assert cdr.RECORDING_PREFIX == media_paths.VOICE_RECORDINGS_PREFIX
