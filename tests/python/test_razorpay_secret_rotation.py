"""Offline tests: credential mode checks must precede provider calls and writes."""
import json
from unittest.mock import Mock

import pytest

from scripts import update_razorpay_secret as rotation


TEST_KEY = "rzp_" + "test_" + "fixture"
LIVE_KEY = "rzp_" + "live_" + "fixture"


def prompt(monkeypatch, *values):
    answers = iter(values)
    monkeypatch.setattr(rotation.getpass, "getpass", lambda _prompt: next(answers))


def no_call(*_args, **_kwargs):
    pytest.fail("Unexpected AWS or provider call")


def test_validate_test_never_constructs_aws_client(monkeypatch):
    monkeypatch.setattr(rotation.sys, "argv", ["rotation", "validate-test"])
    monkeypatch.setattr(rotation.boto3, "client", no_call)
    prompt(monkeypatch, TEST_KEY, TEST_KEY, "fixture", "fixture")
    validate = Mock(return_value=True)
    monkeypatch.setattr(rotation, "validate_credentials", validate)
    assert rotation.main() == 0
    validate.assert_called_once_with(TEST_KEY, "fixture")


def test_validate_test_rejects_live_key_before_provider_or_aws(monkeypatch):
    monkeypatch.setattr(rotation.sys, "argv", ["rotation", "validate-test"])
    monkeypatch.setattr(rotation.boto3, "client", no_call)
    monkeypatch.setattr(rotation, "validate_credentials", no_call)
    prompt(monkeypatch, LIVE_KEY, LIVE_KEY)
    with pytest.raises(SystemExit):
        rotation.main()


def test_validate_test_refuses_deprecation(monkeypatch):
    monkeypatch.setattr(rotation.sys, "argv", ["rotation", "validate-test", "--deprecate-previous"])
    monkeypatch.setattr(rotation.boto3, "client", no_call)
    monkeypatch.setattr(rotation, "validate_credentials", no_call)
    with pytest.raises(SystemExit):
        rotation.main()


@pytest.mark.parametrize("override_prompt", [False, True])
def test_production_secret_refuses_test_key(monkeypatch, override_prompt):
    monkeypatch.setattr(rotation.sys, "argv", ["rotation", "api"])
    sm = Mock()
    sm.get_secret_value.return_value = {"SecretString": "{}", "VersionId": "old"}
    monkeypatch.setattr(rotation.boto3, "client", lambda *_a, **_k: sm)
    monkeypatch.setattr(rotation, "validate_credentials", no_call)
    if override_prompt:
        monkeypatch.setattr(rotation, "ask", lambda *_a, **_k: TEST_KEY)
    else:
        prompt(monkeypatch, TEST_KEY, TEST_KEY)
    with pytest.raises(SystemExit):
        rotation.main()
    sm.put_secret_value.assert_not_called()


@pytest.mark.parametrize("valid", [False, True])
def test_live_rotation_requires_authentication_and_preserves_fields(monkeypatch, valid):
    monkeypatch.setattr(rotation.sys, "argv", ["rotation", "api"])
    sm = Mock()
    sm.get_secret_value.return_value = {
        "SecretString": json.dumps({"mode": "live", "account_id": "fixture-account"}),
        "VersionId": "old",
    }
    sm.put_secret_value.return_value = {"VersionId": "new", "VersionStages": ["AWSCURRENT"]}
    monkeypatch.setattr(rotation.boto3, "client", lambda *_a, **_k: sm)
    prompt(monkeypatch, LIVE_KEY, LIVE_KEY, "fixture", "fixture")
    validate = Mock(return_value=valid)
    monkeypatch.setattr(rotation, "validate_credentials", validate)
    if not valid:
        with pytest.raises(SystemExit):
            rotation.main()
        sm.put_secret_value.assert_not_called()
    else:
        assert rotation.main() == 0
        kwargs = sm.put_secret_value.call_args.kwargs
        assert kwargs["SecretId"] == rotation.API_SECRET
        saved = json.loads(kwargs["SecretString"])
        assert saved["mode"] == "live"
        assert saved["account_id"] == "fixture-account"
        assert saved["key_id"] == LIVE_KEY
    validate.assert_called_once_with(LIVE_KEY, "fixture")
