#!/usr/bin/env python3
"""Fast, provider-free PR validation. Amplify still runs the complete release suite."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

import check_release_contracts as release

ROOT = Path(__file__).resolve().parents[1]

# The repository-wide ESLint baseline is clean. Keep this aligned with the
# empty per-file budget so every new warning fails the PR.
LINT_WARNING_CAP = 0

# Only independently scoped product tests are optional on another product's PR.
# Unknown checks, shared changes and all backend/infrastructure changes fail
# closed to the full suite. Authentication, payments and privacy checks remain.
PRODUCT_CHECKS = {
    "mattercount": frozenset({
        "check_mattercount_scope3.mjs",
        "check_mattercount_factor_governance.mjs",
        "check_mattercount_accounting.mjs",
        "check_mattercount_estimates.mjs",
        "check_mattercount_workbooks.mjs",
        "check_mattercount_programme.mjs",
        "check_mattercount_cbam_calculation.mjs",
        "check_mattercount_factor_matching.mjs",
        "check_mattercount_industrial.mjs",
        "check_mattercount_industrial_bulk.mjs",
        "check_mattercount_document_languages.mjs",
        "check_mattercount_cbam_certificates.mjs",
        "check_mattercount_industrial_automation.mjs",
    }),
    "climate": frozenset({
        "check_nano_climate_hero.mjs",
        "check_nano_climate_unified.mjs",
    }),
    "bharat": frozenset({
        "check_bharat_search.mjs",
        "check_bharat_hero_geography.mjs",
    }),
    "blog": frozenset({"check_blog_reading.mjs"}),
}
# Match only product-owned frontend paths, not shared UI, styles, configuration,
# API clients, test scripts, dependency files, or backend implementations.
PRODUCT_PATHS = {
    "mattercount": (
        "src/pages/atmos/mattercount.tsx", "src/components/mattercount/",
        "src/lib/mattercount/", "src/lib/mattercount/",
        "src/content/mattercountTools.ts",
    ),
    "climate": (
        "src/pages/atmos/nano-climate.tsx", "src/components/public/NanoClimateHistoryOffer.tsx",
    ),
    "bharat": (
        "src/pages/bharat-search/", "src/lib/bharatGeography.ts",
        "src/lib/bharatSearch.ts", "src/content/bharatSearch.json",
        "src/content/bharatSearchCatalogue.json", "src/content/bharatSearchHeroes.ts",
        "src/content/bharatStates.json",
    ),
    "blog": (
        "src/pages/blog/", "src/pages/post/", "src/lib/blog-reading.ts",
        "src/lib/blog-card-index.ts", "src/lib/blog-index-props.ts",
    ),
    "public-product": (
        "src/pages/aastha/", "src/pages/dastavez/", "src/pages/elsewhere/",
        "src/pages/hunar/", "src/pages/niji-setu/", "src/pages/anew.tsx",
        "src/pages/expo-week.tsx", "src/pages/hilos/", "src/pages/udyam-bids.tsx",
        "src/pages/get-kosh.tsx",
    ),
}
# Keep the current Python commerce/auth/privacy contracts on scoped source PRs,
# as well as the staff-session and legal checks that live outside release.CHECKS.
# Full release still additionally verifies recovery and release infrastructure.
SCOPED_PYTHON = (
    "check_get_private_operational_roots.py",
    "test_amplify_revision.py",
    "check_gst_export.py",
    "check_catalogue_display_skus.py",
    "check_catalogue_express49.py",
    "check_shop_unified_pricing.py",
    "check_native_catalogue_admin.py",
    "check_public_asset_audit.py",
    "check_website_single_item.py",
    "check_website_flow_forms.py",
    "check_staff_persistent_session.py",
    "check_website_auth.py",
    "check_website_required_details.py",
    "check_customer_profile_sparse_indexes.py",
    "check_storefront_catalog_paging.py",
    "check_storefront_catalog_publication.py",
    "check_waba_catalog_connection.py",
    "check_workspace_settings.py",
    "check_payflow_evidence.py",
    "check_item_process_contracts.py",
    "check_f002_leave_review.py",
    "check_travel_abuse_contracts.py",
    "check_travel_share_contracts.py",
)
CORE_NODE = frozenset({
    "check_ci_minimal.cjs", "check_gitignore_safety.cjs",
    "check_production_data_safety.cjs", "check_payflow_release_safety.cjs",
    "check_legal_acceptance_contracts.cjs", "check_checkout_acceptance_contracts.cjs", "check_checkout_routes.mjs",
    "check_product_data_policies.mjs", "check_public_native_links.mjs",
    "check_public_blog_request_gate.mjs", "check_mattercount_cloud.mjs",
    "check_mattercount_records.mjs", "check_nano_climate_build_flags.mjs",
})


def run(*args: str) -> None:
    print("== " + " ".join(args) + " ==", flush=True)
    subprocess.run(args, cwd=ROOT, check=True)


def lint_with_cap(cap: int = LINT_WARNING_CAP) -> None:
    # Full-repo lint, so a new warning in any file counts against the cap.
    command = [str(ROOT / "node_modules/.bin/eslint"), ".", "--format", "json"]
    print("== " + " ".join(command) + f" (warning cap {cap}) ==", flush=True)
    proc = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
    try:
        results = json.loads(proc.stdout)
        errors = sum(item["errorCount"] for item in results)
        warnings = sum(item["warningCount"] for item in results)
    except (ValueError, KeyError, TypeError):
        sys.stderr.write(proc.stderr[-5000:])
        raise SystemExit("ESLint did not produce a readable report; refusing.")
    print(f"ESLint: {errors} error(s), {warnings} warning(s), cap {cap}", flush=True)
    if errors or proc.returncode not in (0, 1):
        sys.stderr.write(proc.stderr[-5000:])
        raise SystemExit(f"ESLint reported {errors} error(s) (exit {proc.returncode}).")
    if warnings > cap:
        for item in results:
            for message in item.get('messages', []):
                if message.get('severity') == 1:
                    print(f"{item['filePath']}:{message.get('line')}: {message.get('ruleId')}: {message.get('message')}", flush=True)
        raise SystemExit(
            f"ESLint warnings rose to {warnings}, above the cap of {cap} "
            "(LINT_WARNING_CAP in scripts/check_pr_contracts.py). Fix the new warnings.")
    if warnings < cap:
        print(f"Warnings are {cap - warnings} below the cap; lower LINT_WARNING_CAP to {warnings}.",
              flush=True)


def note_only(path: str) -> bool:
    return (path.startswith("docs/continuity/") and
            Path(path).suffix in {".md", ".json", ".jsonl"})


def product_for(path: str) -> str | None:
    # File prefixes have a deliberate extension boundary.
    if re.fullmatch(r"src/components/NanoClimate[A-Za-z0-9.]*\.(?:ts|tsx)", path):
        return "climate"
    if re.fullmatch(r"src/lib/nanoClimate[A-Za-z0-9]*\.ts", path):
        return "climate"
    for product, patterns in PRODUCT_PATHS.items():
        if any(path.startswith(p) if p.endswith("/") else path == p for p in patterns):
            return product
    return None


def classify(paths: list[str]) -> frozenset[str]:
    if not paths:
        return frozenset({"full"})
    scopes = {product_for(path) for path in paths if not note_only(path)}
    if None in scopes:
        return frozenset({"full"})
    return frozenset(scopes or {"notes"})


def selected_node(scopes: frozenset[str]) -> tuple[str, ...]:
    if "full" in scopes:
        return release.CHECKS
    skipped = set().union(*(names for product, names in PRODUCT_CHECKS.items()
                            if product not in scopes))
    result = tuple(name for name in release.CHECKS if name not in skipped)
    if not CORE_NODE.issubset(result):
        raise RuntimeError("Scoped CI would omit a mandatory safety check")
    return result


def changes(base: str) -> list[str]:
    if not re.fullmatch(r"[0-9a-f]{40}", base):
        raise ValueError("Expected an exact base commit SHA")
    parent = subprocess.check_output(
        ["git", "rev-parse", "HEAD^1"], cwd=ROOT, text=True
    ).strip()
    if parent != base:
        raise ValueError(
            f"base moved: merge commit parent {parent[:12]} is not the expected base {base[:12]}; "
            "PR validation requires the verified synthetic merge commit, so CI must re-run on the current base"
        )
    # Include both sides of renames, deletions, and type changes.
    output = subprocess.check_output(
        ["git", "diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"],
        cwd=ROOT,
    )
    return [os.fsdecode(path) for path in output.split(b"\0") if path]


def validate_notes(paths: list[str]) -> None:
    for name in paths:
        if not note_only(name):
            continue
        path = ROOT / name
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise ValueError("Continuity records must be regular files")
        if not path.exists():
            continue
        if path.suffix == ".json":
            json.loads(path.read_text(encoding="utf-8"))
        elif path.suffix == ".jsonl":
            for line in path.read_text(encoding="utf-8").splitlines():
                if line.strip():
                    json.loads(line)


def check_changed_sources(paths: list[str]) -> None:
    # Syntax-check edited backend and tooling sources without importing providers.
    for name in paths:
        path = ROOT / name
        if not path.is_file() or path.is_symlink():
            continue
        if path.suffix == ".py":
            compile(path.read_bytes(), name, "exec")
        elif (name.startswith(("scripts/", "amplify/functions/")) and
              path.suffix in {".js", ".mjs", ".cjs"}):
            run("node", "--check", name)
    code_paths = [name for name in paths if not note_only(name)]
    # TS configuration deliberately excludes Lambda source. A backend-only PR
    # runs the complete provider-free release contracts, not unrelated web lint.
    if code_paths and all(name.startswith("amplify/functions/") for name in code_paths):
        return
    run("npm", "run", "typecheck")
    if {"eslint.config.mjs", "package.json", "package-lock.json"}.intersection(paths):
        lint_with_cap()
        return
    targets = [name for name in code_paths
               if name.startswith(("src/", "packages/", "shared/"))
               and Path(name).suffix in {".ts", ".tsx", ".js", ".jsx"}
               and (ROOT / name).is_file()]
    # No shell or interpolated commands. The cap needs the whole-repo total.
    if targets:
        lint_with_cap()


def self_test() -> None:
    assert classify(["docs/continuity/SESSION-HANDOFF.md"]) == {"notes"}
    assert classify(["docs/continuity/notes.py"]) == {"full"}
    assert classify([]) == {"full"}
    assert classify(["src/pages/aastha/vidhi.tsx"]) == {"public-product"}
    assert classify(["src/components/NanoClimateLive.helpers.ts"]) == {"climate"}
    assert classify(["src/lib/mattercount/scope3.ts"]) == {"mattercount"}
    assert classify(["src/pages/blog/index.tsx", "src/pages/bharat-search/ip.tsx"]) == {"blog", "bharat"}
    assert classify(["src/pages/aastha/vidhi.tsx", "src/pages/_app.tsx"]) == {"full"}
    assert classify(["amplify/functions/auth/website-auth/handler.py"]) == {"full"}
    assert classify(["amplify/functions/core/vayulok-environment/handler.py"]) == {"full"}
    assert classify([".github/workflows/ci.yml"]) == {"full"}
    assert classify(["scripts/check_release_contracts.py"]) == {"full"}
    assert classify(["package-lock.json"]) == {"full"}
    assert classify(["docs/design/nano-climate/historical-report-sample.html"]) == {"full"}
    optional = set().union(*PRODUCT_CHECKS.values())
    assert optional.issubset(release.CHECKS)
    assert not optional.intersection(CORE_NODE)
    assert selected_node(frozenset({"full"})) == release.CHECKS
    climate = selected_node(frozenset({"climate"}))
    assert CORE_NODE.issubset(climate) and PRODUCT_CHECKS["climate"].issubset(climate)
    assert not PRODUCT_CHECKS["mattercount"].intersection(climate)
    print("PR scope and mandatory-check selection self-tests passed.", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base")
    parser.add_argument("--plan", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    self_test()
    if args.self_test:
        return
    if not args.base:
        parser.error("--base is required for PR validation")
    paths = changes(args.base)
    scopes = classify(paths)
    # A symlink or unusual file type must never select the no-install path.
    if any((ROOT / name).is_symlink() for name in paths):
        scopes = frozenset({"full"})
    needs_deps = scopes != {"notes"}
    print(json.dumps({"scope": sorted(scopes), "changed_paths": len(paths),
                      "needs_deps": needs_deps}), flush=True)
    if args.plan:
        if output := os.environ.get("GITHUB_OUTPUT"):
            with open(output, "a", encoding="utf-8") as stream:
                stream.write("needs_deps=" + str(needs_deps).lower() + "\n")
        return
    validate_notes(paths)
    # A PR built on a stale copy must not silently undo work already merged (#3619 undid #3616).
    run(sys.executable, "scripts/check_stale_revert.py", "--base", args.base)
    # Current route registration, generic 404 and protected commerce routes,
    # not a historical URL redirect registry.
    run("node", "scripts/check-retired-public-pages.cjs")
    if scopes == {"notes"}:
        run("node", "scripts/check_ci_minimal.cjs")
        run("node", "scripts/check_gitignore_safety.cjs")
        return
    check_changed_sources(paths)
    # F009 cutover: exercise the explicit provider-free regression suite before
    # a production merge; other PRs keep their existing check selection.
    if "tests/python/core/test_travel_f009.py" in paths:
        run(sys.executable, "-m", "pytest", "-q", "tests/python/core/test_travel_f009.py")
    # Platform hub: offline suite (no network, no credentials) whenever the hub, its tests or its stack change.
    if any(path.startswith(("amplify/functions/integrations/platform-hub/", "tests/python/platform_hub/",
                            "scripts/platform_hub.py", "infra/platform-hub.yml",
                            "scripts/package_platform_hub.py", "amplify/functions/integrations/google-mcp/",
                            "tests/python/integrations/")) for path in paths):
        run(sys.executable, "-m", "pytest", "-q", "tests/python/platform_hub")
        run(sys.executable, "-m", "pytest", "-q", "tests/python/integrations")
    # Never install the OpenAI pixel twice (site loader + GTM tag double-counts conversions).
    if any(path.startswith(("src/", "amplify/functions/integrations/platform-hub/", "tests/python/platform_hub/",
                            "scripts/platform_hub.py", "infra/platform-hub.yml", "scripts/package_platform_hub.py"))
           or path == "scripts/check_openai_pixel_single_install.py" for path in paths):
        run(sys.executable, "scripts/check_openai_pixel_single_install.py")
    if "full" in scopes:
        run(sys.executable, "scripts/check_release_contracts.py")
        return
    for name in selected_node(scopes):
        run("node", "scripts/" + name)
    run("node", "tools/audit/legalcheck.js")
    run("node", "scripts/check_staff_persistent_session.cjs")
    for name in SCOPED_PYTHON:
        run(sys.executable, "scripts/" + name)
    run(sys.executable, "scripts/checkout_release_check.py", "--source-only")


if __name__ == "__main__":
    main()
