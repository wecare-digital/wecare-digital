#!/usr/bin/env python3
import unittest

from qa_release_gate import authorize_hold_removal, check_qa
from require_release_ci import ReleaseGateError

HEAD = "a" * 40
OLD = "b" * 40
BEFORE = "2026-12-20T00:01:00Z"
MERGED = "2026-12-20T00:02:00Z"
AFTER = "2026-12-20T00:03:00Z"


def pr(title="Release change", labels=(), merged_at=None):
    return {"number": 7, "title": title, "labels": [{"name": label} for label in labels],
            "base": {"ref": "wecare.digital"},
            "head": {"sha": HEAD, "ref": "feature/release", "repo": {"full_name": "wecare-digital/wecare-digital"}},
            "merged_at": merged_at}


def comment(body, *, number=1, login="wecare-digital", edited=BEFORE):
    return {"id": number, "body": body, "author_association": "OWNER", "user": {"login": login},
            "created_at": BEFORE, "updated_at": edited}


def read_api(events=(), comments=()):
    return lambda path: list(events if "/events?" in path else comments)


class QaReleaseGateTest(unittest.TestCase):
    def test_ordinary_pr(self):
        self.assertIn("no QA hold", check_qa(pr(), read=read_api()))

    def test_hold_beats_approval(self):
        with self.assertRaisesRegex(ReleaseGateError, "held by"):
            check_qa(pr(labels=["Do-Not-Merge"]),
                     read=read_api(comments=[comment(f"/qa-passed {HEAD}")]))

    def test_renamed_qa_pr_still_requires_approval(self):
        events = [{"event": "renamed", "rename": {"from": "[QA only] Preview"}}]
        with self.assertRaisesRegex(ReleaseGateError, "needs owner approval"):
            check_qa(pr(), read=read_api(events=events))

    def test_approval_is_tied_to_owner_and_exact_head(self):
        for approval in [comment(f"/qa-passed {OLD}"), comment(f"/qa-passed {HEAD}", login="other")]:
            with self.subTest(approval=approval), self.assertRaises(ReleaseGateError):
                check_qa(pr("[QA only] Preview"), read=read_api(comments=[approval]))
        self.assertIn(HEAD, check_qa(pr("QA-only preview"),
                                     read=read_api(comments=[comment(f"/qa-passed {HEAD}")])))

    def test_revocation_wins(self):
        with self.assertRaises(ReleaseGateError):
            check_qa(pr("QA-only preview"), read=read_api(comments=[
                comment(f"/qa-passed {HEAD}"), comment(f"/qa-revoke {HEAD}", number=2)
            ]))

    def test_post_merge_approval_edit_does_not_count(self):
        with self.assertRaises(ReleaseGateError):
            check_qa(pr("QA-only preview", merged_at=MERGED),
                     read=read_api(comments=[comment(f"/qa-passed {HEAD}", edited=AFTER)]))

    def test_hold_removed_after_merge_does_not_count(self):
        events = [
            {"event": event, "label": {"name": "do-not-merge"}, "created_at": time, "id": i}
            for i, (event, time) in enumerate([("labeled", BEFORE), ("unlabeled", AFTER)])
        ]
        with self.assertRaisesRegex(ReleaseGateError, "held when it merged"):
            check_qa(pr(merged_at=MERGED),
                     read=read_api(events, [comment(f"/qa-passed {HEAD}")]))

    def test_release_command_counts_as_approval(self):
        release = comment(f"/qa-release {HEAD}")
        self.assertIn(HEAD, check_qa(pr("QA-only preview"), read=read_api(comments=[release])))
        with self.assertRaisesRegex(ReleaseGateError, "held by"):
            check_qa(pr(labels=["do-not-merge"]), read=read_api(comments=[release]))

    def test_only_current_unedited_owner_release_authorizes_hold_removal(self):
        release = comment(f"/qa-release {HEAD}")
        held = pr(labels=["do-not-merge"])
        self.assertIn(HEAD, authorize_hold_removal(held, 1, read=read_api(comments=[release])))
        for comments in (
            [comment(f"/qa-passed {HEAD}")],
            [comment(f"/qa-release {HEAD}", edited=AFTER)],
            [comment(f"/qa-release {OLD}")],
            [release, comment(f"/qa-revoke {HEAD}", number=2)],
        ):
            with self.subTest(comments=comments), self.assertRaises(ReleaseGateError):
                authorize_hold_removal(held, 1, read=read_api(comments=comments))

    def test_release_command_cannot_clear_a_later_hold(self):
        held = pr(labels=["do-not-merge"])
        history = [{"event": "labeled", "label": {"name": "do-not-merge"}, "created_at": AFTER}]
        with self.assertRaisesRegex(ReleaseGateError, "held after"):
            authorize_hold_removal(held, 1, read=read_api(history, [comment(f"/qa-release {HEAD}")]))

    def test_removed_hold_still_needs_qa(self):
        events = [
            {"event": event, "label": {"name": "do-not-merge"}, "created_at": BEFORE, "id": i}
            for i, event in enumerate(["labeled", "unlabeled"])
        ]
        with self.assertRaisesRegex(ReleaseGateError, "needs owner approval"):
            check_qa(pr(), read=read_api(events))
        self.assertIn(HEAD, check_qa(pr(), read=read_api(events, [comment(f"/qa-passed {HEAD}")])))


if __name__ == "__main__":
    unittest.main()
