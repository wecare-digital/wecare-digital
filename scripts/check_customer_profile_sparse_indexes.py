#!/usr/bin/env python3
"""Provider-free regression of the real profile creation write.

The production ContactsTable has sparse phone/email/bsuid indexes. DynamoDB
rejects an empty string for an index key (even when normal strings can be empty).
Execute the actual upsert function against a table enforcing that constraint.
No credentials, network, customer records, or payment operations are used.
"""
import ast
from pathlib import Path
import time
from types import SimpleNamespace
from typing import Any, Dict, Optional
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify/functions/auth/customer-profile/handler.py"

class SparseIndexTable:
    def __init__(self):
        self.rows = {}
    def put_item(self, *, Item, ConditionExpression):
        for key in ("phone", "email", "bsuid"):
            if key in Item and (not isinstance(Item[key], str) or not Item[key]):
                raise ValueError("Invalid sparse index key: " + key)
        assert ConditionExpression == "attribute_not_exists(id)"
        assert Item["id"] not in self.rows
        self.rows[Item["id"]] = dict(Item)
    def update_item(self, **kwargs):
        raise AssertionError("Unexpected update in new contact test")

class IdentityClaims:
    TABLE_NAME = "fixture-claims"
    class IdentityClaimConflict(Exception):
        pass
    def __init__(self):
        self.calls = []
    def claim_identities(self, table, **kwargs):
        assert table is self
        self.calls.append(kwargs)

class ProfileSparseIndexes(unittest.TestCase):
    def setUp(self):
        self.contacts = SparseIndexTable()
        self.claims = IdentityClaims()
        scope = dict(Any=Any, Dict=Dict, Optional=Optional, uuid=uuid, time=time,
                     CONTACTS_TABLE="fixture-contacts", CUSTOMER_TAG="Customer",
                     identity_claims=self.claims,
                     _active_match=lambda *args: None,
                     _table=lambda name: self.contacts if name == "fixture-contacts" else self.claims,
                     contact_key=SimpleNamespace(contact_item_keys=lambda cid: {"id": cid}),
                     subscriber_id=SimpleNamespace(new_contact_fields=lambda **kw: {}),
                     customer_uuid=SimpleNamespace(ATTRIBUTE="customerUuid", new_customer_uuid=lambda: "synthetic-uuid"),
                     contact_address=SimpleNamespace(ATTRIBUTE="checkoutDeliveryAddress", UPDATED_ATTRIBUTE="checkoutAddressUpdatedAt"))
        parsed = ast.parse(SOURCE.read_text())
        nodes = [node for node in parsed.body if isinstance(node, ast.FunctionDef) and node.name == "_upsert_contact"]
        self.assertEqual(len(nodes), 1)
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), "exec"), scope)
        self.upsert = scope["_upsert_contact"]
    def create(self, **kwargs):
        result = self.upsert(customer_id="synthetic-owner", phone="+919000000000", **kwargs)
        self.assertTrue(result["created"])
        row = self.contacts.rows[result["contactId"]]
        self.assertEqual(row["checkoutCustomerId"], "synthetic-owner")
        self.assertEqual(row["phone"], "+919000000000")
        self.assertFalse(row["optInWhatsApp"])
        self.assertFalse(row["optInEmail"])
        self.assertNotIn("emailVerifiedAt", row)
        self.assertEqual(len(self.claims.calls), 1)
        self.assertEqual(self.claims.calls[0]["contact_id"], row["id"])
        return row
    def test_whatsapp_only_bootstrap(self):
        row = self.create()
        self.assertNotIn("email", row)
        self.assertEqual(self.claims.calls[0]["email"], "")
    def test_details_without_optional_email(self):
        row = self.create(full_name="Synthetic QA", profile_username="fixture",
                          profile_username_supplied=True, company_name="QA",
                          designation="Tester", address={"addressLine1": "Synthetic address"})
        self.assertNotIn("email", row)
        self.assertEqual(row["name"], "Synthetic QA")
        self.assertEqual(row["checkoutDeliveryAddress"], {"addressLine1": "Synthetic address"})
    def test_optional_email_is_indexed_without_implying_verification(self):
        row = self.create(full_name="Synthetic QA", email="qa@example.invalid")
        self.assertEqual(row["email"], "qa@example.invalid")
        self.assertEqual(self.claims.calls[0]["email"], row["email"])

if __name__ == "__main__":
    unittest.main(verbosity=2)
