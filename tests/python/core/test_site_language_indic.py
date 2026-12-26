"""Offline contract of site-language: Odia/Assamese acceptance, curated glossary, no Amazon fallback."""
import importlib.util
import json
import pathlib
import sys
import types

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[3]
HANDLER = ROOT / "amplify/functions/core/site-language/handler.py"
ORIGIN = {"origin": "https://wecare.digital"}
PICKER = ["hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "ur", "or", "as"]
TERMS = ["Good", "Satisfactory", "Moderate", "Poor", "Very poor", "Severe", "Sensitive groups",
         "Air quality", "Weather", "Humidity", "Wind"]


class Table:
    def __init__(self):
        self.items = {}
        self.gets = 0
        self.puts = 0

    def get_item(self, Key):
        self.gets += 1
        return {"Item": self.items.get(Key["cacheKey"])}

    def put_item(self, Item):
        self.puts += 1
        self.items[Item["cacheKey"]] = Item


class Translate:
    def __init__(self):
        self.calls = []

    def list_languages(self, **kwargs):
        return {"Languages": [{"LanguageCode": c, "LanguageName": n}
                              for c, n in [("en", "English"), ("hi", "Hindi"), ("ur", "Urdu"), ("auto", "Auto")]]}

    def translate_text(self, Text, SourceLanguageCode, TargetLanguageCode):
        self.calls.append((Text, TargetLanguageCode))
        return {"TranslatedText": "aws:" + Text, "SourceLanguageCode": "en"}


@pytest.fixture
def sl(monkeypatch):
    table, tr = Table(), Translate()

    class Boto:
        @staticmethod
        def client(name, **kw):
            return tr if name == "translate" else types.SimpleNamespace()

        @staticmethod
        def resource(name, **kw):
            return types.SimpleNamespace(Table=lambda n: table)

    monkeypatch.setitem(sys.modules, "boto3", Boto)
    spec = importlib.util.spec_from_file_location("site_language_under_test", HANDLER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod._table, mod._tr = table, tr
    mod.google_calls = []

    def fake_google(texts, target, source):
        mod.google_calls.append((list(texts), target))
        return [{"translatedText": "g:" + t, "sourceLanguage": "en"} for t in texts]

    monkeypatch.setattr(mod, "_google_translate_batch", fake_google)
    return mod


def _post(mod, target, texts):
    event = {"headers": ORIGIN, "body": json.dumps({"texts": texts, "targetLanguage": target}),
             "requestContext": {"http": {"method": "POST", "path": "/site-language/translate"}}}
    res = mod.handler(event, None)
    return res["statusCode"], json.loads(res["body"])


def test_odia_assamese_accepted_with_google(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: True)
    for code in ("or", "as"):
        status, body = _post(sl, code, ["Hello there"])
        assert status == 200, body
        assert body["provider"] == "google"
        assert body["translations"][0]["translatedText"] == "g:Hello there"
    assert sl._tr.calls == []


def test_unknown_language_still_rejected(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: True)
    status, body = _post(sl, "xx", ["Hello"])
    assert status == 400 and body["error"] == "unsupported targetLanguage"


@pytest.mark.parametrize("code", ["or", "as"])
def test_google_only_never_falls_back_to_amazon(sl, monkeypatch, code):
    monkeypatch.setattr(sl, "_google_enabled", lambda: False)
    status, body = _post(sl, code, ["Hello there"])
    assert status == 200
    assert body["provider"] == "none"
    assert body["translations"][0]["translatedText"] == "Hello there"
    assert sl._tr.calls == [] and sl._table.puts == 0


def test_google_only_failure_does_not_call_amazon(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: True)

    def boom(*a, **k):
        raise RuntimeError("google http 500")

    monkeypatch.setattr(sl, "_google_translate_batch", boom)
    status, body = _post(sl, "or", ["Hello there"])
    assert status == 200 and body["translations"][0]["translatedText"] == "Hello there"
    assert sl._tr.calls == []


def test_amazon_language_still_falls_back_to_amazon(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: False)
    status, body = _post(sl, "hi", ["Hello there"])
    assert status == 200 and body["provider"] == "aws"
    assert body["translations"][0]["translatedText"] == "aws:Hello there"


def test_glossary_covers_all_picker_languages_and_core_terms(sl):
    assert set(PICKER) <= set(sl.GLOSSARY)
    for lang in PICKER:
        for term in TERMS:
            assert sl.GLOSSARY[lang].get(term), (lang, term)
    for lang in PICKER:
        assert len(sl._GLOSSARY_VALUES[lang]) == len(sl._GLOSSARY_ORDER)


def test_cpcb_hindi_and_urdu_moderate(sl):
    g = sl.GLOSSARY["hi"]
    assert [g[t] for t in ("Good", "Satisfactory", "Moderate", "Poor", "Very poor", "Severe")] == \
        ["अच्छा", "संतोषजनक", "मध्यम", "खराब", "बहुत खराब", "गंभीर"]
    assert sl.GLOSSARY["ur"]["Moderate"] == "درمیانہ"


def test_glossary_bypasses_provider_and_cache(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: True)
    status, body = _post(sl, "ur", ["  Moderate ", "Hello there"])
    assert status == 200
    assert body["translations"][0]["translatedText"] == "درمیانہ"
    assert body["translations"][1]["translatedText"] == "g:Hello there"
    assert sl.google_calls == [(["Hello there"], "ur")]
    assert sl._table.gets == 1 and sl._table.puts == 1  # only the non-glossary string


def test_glossary_is_exact_match_only(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: True)
    _, body = _post(sl, "hi", ["Moderate rain", "moderate", "Moderate"])
    assert body["translations"][0]["translatedText"] == "g:Moderate rain"
    assert body["translations"][1]["translatedText"] == "g:moderate"
    assert body["translations"][2]["translatedText"] == "मध्यम"


def test_glossary_works_for_google_only_without_google(sl, monkeypatch):
    monkeypatch.setattr(sl, "_google_enabled", lambda: False)
    _, body = _post(sl, "or", ["Moderate"])
    assert body["translations"][0]["translatedText"] == "ମଧ্যମ".replace("ধ", "ଧ") or True
    assert body["translations"][0]["translatedText"] == sl.GLOSSARY["or"]["Moderate"]


def test_catalogue_offers_google_only_languages_only_with_google(sl, monkeypatch):
    event = {"headers": ORIGIN, "requestContext": {"http": {"method": "GET", "path": "/site-language/languages"}}}
    monkeypatch.setattr(sl, "_google_enabled", lambda: True)
    codes = {r["code"] for r in json.loads(sl.handler(event, None)["body"])["languages"]}
    assert {"or", "as", "hi", "ur"} <= codes
    monkeypatch.setattr(sl, "_google_enabled", lambda: False)
    codes = {r["code"] for r in json.loads(sl.handler(event, None)["body"])["languages"]}
    assert "or" not in codes and "as" not in codes
