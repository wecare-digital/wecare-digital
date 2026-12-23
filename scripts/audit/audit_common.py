"""Shared helpers for the read-only platform audit scripts.

Rules: describe/list/get calls only; never print or persist secret values.
"""
import argparse, json, os, re, sys, datetime
import boto3
from botocore.config import Config

REGION = "us-east-1"
ACCOUNT = "775261844268"
API_ID = "zllr9lrg7j"
CFG = Config(retries={"max_attempts": 10, "mode": "adaptive"}, region_name=REGION)

def parser(desc):
    p = argparse.ArgumentParser(description=desc)
    p.add_argument("--profile", default=os.environ.get("AWS_PROFILE", "wecare-admin"))
    p.add_argument("--out", default="/tmp/audit-out")
    return p

def session(profile):
    return boto3.Session(profile_name=profile, region_name=REGION)

def client(sess, name):
    return sess.client(name, config=CFG)

def save(out, name, data):
    os.makedirs(out, exist_ok=True)
    path = os.path.join(out, name)
    with open(path, "w") as f:
        json.dump(data, f, indent=1, default=str, sort_keys=True)
    return path

_PATTERNS = [re.compile(p) for p in (
    r"EAA[A-Za-z0-9]{20,}", r"sk-[A-Za-z0-9_\-]{20,}", r"gh[pousr]_[A-Za-z0-9]{20,}",
    r"github_pat_[A-Za-z0-9_]{20,}", r"AKIA[0-9A-Z]{16}", r"rzp_(live|test)_[A-Za-z0-9]{6,}",
    r"Bearer\s+[A-Za-z0-9._\-]{20,}")]

def scrub(text):
    s = str(text)
    for p in _PATTERNS:
        s = p.sub("[REDACTED]", s)
    return s

def paginate(c, op, key, **kw):
    for page in c.get_paginator(op).paginate(**kw):
        for x in page.get(key, []):
            yield x

def today():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
