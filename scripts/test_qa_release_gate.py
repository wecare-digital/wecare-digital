#!/usr/bin/env python3
import unittest

from qa_release_gate import check_holds
from require_release_ci import ReleaseGateError

HEAD = "a" * 40
BEFORE = "2026-12-20T00:01:00Z"
MERGED = "2026-12-20T00:02:00Z"
AFTER = "2026-12-20T00:03:00Z"


def pr(*labels, merged_at=None):
    return {
        "number": 3769,
        "title": "[QA only] Describe a trip in the F009a draft",
        "labels": [{"name": label} for label in labels],
        "base": {"ref": "wecare.digital"},
        "head": {"sha": HEAD, "ref": "qa/draft", "repo": {"full_name": "wecare-digital/wecare-digital"}},
        "merged_at": merged_at,
    }


def event(action, label, when, id):
    return {"event": action, "label": {"name": label}, "created_at": when, "id": id}


class ReleaseHoldTest(unittest.TestCase):
    def read(self, *rows):
        def fetch(path):
            self.assertEqual(path, "/issues/3769/events?per_page=100&page=1")
            return list(rows)
        return fetch

    def test_qa_title_and_branch_do_not_require_a_comment(self):
        self.assertIn("no release hold", check_holds(pr(), read=lambda p: self.fail(p)))
        self.assertIn("no release hold", check_holds(pr(merged_at=MERGED), read=self.read()))

    def test_current_explicit_holds_block(self):
        for label in ["Do-Not-Merge", "qa-only"]:
            with self.subTest(label=label), self.assertRaisesRegex(ReleaseGateError, "held by"):
                check_holds(pr(label), read=lambda p: self.fail(p))

    def test_releasing_hold_before_merge_needs_no_comment(self):
        for label in ["do-not-merge", "qa-only"]:
            with self.subTest(label=label):
                self.assertIn("no release hold", check_holds(pr(merged_at=MERGED), read=self.read(
                    event("labeled", label, BEFORE, 1), event("unlabeled", label, BEFORE, 2)
                )))

    def test_hold_removed_after_merge_still_blocks(self):
        for when in [MERGED, AFTER]:
            with self.subTest(when=when), self.assertRaisesRegex(ReleaseGateError, "held when"):
                check_holds(pr(merged_at=MERGED), read=self.read(
                    event("labeled", "qa-only", BEFORE, 1), event("unlabeled", "qa-only", when, 2)
                ))

    def test_removing_one_hold_leaves_other_active(self):
        with self.assertRaisesRegex(ReleaseGateError, "held when.*qa-only"):
            check_holds(pr(merged_at=MERGED), read=self.read(
                event("labeled", "qa-only", BEFORE, 1),
                event("labeled", "do-not-merge", BEFORE, 2),
                event("unlabeled", "do-not-merge", BEFORE, 3),
            ))


if __name__ == "__main__":
    unittest.main()
