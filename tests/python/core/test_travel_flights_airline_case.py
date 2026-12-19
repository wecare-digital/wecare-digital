import importlib.util, os, sys, types
sys.modules.setdefault("boto3", types.SimpleNamespace(client=lambda *a, **k: None))
_spec = importlib.util.spec_from_file_location("tf_case", os.path.join(os.path.dirname(__file__), "..", "..", "..", "amplify", "functions", "core", "travel-flights", "handler.py"))
h = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(h)

def test_acronyms_keep_capitals():
    assert h._display_airline("ITA AIRWAYS") == "ITA Airways"
    assert h._display_airline("TAP PORTUGAL") == "TAP Portugal"
    assert h._display_airline("KLM ROYAL DUTCH AIRLINES") == "KLM Royal Dutch Airlines"

def test_plain_names_title_case():
    assert h._display_airline("AIR INDIA") == "Air India"
    assert h._display_airline("SAUDI ARABIAN AIRLINES") == "Saudi Arabian Airlines"
    assert h._display_airline("AIR INDIA EXPRESS") == "Air India Express"

def test_hyphen_and_digits():
    assert h._display_airline("AIR-INDIA") == "Air-India"
    assert h._display_airline("FLY 365") == "Fly 365"
