#!/usr/bin/env python3
"""Generate an isolated Amplify Gen 3 SSR compatibility fixture, not a production app.

The production site remains a static export. This tool does not invoke AWS,
create a backend, copy credentials, connect live origins or modify source.
Unknown header patterns fail closed instead of losing caching/security rules.
"""
import argparse
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]


def next_source(pattern):
    """Translate only the forms currently used in customHttp.yml."""
    if pattern == "**/*":
        return "/:path*"
    if pattern == "/atmos/nano-climate*":
        return "/atmos/:asset(nano-climate[^/]*)"
    if pattern == "/vendor/global-public.*.css":
        return r"/vendor/:asset(global-public\.[^/]+\.css)"
    for suffix in ("/**/*", "/**"):
        if pattern.endswith(suffix):
            prefix = pattern[:-len(suffix)]
            if re.fullmatch(r"(?:/[A-Za-z0-9_.-]+)+", prefix):
                return prefix + "/:path*"
    if re.fullmatch(r"/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]*", pattern):
        return pattern
    raise ValueError(f"Unreviewed Hosting header pattern: {pattern!r}")


def translate(document):
    result = []
    if set(document) != {"customHeaders"} or not document["customHeaders"]:
        raise ValueError("Expected a nonempty Hosting customHeaders document")
    for rule in document["customHeaders"]:
        if set(rule) != {"pattern", "headers"} or not rule["headers"]:
            raise ValueError("Unreviewed header rule")
        names = set()
        for header in rule["headers"]:
            if (set(header) != {"key", "value"}
                    or not isinstance(header["value"], str)
                    or not isinstance(header["key"], str)
                    or header["key"].lower() in names):
                raise ValueError("Unreviewed or duplicate header")
            names.add(header["key"].lower())
        result.append({"source": next_source(rule["pattern"]), "headers": rule["headers"]})
    first = result[0]
    defaults = {h["key"].lower(): h["value"] for h in first["headers"]}
    if first["source"] != "/:path*" or "no-store" not in defaults.get("cache-control", ""):
        raise ValueError("Must preserve the fail-closed no-store default")
    for source in result[1:]:
        if source["source"] == "/:path*" or any(
            source["source"].startswith(prefix) for prefix in ("/api", "/auth", "/r/")
        ):
            raise ValueError("Review private-route cache overlap before migration")
    return result


def pinned_dependencies(lock):
    return {name: lock["packages"][f"node_modules/{name}"]["version"]
            for name in ("next", "react", "react-dom")}


MOCK_REWRITES = [
    {"source": "/get/:path*", "destination": "/gen3-mock/get/:path*"},
    {"source": "/r/:path*", "destination": "/gen3-mock/r/:path*"},
    {"source": "/api/:path*", "destination": "/gen3-mock/api/:path*"},
    {"source": "/auth/state", "destination": "/gen3-mock/auth/state"},
    {"source": "/auth/step", "destination": "/gen3-mock/auth/step"},
]

MOCK_HANDLER = """// No network, credentials, production data or outbound requests.
export const dynamic = 'force-dynamic';
async function respond(_request, { params }) {
  const { parts } = await params;
  return Response.json({ fixture: true, route: parts }, {
    headers: { 'Cache-Control': 'no-store, max-age=0, must-revalidate' }
  });
}
export { respond as GET, respond as POST };
"""


def prepare(root, output):
    import yaml  # PyYAML, used only by the isolated fixture generator.
    rules = translate(yaml.safe_load((root / "customHttp.yml").read_text()))
    deps = pinned_dependencies(json.loads((root / "package-lock.json").read_text()))
    config = (
        "// Generated from the current Hosting customHttp.yml. Preview only.\n"
        "export default {\n"
        "  trailingSlash: true,\n"
        "  skipTrailingSlashRedirect: true,\n"
        "  images: { unoptimized: true },\n"
        "  async headers() { return " + json.dumps(rules, indent=2) + "; },\n"
        "  async rewrites() { return { beforeFiles: " + json.dumps(MOCK_REWRITES, indent=2)
        + ", afterFiles: [], fallback: [] }; }\n};\n"
    )
    # Never overwrite an existing directory, in particular the repository root.
    output.mkdir(parents=True, exist_ok=False)
    files = {
        "package.json": json.dumps({
            "name": "wecare-amplify-gen3-compatibility-fixture",
            "private": True, "version": "0.0.0",
            "scripts": {"build": "next build", "start": "next start"},
            "engines": {"node": ">=24"}, "dependencies": deps,
        }, indent=2) + "\n",
        "next.config.mjs": config,
        "app/layout.js": "export default function Layout({ children }) { return <html lang='en'><body>{children}</body></html>; }\n",
        "app/page.js": "export default function Page() { return <main>WECARE.DIGITAL Gen 3 compatibility fixture (synthetic only)</main>; }\n",
        "app/gen3-mock/[...parts]/route.js": MOCK_HANDLER,
        ".gitignore": "node_modules/\n.next/\n.env*\n.secrets/\n",
    }
    for path, content in files.items():
        target = output / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
    return {"header_rules": len(rules), "mock_rewrites": len(MOCK_REWRITES),
            "dependencies": deps, "output": str(output)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True, help="New, empty fixture directory")
    args = parser.parse_args()
    print(json.dumps(prepare(ROOT, args.output.resolve()), indent=2))
