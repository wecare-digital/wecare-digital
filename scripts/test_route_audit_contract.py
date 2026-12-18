#!/usr/bin/env python3
"""Provider-free route classifier regression contracts."""
import unittest
import ast
from pathlib import Path
from typing import Dict, Any
from audit_route_auth import (
    classify, audit_exit_code, EXPECTED_PUBLIC_ROUTES, PUBLIC_ROUTE_TARGETS,
    STRONG_MARKERS,
)


def route(key, auth="NONE"):
    return {"RouteKey": key, "Target": "integrations/target",
            "AuthorizationType": auth}


def audit(key, fn, auth="NONE", live=None, source=""):
    return classify(
        [route(key, auth)],
        {"target": "arn:aws:lambda:us-east-1:123456789012:function:" + fn + ":live"},
        {fn: source}, {fn} if live is None else live, STRONG_MARKERS,
    )


class RouteAuditContract(unittest.TestCase):
    def test_callback_role_policies_are_verify_only(self):
        source = (Path(__file__).resolve().parents[1] / "scripts/migrate_lambda_scoped_role.py").read_text()
        names = ("partner_refresh_policy", "plivo_answer_policy", "callback_runtime_cases")
        nodes = [node for node in ast.parse(source).body if isinstance(node, ast.FunctionDef) and node.name in names]
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012"}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "<callback-scope>", "exec"), ns)
        base = "arn:aws:secretsmanager:us-east-1:123456789012:secret:wecare/"
        partner = ns["partner_refresh_policy"](base + "meta-system-user-token-AbCdEf")
        plivo = ns["plivo_answer_policy"](base + "plivo-answer-AbCdEf", base + "plivo/api-AbCdEf",
                                         "arn:aws:kms:us-east-1:123456789012:key/fixture")
        for fn, policy, total, allowed in (("wecare-partner-token-refresh", partner, 17, 7),
                                            ("wecare-plivo-answer", plivo, 21, 10)):
            self.assertIn(f'"{fn}": {{"verify_only": True', source)
            cases = ns["callback_runtime_cases"](fn, policy)
            self.assertEqual(len(cases), total)
            self.assertEqual(sum(row[2] for row in cases), allowed)
        self.assertEqual(partner["Statement"][2]["Resource"], base + "partners/*")
        self.assertEqual(plivo["Statement"][-1]["Condition"]["StringEquals"]["kms:EncryptionContext:SecretARN"],
                         base + "plivo/api-AbCdEf")
        with self.assertRaises(ValueError):
            ns["partner_refresh_policy"](base + "meta-system-user-token-*")

    def test_analytics_runtime_writes_private_only(self):
        source = (Path(__file__).resolve().parents[1] / "scripts/provision_whatsapp_operational_analytics.py").read_text()
        names = {"REGION", "ACCOUNT", "FUNCTION", "BUCKET", "PREFIX", "GATED_PREFIX", "SOURCE_TABLES"}
        nodes = [node for node in ast.parse(source).body
                 if (isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id in names for target in node.targets))
                 or (isinstance(node, ast.FunctionDef) and node.name == "runtime_policy")]
        ns = {}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "<analytics-private-scope>", "exec"), ns)
        writes = [row for row in ns["runtime_policy"]()["Statement"] if "s3:PutObject" in row["Action"]]
        self.assertEqual(len(writes), 1)
        self.assertEqual(writes[0]["Resource"], ["arn:aws:s3:::wecare-digital-get/secure/d/analytics/whatsapp/operational/*"])
        apply = next(node for node in ast.parse(source).body if isinstance(node, ast.FunctionDef) and node.name == "apply")
        self.assertFalse(any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "ensure_role"
                             for node in ast.walk(apply)))

    def test_seo_code_deploy_preserves_configuration_and_revision(self):
        from unittest.mock import Mock
        import base64
        import hashlib
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/deploy_seo_tools.py").read_text()
        nodes = [node for node in ast.parse(source).body
                 if (isinstance(node, ast.Assign) and any(isinstance(target, ast.Name)
                     and target.id in ("CONFIG_FIELDS", "FUNCTION_NAME", "REGION") for target in node.targets))
                 or (isinstance(node, ast.FunctionDef) and node.name in
                     ("verify_existing_deployment", "publish_live_alias", "deploy_lambda"))]
        fake = Mock()
        ns = {"boto3": Mock(client=Mock(return_value=fake)), "base64": base64, "hashlib": hashlib}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "<seo-code-release>", "exec"), ns)
        package = b"synthetic fixture"
        digest = base64.b64encode(hashlib.sha256(package).digest()).decode()
        original = {"Role": "arn:aws:iam::123456789012:role/seo-scoped-fixture",
                    "Runtime": "python3.15", "Handler": "seo_tools_handler.handler",
                    "PackageType": "Zip", "State": "Active", "LastUpdateStatus": "Successful",
                    "RevisionId": "latest-before", "CodeSha256": "old-package",
                    "Environment": {"Variables": {"COST_MODE": "FREE"}}}
        alias = {"FunctionVersion": "7", "RevisionId": "alias-before"}
        current = {**original, "CodeSha256": digest, "RevisionId": "latest-after"}
        candidate = {**current, "Version": "8"}
        fake.get_alias.return_value = alias
        fake.get_function_configuration.side_effect = [original, original, current, candidate, candidate]
        fake.update_function_code.return_value = {"RevisionId": "latest-after"}
        fake.publish_version.return_value = {"Version": "8"}
        ns["deploy_lambda"](package)
        fake.update_function_configuration.assert_not_called()
        fake.create_function.assert_not_called()
        fake.update_function_code.assert_called_once_with(
            FunctionName="wecare-seo-tools", ZipFile=package, RevisionId="latest-before")
        fake.publish_version.assert_called_once_with(
            FunctionName="wecare-seo-tools", CodeSha256=digest, RevisionId="latest-after",
            Description="SEO code release; rollback v7")
        fake.update_alias.assert_called_once_with(
            FunctionName="wecare-seo-tools", Name="live", FunctionVersion="8",
            RevisionId="alias-before", Description="SEO code release; rollback v7")
        fake.reset_mock()
        fake.get_function_configuration.side_effect = [original, {**original, "Role": "different-role"}]
        with self.assertRaises(RuntimeError):
            ns["deploy_lambda"](package)
        fake.update_function_code.assert_not_called()
        fake.update_alias.assert_not_called()
        fake.reset_mock()
        fake.get_function_configuration.side_effect = [
            original, original, {**current, "Role": "concurrent-role-change"}]
        with self.assertRaises(RuntimeError):
            ns["deploy_lambda"](package)
        fake.publish_version.assert_not_called()
        fake.update_alias.assert_not_called()

    def test_financial_cloudtrail_selector_is_exact_and_order_independent(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/provision_cloudtrail.py").read_text()
        names = {"ACCOUNT", "REGION", "MANAGEMENT_SELECTOR", "FINANCIAL_WRITE_TABLES",
                 "FINANCIAL_WRITE_SELECTOR", "ADVANCED_SELECTORS", "DROP_DOCS_DELETE_SELECTOR"}
        nodes = [node for node in ast.parse(source).body
                 if (isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id in names
                                                         for target in node.targets))
                 or (isinstance(node, ast.FunctionDef) and node.name in
                     ("selector_matches", "has_financial_write_audit", "desired_advanced_selectors"))]
        ns = {}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "<financial-write-audit>", "exec"), ns)
        finance = ns["FINANCIAL_WRITE_SELECTOR"]
        fields = {f["Field"]: f["Equals"] for f in finance["FieldSelectors"]}
        self.assertEqual(fields["readOnly"], ["false"])
        self.assertEqual(fields["resources.type"], ["AWS::DynamoDB::Table"])
        self.assertEqual(len(fields["resources.ARN"]), 8)
        self.assertTrue(all("*" not in arn and "?" not in arn for arn in fields["resources.ARN"]))
        reordered = {**finance, "FieldSelectors": list(reversed(finance["FieldSelectors"]))}
        self.assertTrue(ns["has_financial_write_audit"]({"AdvancedEventSelectors": [reordered]}))
        result = ns["desired_advanced_selectors"]({"AdvancedEventSelectors":
                                                    [ns["MANAGEMENT_SELECTOR"], reordered, ns["DROP_DOCS_DELETE_SELECTOR"]]})
        self.assertEqual(result, [ns["MANAGEMENT_SELECTOR"], finance, ns["DROP_DOCS_DELETE_SELECTOR"]])
        drift = {**finance, "FieldSelectors": [f for f in finance["FieldSelectors"] if f["Field"] != "readOnly"]}
        with self.assertRaises(ValueError):
            ns["desired_advanced_selectors"]({"AdvancedEventSelectors": [drift]})
        self.assertFalse(ns["has_financial_write_audit"]({"AdvancedEventSelectors": [drift]}))

    def test_audit_failure_alarm_is_scoped_to_existing_critical_log_groups(self):
        source = (Path(__file__).resolve().parents[1] / "scripts/provision_reconciliation_alarms.py").read_text()
        names = {"SNS_ARN", "AUDIT_FUNCTIONS", "AUDIT_FILTER", "AUDIT_PATTERN", "AUDIT_METRIC", "AUDIT_ALARM"}
        nodes = [node for node in ast.parse(source).body if isinstance(node, ast.Assign)
                 and any(isinstance(target, ast.Name) and target.id in names for target in node.targets)]
        ns = {}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "<audit-alarm>", "exec"), ns)
        self.assertEqual(len(ns["AUDIT_FUNCTIONS"]), 6)
        self.assertEqual(ns["AUDIT_PATTERN"], '"audit_write_failed"')
        self.assertEqual(ns["AUDIT_ALARM"]["Threshold"], 0)
        self.assertEqual(ns["AUDIT_ALARM"]["Period"], 300)
        self.assertEqual(ns["AUDIT_ALARM"]["AlarmActions"], [ns["SNS_ARN"]])
        self.assertEqual(ns["AUDIT_ALARM"]["MetricName"], ns["AUDIT_METRIC"]["metricName"])

    def test_financial_recovery_preview_protects_attempts_and_refuses_apply(self):
        import importlib.util
        import sys
        from unittest.mock import Mock
        root = Path(__file__).resolve().parents[1]
        source = root / "amplify/functions/shared/lambda_utils/fresh_start.py"
        spec = importlib.util.spec_from_file_location("fresh_start_safety_fixture", source)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        try:
            spec.loader.exec_module(mod)
            paid = {"paymentAttemptId": {"S": "attempt-fixture"}, "status": {"S": "PAYMENT_PAID"},
                    "verifiedProviderPaymentId": {"S": "payment-fixture"}, "contactId": {"S": "contact-fixture"}}
            store = Mock()
            store.scan.side_effect = lambda table: (
                [paid] if table.endswith("PaymentAttemptsTable") else
                [{"id": {"S": "contact-fixture"}}] if table.endswith("ContactsTable") else
                [{"orderId": {"S": "orphan-claim-fixture"}}] if table.endswith("CommerceKeys") else [])
            store.key_attrs.side_effect = lambda table: (
                ["paymentAttemptId"] if table.endswith("PaymentAttemptsTable") else
                ["orderId"] if table.endswith("CommerceKeys") else ["id"])
            store.list_keys.return_value = []
            plan = mod.build_plan(store)
            self.assertEqual(plan.keep_counts["PaymentAttemptsTable"], 1)
            self.assertEqual(plan.keep_counts["CommerceKeys"], 1)
            self.assertEqual(plan.keep_counts["ContactsTable"], 1)
            self.assertIn("payment-fixture", plan.tokens)
            self.assertEqual(plan.summary()["protectedCustomerCount"], 1)
            self.assertTrue(mod._is_paid("PaymentAttemptsTable", {"verifiedCapturedPaise": {"N": "100"}}, ""))
            self.assertTrue(mod._is_paid("PaymentAttemptsTable", {"verifiedCapturedPaise": {"N": "bad"}}, ""))
            self.assertTrue(mod._is_paid("PaymentsTable", {"status": {"S": "PARTIALLY_REFUNDED"}}, ""))
            commerce_plan = mod.Plan(set(), [], [], {}, {"PaymentsTable": [{"x": 1}]}, {"PaymentsTable": [{"x": {"S": "1"}}]},
                                     {}, {})
            result = mod.apply_plan(store, commerce_plan)
            self.assertFalse(result.complete)
            self.assertTrue(result.errors)
            store.delete_item.assert_not_called()
            store.delete_object.assert_not_called()
            customer_plan = mod.Plan(set(), [], [], {}, {"MessagesTable": [{}]}, {"MessagesTable": [{"id": {"S": "m1"}}]},
                                     {}, {"secure/d/public/whatsapp/incoming/": ["secure/d/public/whatsapp/incoming/a"]})
            result = mod.apply_plan(store, customer_plan)
            self.assertTrue(result.complete)
            store.delete_item.assert_called_once()
            store.delete_object.assert_called_once()
            store.reset_mock()
            vault_plan = mod.Plan(set(), [], [], {}, {}, {}, {},
                                  {"secure/d/public/valut/": ["secure/d/public/valut/a.pdf"]})
            self.assertFalse(mod.apply_plan(store, vault_plan).complete)
            store.delete_object.assert_not_called()
            store.scan.side_effect = lambda table: (_ for _ in ()).throw(
                RuntimeError("ResourceNotFoundException")) if table.endswith("PaymentAttemptsTable") else []
            with self.assertRaises(mod.PlanIncomplete):
                mod.build_plan(store)
        finally:
            sys.modules.pop(spec.name, None)

    def test_fresh_start_keeps_unpaid_commerce_rows_and_their_contacts(self):
        import importlib.util
        import sys
        from unittest.mock import Mock
        root = Path(__file__).resolve().parents[1]
        source = root / "amplify/functions/shared/lambda_utils/fresh_start.py"
        spec = importlib.util.spec_from_file_location("fresh_start_keep_commerce_fixture", source)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        try:
            spec.loader.exec_module(mod)
            data = {
                "DownloadGrantsTable": [{"grantId": {"S": "grant-unpaid-1"}, "contactId": {"S": "contact-grant-fixture"}}],
                "CartTable": [{"cartId": {"S": "cart-unpaid-1"}, "customerId": {"S": "contact-cart-fixture"}}],
                "SecureFilesTable": [{"fileId": {"S": "file-unpaid-1"}}],
                "ServiceRequestsTable": [{"requestId": {"S": "req-unpaid-1"}, "phone": {"S": "+91 98765 43210"}}],
                "ContactsTable": [{"id": {"S": "contact-grant-fixture"}}, {"id": {"S": "contact-cart-fixture"}},
                                  {"id": {"S": "contact-phone-fixture"}, "phone": {"S": "919876543210"}},
                                  {"id": {"S": "contact-unrelated-fixture"}}],
                "MessagesTable": [{"id": {"S": "m-grant"}, "contactId": {"S": "contact-grant-fixture"}},
                                  {"id": {"S": "m-other"}, "contactId": {"S": "contact-unrelated-fixture"}}],
            }
            store = Mock()
            store.scan.side_effect = lambda table: data.get(table[len(mod.TABLE_PREFIX):], [])
            store.key_attrs.side_effect = lambda table: ["id"] if table.endswith(("ContactsTable", "MessagesTable")) else ["k"]
            store.list_keys.return_value = []
            # key attrs for commerce rows are irrelevant: they are never deleted
            plan = mod.build_plan(store)
            for table in mod.KEPT_COMMERCE_TABLES:
                self.assertEqual(plan.keep_counts[table], 1, table)
            for table in mod.COMMERCE_TABLES:
                self.assertFalse(plan.delete_rows.get(table), table)
            self.assertFalse(mod.plan_touches_commerce(plan))
            deleted_contacts = {r["id"]["S"] for r in plan.delete_rows.get("ContactsTable", [])}
            self.assertEqual(deleted_contacts, {"contact-unrelated-fixture"})
            self.assertEqual({r["id"]["S"] for r in plan.delete_rows.get("MessagesTable", [])}, {"m-other"})
            self.assertTrue(mod.apply_plan(store, plan).complete)
            self.assertEqual(store.delete_item.call_count, 2)
        finally:
            sys.modules.pop(spec.name, None)

    def test_capture_acknowledgement_is_not_resolution(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/reconcile_captures.py").read_text()
        methods = [node for node in ast.parse(source).body if isinstance(node, ast.FunctionDef)
                   and node.name in ("capture_status", "capture_counts")]
        ns = {}
        exec(compile(ast.Module(body=methods, type_ignores=[]), "<capture-status>", "exec"), ns)
        counts = ns["capture_counts"]([{}, {"status": "ACKNOWLEDGED"}, {"acknowledged": True},
                                        {"status": "RESOLVED", "acknowledged": True},
                                        {"status": "unknown"}])
        self.assertEqual(counts, {"UNRESOLVED": 2, "ACKNOWLEDGED": 2, "RESOLVED": 1})
        self.assertIn('open_count = counts["UNRESOLVED"] + counts["ACKNOWLEDGED"]', source)
        handler = (root / "amplify/functions/operations/system-cleanup/handler.py").read_text()
        methods = {node.name: node for node in ast.parse(handler).body if isinstance(node, ast.FunctionDef)}
        preview = ast.get_source_segment(handler, methods["_fresh_start_preview"])
        apply = ast.get_source_segment(handler, methods["_fresh_start_apply"])
        self.assertIn("_commerce_delete_total(summary)", preview)
        self.assertIn("_commerce_delete_total(summary)", apply)
        self.assertIn("apply_plan(", apply)

    def test_communications_runtime_scopes_are_exact_and_verify_only(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        methods = [n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                   and n.name in ("communications_runtime_policy", "communications_runtime_cases")]
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-fixture"}
        exec(compile(ast.Module(body=methods, type_ignores=[]), "<communications-scoped-policies>", "exec"), ns)
        secret = "arn:aws:secretsmanager:us-east-1:123456789012:secret:wecare/sinch/rcs-AbCdEf"
        expected = {"wecare-voice-aws": 23, "wecare-rcs-send": 20, "wecare-dlq-replay": 29,
                    "wecare-outbound-sms": 21, "wecare-sms-aws": 31, "wecare-rcs-dlr": 18}
        for fn, count in expected.items():
            policy = ns["communications_runtime_policy"](fn, secret)
            cases = ns["communications_runtime_cases"](fn, policy)
            self.assertEqual(len(cases), count, fn)
            self.assertEqual(len({(action, resource) for action, resource, _ in cases}), count, fn)
            self.assertIn(f'"{fn}": {{"verify_only": True', source)
            for statement in policy["Statement"]:
                self.assertEqual(statement["Effect"], "Allow")
                self.assertNotIn("*", statement["Action"])
                if statement["Resource"] == "*":
                    self.assertEqual(statement["Action"], ["xray:PutTraceSegments", "xray:PutTelemetryRecords"])
                if "lambda:InvokeFunction" in statement["Action"]:
                    self.assertTrue(statement["Resource"].endswith(":live"))
        voice = ns["communications_runtime_policy"]("wecare-voice-aws")
        self.assertEqual([s["Resource"] for s in voice["Statement"] if "sms-voice:SendVoiceMessage" in s["Action"]],
                         ["arn:aws:sms-voice:us-east-1:123456789012:phone-number/phone-8b753d69919447bf93e21e35e2363d09"])
        rcs = ns["communications_runtime_policy"]("wecare-rcs-dlr", secret)
        self.assertFalse(any(a.startswith("cognito-idp:") for s in rcs["Statement"] for a in s["Action"]))
        with self.assertRaises(ValueError):
            ns["communications_runtime_policy"]("wecare-rcs-send", secret + "*")

    def test_pstn_softphone_policy_is_exact_and_conditioned(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        methods = [n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                   and n.name in ("pstn_softphone_policy", "pstn_softphone_cases")]
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-fixture"}
        exec(compile(ast.Module(body=methods, type_ignores=[]), "<pstn-scoped-policy>", "exec"), ns)
        secret = "arn:aws:secretsmanager:us-east-1:123456789012:secret:wecare/plivo/api-AbCdEf"
        key = "arn:aws:kms:us-east-1:123456789012:key/fixture"
        policy = ns["pstn_softphone_policy"](secret, key)
        st = {x["Sid"]: x for x in policy["Statement"]}
        self.assertEqual(set(st), {"SoftphoneSessions", "PlivoSecretRead", "PlivoSecretDecrypt", "StaffAuth", "OwnLogs"})
        self.assertEqual(st["PlivoSecretRead"]["Resource"], secret)
        self.assertEqual(st["PlivoSecretRead"]["Action"], ["secretsmanager:GetSecretValue"])
        self.assertEqual(st["PlivoSecretRead"]["Condition"], {"Bool": {"aws:SecureTransport": "true"}})
        self.assertEqual(st["PlivoSecretDecrypt"]["Action"], ["kms:Decrypt"])
        self.assertEqual(st["PlivoSecretDecrypt"]["Resource"], key)
        self.assertEqual(st["PlivoSecretDecrypt"]["Condition"]["StringEquals"]["kms:EncryptionContext:SecretARN"], secret)
        self.assertEqual(st["SoftphoneSessions"]["Action"], ["dynamodb:GetItem", "dynamodb:PutItem"])
        cases = ns["pstn_softphone_cases"](policy)
        self.assertEqual(len(cases), 17)
        self.assertEqual(sum(row[2] for row in cases), 8)
        self.assertTrue(all(len(row[3]) == 4 for row in cases))
        self.assertIn('"wecare-pstn-softphone": {"verify_only": True', source)
        with self.assertRaises(ValueError):
            ns["pstn_softphone_policy"](secret + "*", key)

    def test_retention_preserves_documented_rollback_chain(self):
        import re
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/prune_lambda_versions.py").read_text()
        methods = [n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                   and n.name in ("description_rollbacks", "retention_plan")]
        ns = {"re": re}
        exec(compile(ast.Module(body=methods, type_ignores=[]), "<retention-plan>", "exec"), ns)
        extract = ns["description_rollbacks"]
        self.assertEqual(extract("Verified release; rollback v66. Rollback: v7. Rollback to version 8"), {"66", "7", "8"})
        versions = [{"Version": str(n), "Description": ""} for n in range(1, 13)]
        versions[-1]["Description"] = "rollback v2"
        versions[1]["Description"] = "rollback v1"
        keep, missing, doomed = ns["retention_plan"](versions, {"3"}, 3)
        self.assertEqual(keep, {"1", "2", "3", "10", "11", "12"})
        self.assertEqual(missing, set())
        self.assertEqual({v["Version"] for v in doomed}, {"4", "5", "6", "7", "8", "9"})
        _, missing, _ = ns["retention_plan"](versions, {"99"}, 3)
        self.assertEqual(missing, {"99"})

    def test_retention_protects_previous_recent_and_rollback_described_versions(self):
        import re
        from datetime import datetime, timedelta, timezone
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/prune_lambda_versions.py").read_text()
        wanted = ("previous_published", "recent_versions", "retention_plan", "description_rollbacks")
        methods = [n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name in wanted]
        ns = {"re": re, "timedelta": timedelta, "datetime": datetime, "RECENT_DAYS": 7}
        exec(compile(ast.Module(body=methods, type_ignores=[]), "<retention-extras>", "exec"), ns)
        self.assertEqual(ns["previous_published"]("20", ["5", "17", "19", "20", "21"]), {"19"})
        self.assertEqual(ns["previous_published"]("5", ["5", "17"]), set())
        now = datetime(2026, 12, 15, tzinfo=timezone.utc)
        rows = [{"Version": "1", "LastModified": "2026-12-01T00:00:00.000+0000"},
                {"Version": "2", "LastModified": "2026-12-10T00:00:00.000+0000"},
                {"Version": "3"}]
        self.assertEqual(ns["recent_versions"](rows, now), {"2", "3"})
        versions = [{"Version": str(n), "Description": ""} for n in range(1, 13)]
        versions[4]["Description"] = "Pre-migration rollback target"
        keep, _, doomed = ns["retention_plan"](versions, set(), 3)
        self.assertIn("5", keep)
        self.assertNotIn("5", {v["Version"] for v in doomed})

    def test_payment_reader_errors_do_not_disclose_internal_details(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "amplify/functions/payments/payments-read/handler.py").read_text()
        methods = [n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                   and n.name in ("_list_payments", "_get_payment")]
        self.assertEqual(len(methods), 2)
        class FailingDatabase:
            def Table(self, name):
                raise RuntimeError("private-audit-fixture")
        class Logger:
            def __init__(self):
                self.entries = []
            def error(self, fmt, *args):
                self.entries.append(fmt % args if args else fmt)
        logger = Logger()
        ns = {"Dict": Dict, "Any": Any, "dynamodb": FailingDatabase(), "PAYMENTS_TABLE": "fixture",
              "logger": logger, "_response": lambda status, body: {"statusCode": status, "body": body}}
        exec(compile(ast.Module(body=methods, type_ignores=[]), "<payment-reader>", "exec"), ns)
        for method, arg in (("_list_payments", {}), ("_get_payment", "missing-fixture")):
            response = ns[method](arg, "request-fixture")
            self.assertEqual(response, {"statusCode": 500, "body": {"error": "Internal server error"}})
        self.assertNotIn("private-audit-fixture", str(logger.entries))
        self.assertEqual(len(logger.entries), 2)

    def test_payment_reader_policy_matches_reviewed_read_only_scope(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        function = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                        and n.name == "payment_reader_policy")
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-pool-fixture"}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "<payment-reader-policy>", "exec"), ns)
        statements = ns["payment_reader_policy"]()["Statement"]
        ddb = [s for s in statements if any(a.startswith("dynamodb:") for a in
               (s["Action"] if isinstance(s["Action"], list) else [s["Action"]]))]
        self.assertEqual(len(ddb), 2)
        self.assertEqual(ddb[0]["Action"], ["dynamodb:GetItem", "dynamodb:Scan"])
        self.assertEqual(ddb[1]["Action"], "dynamodb:Query")
        self.assertTrue(ddb[0]["Resource"].endswith(":table/stack-wecare-digital-PaymentsTable"))
        self.assertEqual(ddb[1]["Resource"], ddb[0]["Resource"] + "/index/paymentId-index")
        for statement in statements:
            self.assertEqual(statement["Effect"], "Allow")
            actions = statement["Action"] if isinstance(statement["Action"], list) else [statement["Action"]]
            self.assertFalse(any(a.startswith(("s3:", "secretsmanager:", "lambda:")) or a == "*" for a in actions))

    def test_conversation_meta_policy_exact_scope(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        function = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                        and n.name == "conversation_meta_policy")
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-pool-fixture"}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "<conversation-meta-policy>", "exec"), ns)
        doc = ns["conversation_meta_policy"]()
        st = {x["Sid"]: x for x in doc["Statement"]}
        self.assertEqual(set(st), {"ConversationMeta", "AuditAppend", "StaffRoleLookup", "OwnLogGroup", "XRayWrite"})
        self.assertEqual(st["ConversationMeta"]["Action"], ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem"])
        self.assertTrue(st["ConversationMeta"]["Resource"].endswith(":table/stack-wecare-digital-ConversationMetaTable"))
        self.assertEqual(st["AuditAppend"]["Action"], "dynamodb:PutItem")
        self.assertTrue(st["AuditAppend"]["Resource"].endswith(":table/stack-wecare-digital-AuditLogsTable"))
        self.assertEqual(st["StaffRoleLookup"]["Resource"], "staff-pool-fixture")
        self.assertEqual(st["StaffRoleLookup"]["Action"], "cognito-idp:AdminListGroupsForUser")
        self.assertTrue(st["OwnLogGroup"]["Resource"].endswith(":/aws/lambda/wecare-conversation-meta:*"))
        self.assertEqual(st["OwnLogGroup"]["Action"], ["logs:CreateLogStream", "logs:PutLogEvents"])
        self.assertEqual(st["XRayWrite"]["Action"], ["xray:PutTraceSegments", "xray:PutTelemetryRecords"])
        for statement in st.values():
            self.assertEqual(statement["Effect"], "Allow")
            actions = statement["Action"] if isinstance(statement["Action"], list) else [statement["Action"]]
            self.assertFalse(any(a.startswith(("s3:", "secretsmanager:", "lambda:")) or a == "*" for a in actions))

    def test_shortener_policy_has_no_hard_delete_or_cross_service_grants(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        function = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                        and n.name == "shortener_policy")
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-pool-fixture"}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "<shortener-policy>", "exec"), ns)
        st = {s["Sid"]: s for s in ns["shortener_policy"]()["Statement"]}
        self.assertEqual(set(st), {"LinkLifecycle", "LinkClicks", "StaffRoleLookup", "OwnLogGroup", "XRayWrite"})
        self.assertEqual(st["LinkLifecycle"]["Action"], ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem"])
        self.assertTrue(st["LinkLifecycle"]["Resource"].endswith(":table/stack-wecare-digital-ShortLinksTable"))
        self.assertEqual(st["LinkClicks"]["Action"], ["dynamodb:Query", "dynamodb:PutItem"])
        self.assertTrue(st["LinkClicks"]["Resource"].endswith(":table/stack-wecare-digital-LinkClicksTable"))
        self.assertEqual(st["StaffRoleLookup"]["Resource"], "staff-pool-fixture")
        self.assertEqual(st["StaffRoleLookup"]["Action"], ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"])
        self.assertTrue(st["OwnLogGroup"]["Resource"].endswith(":/aws/lambda/stack-wecare-url-shortener:*"))
        for statement in st.values():
            self.assertEqual(statement["Effect"], "Allow")
            self.assertFalse(any(a.startswith(("s3:", "secretsmanager:", "lambda:", "dynamodb:Delete")) or a == "*" for a in statement["Action"]))

    def test_scheduled_messages_policy_scopes_dispatch_and_failure_delivery(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        function = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                        and n.name == "scheduled_messages_policy")
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-pool-fixture"}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "<scheduled-policy>", "exec"), ns)
        st = {x["Sid"]: x for x in ns["scheduled_messages_policy"]()["Statement"]}
        self.assertEqual(set(st), {"ScheduledRows", "DueAndStatusIndex", "ContactLookup", "DispatchOnly",
                                  "FailureDeliveryOnly", "StaffLookup", "OwnLogGroup", "XRayWrite"})
        self.assertEqual(st["ScheduledRows"]["Action"], ["dynamodb:GetItem", "dynamodb:Scan", "dynamodb:PutItem", "dynamodb:UpdateItem"])
        self.assertTrue(st["ScheduledRows"]["Resource"].endswith(":table/stack-wecare-digital-ScheduledMessagesTable"))
        self.assertEqual(st["DueAndStatusIndex"]["Action"], ["dynamodb:Query"])
        self.assertEqual(st["DueAndStatusIndex"]["Resource"], st["ScheduledRows"]["Resource"] + "/index/status-scheduledAt-index")
        self.assertEqual(st["ContactLookup"]["Action"], ["dynamodb:GetItem"])
        self.assertTrue(st["ContactLookup"]["Resource"].endswith(":table/stack-wecare-digital-ContactsTable"))
        self.assertEqual(st["DispatchOnly"]["Action"], ["lambda:InvokeFunction"])
        self.assertEqual(st["DispatchOnly"]["Resource"], [
            "arn:aws:lambda:us-east-1:123456789012:function:wecare-outbound-whatsapp:live",
            "arn:aws:lambda:us-east-1:123456789012:function:wecare-secure-files:live"])
        self.assertEqual(st["FailureDeliveryOnly"]["Action"], ["sqs:SendMessage"])
        self.assertEqual(st["FailureDeliveryOnly"]["Resource"], [
            "arn:aws:sqs:us-east-1:123456789012:wecare-lambda-async-dlq",
            "arn:aws:sqs:us-east-1:123456789012:wecare-async-failure-destinations-dlq"])
        self.assertEqual(st["StaffLookup"]["Resource"], "staff-pool-fixture")
        self.assertTrue(st["OwnLogGroup"]["Resource"].endswith(":/aws/lambda/wecare-scheduled-messages:*"))
        for statement in st.values():
            self.assertEqual(statement["Effect"], "Allow")
            self.assertFalse(any(a.startswith(("s3:", "secretsmanager:", "dynamodb:Delete", "sqs:Receive", "sqs:Purge"))
                                 or a == "*" for a in statement["Action"]))

    def test_push_notifications_policy_matches_inactive_provider_scope(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        tree = ast.parse(source)
        function = next(n for n in tree.body if isinstance(n, ast.FunctionDef)
                        and n.name == "push_notifications_policy")
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-pool-fixture"}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "<push-policy>", "exec"), ns)
        doc = ns["push_notifications_policy"]()
        st = {x["Sid"]: x for x in doc["Statement"]}
        self.assertEqual(set(st), {"PushTokenReadOnly", "StaffAuth", "OwnLogs", "ExistingFailureQueue", "TraceWrite"})
        self.assertEqual(st["PushTokenReadOnly"]["Action"], ["dynamodb:GetItem", "dynamodb:Scan"])
        self.assertEqual(st["PushTokenReadOnly"]["Resource"], "arn:aws:dynamodb:us-east-1:123456789012:table/stack-wecare-digital-PushTokensTable")
        self.assertEqual(st["StaffAuth"]["Action"], ["cognito-idp:AdminListGroupsForUser", "cognito-idp:AdminGetUser"])
        self.assertEqual(st["StaffAuth"]["Resource"], "staff-pool-fixture")
        self.assertEqual(st["OwnLogs"]["Action"], ["logs:CreateLogStream", "logs:PutLogEvents"])
        self.assertEqual(st["OwnLogs"]["Resource"], "arn:aws:logs:us-east-1:123456789012:log-group:/aws/lambda/wecare-push-notifications:*")
        self.assertEqual(st["ExistingFailureQueue"]["Action"], "sqs:SendMessage")
        self.assertEqual(st["ExistingFailureQueue"]["Resource"], "arn:aws:sqs:us-east-1:123456789012:wecare-lambda-async-dlq")
        self.assertEqual(st["TraceWrite"]["Action"], ["xray:PutTraceSegments", "xray:PutTelemetryRecords"])
        self.assertEqual(st["TraceWrite"]["Resource"], "*")
        for statement in st.values():
            self.assertEqual(statement["Effect"], "Allow")
        self.assertIn('"wecare-push-notifications": {"verify_only": True', source)

    def test_reviewed_runtime_scopes_are_exact(self):
        root = Path(__file__).resolve().parents[1]
        source = (root / "scripts/migrate_lambda_scoped_role.py").read_text()
        function = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)
                        and n.name == "reviewed_runtime_policy")
        ns = {"REGION": "us-east-1", "ACCOUNT": "123456789012", "STAFF_POOL": "staff-pool-fixture"}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "<reviewed-runtime>", "exec"), ns)
        policy = ns["reviewed_runtime_policy"]
        secret = "arn:aws:secretsmanager:us-east-1:123456789012:secret:wecare/meta-system-user-token-AbCdEf"
        expected = {
            "wecare-media-cleanup": {"MediaCleanupRows", "MetaTokenReadOnly", "StaffAuth", "OwnLogs", "ExistingFailureQueues", "TraceWrite"},
            "wecare-catalog-management": {"CatalogCacheWrite", "MetaTokenReadOnly", "StaffAuth", "OwnLogs", "TraceWrite"},
            "wecare-marketing-ads": {"OutgoingMediaReadOnly", "MetaTokenReadOnly", "StaffAuth", "OwnLogs"},
            "wecare-bulk-job-control": {"JobControl", "RecipientControl", "RecipientJobIndex", "BulkQueueEnqueue", "PrivateReportWrite", "StaffAuth", "OwnLogs", "TraceWrite"},
        }
        for fn, sids in expected.items():
            with self.subTest(fn=fn):
                statements = {x["Sid"]: x for x in policy(fn, secret)["Statement"]}
                self.assertEqual(set(statements), sids)
                self.assertIn(f'"{fn}": {{"verify_only": True', source)
                self.assertTrue(all(x["Effect"] == "Allow" for x in statements.values()))
                self.assertEqual(statements["StaffAuth"]["Resource"], "staff-pool-fixture")
                self.assertEqual(statements["OwnLogs"]["Resource"], f"arn:aws:logs:us-east-1:123456789012:log-group:/aws/lambda/{fn}:*")
                if "MetaTokenReadOnly" in statements:
                    self.assertEqual(statements["MetaTokenReadOnly"]["Action"], ["secretsmanager:GetSecretValue"])
                    self.assertEqual(statements["MetaTokenReadOnly"]["Resource"], secret)
                for st in statements.values():
                    self.assertFalse(any(action in ("*", "s3:*", "dynamodb:*", "lambda:InvokeFunction", "secretsmanager:PutSecretValue") for action in st["Action"]))
        bulk = {x["Sid"]: x for x in policy("wecare-bulk-job-control")["Statement"]}
        self.assertEqual(bulk["PrivateReportWrite"]["Resource"], "arn:aws:s3:::wecare-digital-get/secure/d/internal/operations/bulk-reports/*")
        self.assertEqual(bulk["PrivateReportWrite"]["Action"], ["s3:PutObject"])
        self.assertEqual(bulk["RecipientJobIndex"]["Resource"], "arn:aws:dynamodb:us-east-1:123456789012:table/stack-wecare-digital-BulkRecipientsTable/index/jobId-index")
        self.assertEqual(bulk["BulkQueueEnqueue"]["Action"], ["sqs:SendMessage"])
        with self.assertRaises(ValueError):
            policy("wecare-marketing-ads", secret + "*")

    def test_public_allowlist_bound_to_handler(self):
        self.assertEqual(set(EXPECTED_PUBLIC_ROUTES), set(PUBLIC_ROUTE_TARGETS))
        key = "GET /seo-tools/blog-public"
        self.assertEqual(len(audit(key, "wecare-blog-public")[-1]), 1)
        wrong = audit(key, "different-handler", source="def handler(event): return {}")
        self.assertEqual(wrong[2], [(key, "different-handler")])
        self.assertEqual(wrong[-1], [])

    def test_dangling_cannot_be_hidden_by_gateway_or_preflight(self):
        for key, auth in (("GET /private", "JWT"), ("OPTIONS /any", "NONE"),
                          ("GET /seo-tools/blog-public", "NONE")):
            with self.subTest(key=key):
                found = audit(key, "wecare-blog-public", auth=auth, live=set())
                self.assertEqual(found[3], [(key, "wecare-blog-public")])

    def test_public_translation_is_explicit_and_target_bound(self):
        for key in ("GET /site-language/languages", "POST /site-language/translate"):
            with self.subTest(key=key):
                self.assertEqual(len(audit(key, "wecare-site-language")[-1]), 1)
                self.assertEqual(audit(key, "different-handler", source="def handler(event): return {}")[-1], [])
        self.assertNotIn("POST /site-language/tts", EXPECTED_PUBLIC_ROUTES)

    def test_provider_signature_is_not_anonymous_allowlist(self):
        key = "POST /webhook/sinch-rcs"
        self.assertNotIn(key, EXPECTED_PUBLIC_ROUTES)
        self.assertEqual(len(audit(key, "wecare-rcs-dlr",
                                  source="sinch_signature.verify(event, secret)")[1]), 1)
        self.assertEqual(len(audit(key, "wecare-rcs-dlr", source="return {}")[2]), 1)

    def test_send_routes_require_operator_and_list_floor_is_exact(self):
        root = Path(__file__).resolve().parents[1] / "amplify/functions/messaging"
        email = (root / "outbound-email/handler.py").read_text()
        self.assertIn("_auth = require_auth(event, required_role='Operator')", email)
        self.assertNotIn("_auth = require_auth(event)", email)
        self.assertLess(email.index("if method == 'OPTIONS'"), email.index("require_auth(event"))
        partner = (root / "partner-onboarding/handler.py").read_text()
        for route in ("if '/partners/send' in path:", "if '/topup-order' in path and method == 'POST':"):
            block = partner[partner.index(route):].split("return _do_", 1)[0]
            self.assertIn("require_auth(event, required_role='Operator')", block, route)
            self.assertNotIn("require_auth(event)", block, route)
        whatsapp = (root / "outbound-whatsapp/handler.py").read_text()
        self.assertIn("read_only = body.get('blockAction') == 'list' and set(body) <= _LIST_ONLY_FIELDS", whatsapp)
        fields = next(ast.literal_eval(node.value.args[0]) for node in ast.parse(whatsapp).body
                      if isinstance(node, ast.Assign) and node.targets[0].id == "_LIST_ONLY_FIELDS")
        self.assertEqual(fields, {"blockAction", "phoneNumberId"})
        for extra in ("action", "isTypingIndicator", "contactId", "content", "target"):
            self.assertFalse({"blockAction", "phoneNumberId", extra} <= fields, extra)
    def test_bare_block_list_is_read_only_and_reachable(self):
        import json
        from unittest.mock import Mock
        root = Path(__file__).resolve().parents[1]
        source = (root / "amplify/functions/messaging/outbound-whatsapp/handler.py").read_text()
        tree = ast.parse(source)
        names = {"_SEND_FIELDS", "_LIST_ONLY_FIELDS"}
        nodes = [n for n in tree.body if (isinstance(n, ast.Assign) and any(
            isinstance(t, ast.Name) and t.id in names for t in n.targets)) or
            (isinstance(n, ast.FunctionDef) and n.name == "handler")]
        provider = Mock(return_value={"data": []})
        auth = Mock(side_effect=lambda event, required_role=None: None if required_role is None
                    else {"statusCode": 403, "body": "forbidden"})
        ns = {"Dict": Dict, "Any": Any, "json": json, "logger": Mock(), "SEND_MODE": "TEST",
              "PHONE_NUMBER_ID_1": "sender-fixture", "extract_origin": lambda e: "",
              "cors_headers": lambda o: {}, "require_auth": auth, "_block_users_api": provider,
              "_error_response": lambda status, *args: {"statusCode": status, "body": args[0]}}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "<bare-list-fixture>", "exec"), ns)
        run = lambda body: ns["handler"]({"body": json.dumps(body)}, None)
        self.assertEqual(run({"blockAction": "list"})["statusCode"], 200)
        provider.assert_called_once_with("sender-fixture", [], "list")
        auth.assert_called_once_with({"body": json.dumps({"blockAction": "list"})}, required_role=None)
        for extra in ({"action": "getUploadUrl"}, {"isTypingIndicator": True}, {"contactId": "fixture"}):
            self.assertEqual(run({"blockAction": "list", **extra})["statusCode"], 403)
        self.assertEqual(provider.call_count, 1)
        provider.side_effect = RuntimeError("private fixture error")
        failure = run({"blockAction": "list", "phoneNumberId": "sender-fixture"})
        self.assertEqual(failure["statusCode"], 502)
        self.assertNotIn("private fixture error", str(failure))

    def test_gate_requires_real_coverage(self):
        self.assertEqual(audit_exit_code([], ["dangling"], [], True, False), 1)
        self.assertEqual(audit_exit_code([], [], ["unresolved"], True, False), 0)
        self.assertEqual(audit_exit_code([], [], ["unresolved"], False, True), 1)
        self.assertEqual(audit_exit_code(["open"], [], [], False, True), 1)
        self.assertEqual(audit_exit_code([], [], [], True, True), 0)


if __name__ == "__main__":
    unittest.main()
