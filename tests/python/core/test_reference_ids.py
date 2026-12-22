"""Shared reference IDs: random for new records, repeatable for retries of one action."""
import importlib.util
import pathlib
import pytest
path = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/shared/lambda_utils/ecommerce/reference_ids.py"
spec = importlib.util.spec_from_file_location("reference_ids_contract", path)
ids = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ids)
def test_new_references_are_valid_and_unique():
    a, b = ids.new_reference(), ids.new_reference()
    assert a != b and ids.valid_uuid(a) and ids.valid_uuid(b)
def test_derived_reference_is_repeatable_and_scoped():
    parent = ids.new_reference()
    assert ids.derived_reference(parent, "booking", 0, "x") == ids.derived_reference(parent, "booking", 0, "x")
    assert ids.derived_reference(parent, "booking", 0, "x") != ids.derived_reference(parent, "booking", 1, "x")
    with pytest.raises(ValueError):
        ids.derived_reference("not-a-uuid", "booking")
def test_valid_uuid_rejects_non_canonical():
    assert not ids.valid_uuid("ABCDEF00-0000-4000-8000-000000000000") and not ids.valid_uuid(None)
