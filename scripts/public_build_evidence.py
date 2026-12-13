#!/usr/bin/env python3
"""Keep source-revision evidence outside the published Next export."""
import argparse
import json
import os
import re
from html.parser import HTMLParser
from pathlib import Path

SHA = re.compile(r"[0-9a-f]{40}\Z")
BUILD_ID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")


class HomeData(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.count = 0
        self.inside = False
        self.data = []

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self.inside = dict(attrs).get("id") == "__NEXT_DATA__"
            if self.inside:
                self.count += 1

    def handle_data(self, data):
        if self.inside:
            self.data.append(data)

    def handle_endtag(self, tag):
        if tag == "script":
            self.inside = False


def home_build_id(root):
    root = Path(root).resolve(strict=True)
    home = (root / "index.html").resolve(strict=True)
    if not home.is_relative_to(root) or not home.is_file():
        raise ValueError("Home HTML escapes the static export")
    parser = HomeData()
    parser.feed(home.read_text(encoding="utf-8"))
    parser.close()
    if parser.count != 1:
        raise ValueError("Expected one Home __NEXT_DATA__ block")
    build_id = json.loads("".join(parser.data)).get("buildId")
    if not isinstance(build_id, str) or not BUILD_ID.fullmatch(build_id):
        raise ValueError("Invalid Next build identifier")
    return build_id


def outside(root, evidence):
    root = Path(root).resolve(strict=True)
    file = Path(evidence).resolve()
    if file.is_relative_to(root):
        raise ValueError("Build evidence must remain outside the public export")
    return file


def write_evidence(root, revision, output):
    if not SHA.fullmatch(revision or ""):
        raise ValueError("Expected a full Git commit SHA")
    root = Path(root).resolve(strict=True)
    legacy = root / "revision.txt"
    if legacy.exists() or legacy.is_symlink():
        raise ValueError("Public revision marker must not exist")
    target = outside(root, output)
    value = {"revision": revision, "buildId": home_build_id(root)}
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump(value, stream)
        stream.write("\n")
    return value


def verify_evidence(root, expected, file):
    if not SHA.fullmatch(expected or ""):
        raise ValueError("Expected a full Git commit SHA")
    value = json.loads(outside(root, file).read_text(encoding="utf-8"))
    if value.get("revision") != expected:
        raise ValueError("Export revision mismatch")
    if value.get("buildId") != home_build_id(root):
        raise ValueError("Export build identifier mismatch")
    return value


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export-dir", required=True)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    write_evidence(args.export_dir, args.revision, args.output)
