"""Unit tests for the release automation trigger Lambda retry guard."""
import importlib.util
import os
import sys
from pathlib import Path
from unittest import mock

SOURCE = Path(__file__).resolve().parents[2] / "amplify/infra/release-automation-trigger.py"
ENV = {"APP_ID": "app", "BRANCH": "wecare.digital", "PROJECT": "proj", "TOPIC_ARN": "arn:topic",
       "AWS_DEFAULT_REGION": "us-east-1"}


def load():
    fake = mock.MagicMock()
    with mock.patch.dict(os.environ, ENV), mock.patch.dict(sys.modules, {"boto3": fake}):
        spec = importlib.util.spec_from_file_location("release_trigger", SOURCE)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    return module


def setup(jobs, steps=(), commit="c1"):
    m = load()
    m.amplify = mock.MagicMock()
    m.sns = mock.MagicMock()
    m.amplify.list_jobs.return_value = {"jobSummaries": jobs}
    m.amplify.get_job.return_value = {"job": {"summary": {"commitId": commit}, "steps": [
        {"statusReason": r} for r in steps]}}
    m.amplify.start_job.return_value = {"jobSummary": {"jobId": "new"}}
    return m


def test_transient_first_failure_retries_once_without_alert():
    m = setup([{"jobId": "5", "commitId": "c1"}, {"jobId": "4", "commitId": "c0"}], ["Build timed out"])
    m.maybe_retry("5")
    m.amplify.start_job.assert_called_once()
    m.sns.publish.assert_not_called()


def test_second_failure_for_same_commit_is_not_retried_even_without_job_type():
    m = setup([{"jobId": "6", "commitId": "c1"}, {"jobId": "5", "commitId": "c1"}], ["Build timed out"])
    m.maybe_retry("6")
    m.amplify.start_job.assert_not_called()
    m.sns.publish.assert_called_once()


def test_deterministic_failure_is_not_rebuilt_and_notifies():
    m = setup([{"jobId": "5", "commitId": "c1"}], ["npm run build failed: Type error"])
    m.maybe_retry("5")
    m.amplify.start_job.assert_not_called()
    m.sns.publish.assert_called_once()


def test_newer_job_means_no_retry_and_no_alert():
    m = setup([{"jobId": "6", "commitId": "c2"}, {"jobId": "5", "commitId": "c1"}], ["timeout"])
    m.maybe_retry("5")
    m.amplify.start_job.assert_not_called()
    m.sns.publish.assert_not_called()


def test_missing_commit_id_fails_safe_with_notification():
    m = setup([{"jobId": "5"}], ["timeout"], commit=None)
    m.maybe_retry("5")
    m.amplify.start_job.assert_not_called()
    m.sns.publish.assert_called_once()


def test_handler_routes_failed_amplify_event():
    m = setup([{"jobId": "5", "commitId": "c1"}], ["throttled"])
    m.handler({"source": "aws.amplify", "detail": {"appId": "app", "branchName": "wecare.digital",
                                                  "jobStatus": "FAILED", "jobId": "5"}}, None)
    m.amplify.start_job.assert_called_once()


def test_embedded_template_code_matches_source():
    import json
    template = json.loads((SOURCE.parent / "release-automation.json").read_text())
    assert template["Resources"]["TriggerFunction"]["Properties"]["Code"]["ZipFile"] == SOURCE.read_text()
