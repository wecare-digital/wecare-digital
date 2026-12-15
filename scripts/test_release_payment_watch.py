#!/usr/bin/env python3
"""Validate payment watch decisions using local mocks; no AWS I/O."""
import subprocess
import unittest
from unittest.mock import Mock, patch
import boto3
with patch.object(boto3.session, "Session"):
    import auto_release as ar

class PaymentWatchTest(unittest.TestCase):
    def check_case(self, moved, mismatch=False, failure=False, errors=None, integrity=None, drift=False, watch_error=False):
        ar.report.clear()
        ar.failures.clear()
        previous = {n:"10" for n in ar.PAYMENT_FUNCTIONS}
        after = dict(previous)
        if moved:
            after[ar.PAYMENT_FUNCTIONS[0]] = "11"
        api = Mock()
        before_aliases = {n: {"FunctionVersion": previous[n], "RevisionId": "before-" + n}
                          for n in ar.PAYMENT_FUNCTIONS}
        after_aliases = {n: {"FunctionVersion": after[n], "RevisionId": ("after-" if after[n] != previous[n] else "before-") + n}
                         for n in ar.PAYMENT_FUNCTIONS}
        changed = [n for n in ar.PAYMENT_FUNCTIONS if after[n] != previous[n]]
        api.get_alias.side_effect = [
            *before_aliases.values(), *after_aliases.values(),
            *({**after_aliases[n], **({"RevisionId": "newer-agent", "FunctionVersion": "12"} if drift else {})}
              for n in changed)]
        api.get_function_configuration.side_effect = [
            {"CodeSha256":"same"}, {"CodeSha256":"different" if mismatch else "same"}]
        dry = subprocess.CompletedProcess([],0,stdout=f"  {ar.PAYMENT_FUNCTIONS[0]}\n    WOULD UPDATE\n",stderr="")
        deploy = subprocess.CompletedProcess([],1 if failure else 0,stdout="",stderr="")
        with patch.object(ar,"lam",api), patch.object(ar,"deploy_script",side_effect=[dry,deploy]), patch.object(ar,"run",return_value=subprocess.CompletedProcess([],0,stdout="",stderr="")), patch.object(ar.time,"sleep") as sleep, patch.object(ar,"lambda_errors",return_value=errors or {}) as metrics, patch.object(ar,"payment_integrity_failures",return_value=integrity or {},side_effect=RuntimeError("watch unavailable") if watch_error else None):
            ar.release_payment(False)
        return api,sleep,metrics
    def test_no_alias_change_skips_empty_watch(self):
        api,sleep,metrics=self.check_case(False)
        sleep.assert_not_called()
        metrics.assert_not_called()
        api.update_alias.assert_not_called()
        self.assertFalse(ar.failures)
    def test_changed_alias_still_gets_full_watch(self):
        api,sleep,metrics=self.check_case(True)
        sleep.assert_called_once_with(300)
        self.assertEqual(metrics.call_args.args[0],[ar.PAYMENT_FUNCTIONS[0]])
        self.assertFalse(ar.failures)
    def test_error_still_rolls_back(self):
        api,sleep,metrics=self.check_case(True,errors={ar.PAYMENT_FUNCTIONS[0]:1})
        sleep.assert_called_once_with(300)
        api.update_alias.assert_called_once_with(FunctionName=ar.PAYMENT_FUNCTIONS[0],Name="live",FunctionVersion="10",RevisionId="after-" + ar.PAYMENT_FUNCTIONS[0])
        self.assertTrue(ar.failures)
    def test_integrity_failure_rolls_back_without_runtime_error(self):
        api, _, _ = self.check_case(True, integrity={"PaymentPaidStateIncomplete": 1})
        api.update_alias.assert_called_once()
        self.assertTrue(any("PaymentPaidStateIncomplete" in message for message in ar.failures))

    def test_watch_unavailable_fails_closed(self):
        api, _, _ = self.check_case(True, watch_error=True)
        api.update_alias.assert_called_once()
        self.assertTrue(any("watch unavailable" in message for message in ar.failures))

    def test_newer_alias_is_not_overwritten(self):
        api, _, _ = self.check_case(True, errors={ar.PAYMENT_FUNCTIONS[0]: 1}, drift=True)
        api.update_alias.assert_not_called()
        self.assertTrue(any("ROLLBACK CONFLICT" in message for message in ar.failures))

    def test_mismatch_or_deploy_failure_not_hidden(self):
        for failure,mismatch in [(True,False),(False,True)]:
            api,sleep,metrics=self.check_case(False,failure=failure,mismatch=mismatch)
            sleep.assert_not_called()
            self.assertTrue(ar.failures)

if __name__=="__main__":
    unittest.main()
