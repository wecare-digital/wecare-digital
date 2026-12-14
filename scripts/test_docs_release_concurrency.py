"""Provider-free regression coverage for the Docs image concurrency boundary."""
import ast
from pathlib import Path
import types
import unittest

SOURCE = Path(__file__).resolve().parent / "auto_release.py"


class Busy(Exception):
    pass


class Denied(Exception):
    pass


class Client:
    exceptions = types.SimpleNamespace(AccountLimitExceededException=Busy)

    def __init__(self, outcomes):
        self.outcomes = iter(outcomes)
        self.calls = []

    def start_build(self, **kw):
        self.calls.append(kw)
        outcome = next(self.outcomes)
        if isinstance(outcome, Exception):
            raise outcome
        return {"build": outcome}


class ConcurrencyTest(unittest.TestCase):
    def setUp(self):
        source = ast.parse(SOURCE.read_text())
        node = next(n for n in source.body if isinstance(n, ast.FunctionDef)
                    and n.name == "start_docs_build_with_retry")
        self.now = 0
        self.sleeps = []
        def sleep(seconds):
            self.sleeps.append(seconds)
            self.now += seconds
        ns = {"time": types.SimpleNamespace(monotonic=lambda: self.now, sleep=sleep),
              "DOCS_PROJECT": "fixture-docs", "log": lambda _: None}
        exec(compile(ast.Module(body=[node], type_ignores=[]), str(SOURCE), "exec"), ns)
        self.start = ns[node.name]
        release = next(n for n in source.body if isinstance(n, ast.FunctionDef)
                       and n.name == "release_docs_scraper")
        self.assertTrue(any(isinstance(n, ast.Call) and isinstance(n.func, ast.Name)
                            and n.func.id == node.name for n in ast.walk(release)))

    def test_overlapping_build_recovers_without_duplicate(self):
        cb = Client([Busy(), Busy(), {"id": "new-build"}])
        self.assertEqual(self.start(cb, "spec", "a" * 40), {"id": "new-build"})
        self.assertEqual(self.sleeps, [20, 20])
        self.assertEqual(len(cb.calls), 3)
        self.assertEqual(cb.calls, [cb.calls[0]] * 3)
        self.assertEqual(cb.calls[0]["environmentVariablesOverride"][0]["value"], "a" * 40)

    def test_persistent_contention_has_bounded_wait(self):
        cb = Client([Busy(), Busy(), Busy()])
        with self.assertRaises(Busy):
            self.start(cb, "spec", "a" * 40, timeout=25)
        self.assertEqual(self.sleeps, [20, 5])
        self.assertEqual(self.now, 25)

    def test_unrelated_failure_not_retried(self):
        cb = Client([Denied()])
        with self.assertRaises(Denied):
            self.start(cb, "spec", "a" * 40)
        self.assertEqual(len(cb.calls), 1)
        self.assertEqual(self.sleeps, [])

    def test_success_not_retried(self):
        cb = Client([{"id": "accepted"}])
        self.assertEqual(self.start(cb, "spec", "a" * 40)["id"], "accepted")
        self.assertEqual(len(cb.calls), 1)


if __name__ == "__main__":
    unittest.main()
