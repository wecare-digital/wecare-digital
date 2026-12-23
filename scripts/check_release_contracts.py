#!/usr/bin/env python3
"""Run provider-free release checks shared by GitHub Verify and Amplify."""
from pathlib import Path
import json
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
CHECKS = (
    "check_ci_minimal.cjs",
    "check_gitignore_safety.cjs",
    "check_public_sitemap_policy.mjs",
    "check_action_ui_contracts.cjs",
    "check_payment_no_manual_recovery.cjs",
    "check_profile_subscribe_only.cjs",
    "check_verification_schedule.cjs",
    "check_contextual_feedback.cjs",
    "check_foundation_legacy_ratchet.cjs",
    "check_workspace_navigation.mjs",
    "check_workspace_controls.mjs",
    "check_form_consolidation.mjs",
    "check_bounded_search_reads.cjs",
    "check_unified_search_data_states.cjs",
    "check_api_deadline_lifecycle.cjs",
    "check_workspace_data_presentation.mjs",
    "check_workspace_dialogs.mjs",
    "check_overlay_stack.mjs",
    "check_data_tables.mjs",
    "check_display_formatting.mjs",
    "check_design_token_source.mjs",
    "check_public_progress_contract.cjs",
    "check_public_shelf.mjs",
    "check_public_control_shelf.mjs",
    "check_bharat_search.mjs",
    "check_bharat_hero_geography.mjs",
    "check_blog_reading.mjs",
    "check_public_blog_request_gate.mjs",
    "check_public_site_foundation.mjs",
    "check_public_catalogue_order.mjs",
    "check_product_catalogue_price.mjs",
    "check_site_language_batches.mjs",
    "check_export_link_review.mjs",
    "check_export_editorial_text.mjs",
    "check_public_controls_contract.cjs",
    "check_document_source.cjs",
    "check_intelligent_search.mjs",
    "check_public_presentation_contract.cjs",
    "check_home_palette.mjs",
    "check_neutral_status_contract.cjs",
    "check_public_design_reference.cjs",
    "check_ws_staff_access.mjs",
    "check_ws_order_links.mjs",
    "check_customer_order_history.mjs",
    "test_ws_claims.cjs",
    "test_ws_mount.mjs",
    "test_launch_qa_browser.mjs",
    "test_ws_migration.mjs",
    "check_public_experience_contract.cjs",
    "check_closing_band_motion.mjs",
    "check_public_customer_actions.cjs",
    "check_public_components_contract.cjs",
    "check_global_css_development.cjs",
    "check_checkout_fixture_static.mjs",
    "check_checkout_invoice_summary.cjs",
    "check_checkout_profile_layout.cjs",
    "check_public_acceptance_contracts.mjs",
    "check_google_attribution_hidden.mjs",
    "check_public_hero_trace.mjs",
    "check_nano_climate_build_flags.mjs",
    "check_nano_climate_hero.mjs",
    "check_nano_climate_unified.mjs",
    "check_unify_hero.mjs",
    "check_home_mobile_pilot.mjs",
    "check_public_initial_metrics.mjs",
    "check_cart_badge.mjs",
    "check_flight_merchant_errors.mjs",
    "check_flight_nearest.mjs",
    "check_flight_link.mjs",
    "check_flight_ask.mjs",
    "check_travel_share_ui.mjs",
    "check_flight_alerts.mjs",
    "check_flight_resume.mjs",
    "check_activities_foundation.mjs",
    "check_product_foundation.mjs",
    "check_travel_records_ui.mjs",
    "check_flight_reference.mjs",
    "check_flight_fallbacks.mjs",
    "check_production_data_safety.cjs",
    "check_whatsapp_typing_contract.cjs",
    "check_payflow_release_safety.cjs",
    "check_legal_acceptance_contracts.cjs",
    "check_consent_contracts.cjs",
    "check_checkout_acceptance_contracts.cjs",
    "check_product_data_policies.mjs",
    "check_braces_depth_guard.cjs",
    "check_checkout_routes.mjs",
    "acceptance/check_checkout_handoffs.mjs",
    "acceptance/check_vault_order_directory.mjs",
    "check_public_native_links.mjs",
    "check_unified_search_skin.cjs",
    "check_workspace_css_scope.cjs",
    "check_mattercount_cloud.mjs",
    "check_mattercount_scope3.mjs",
    "check_mattercount_records.mjs",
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
)


def main() -> int:
    files = sorted((ROOT / "amplify/functions").rglob("*.py"))
    if not files:
        raise SystemExit("No Lambda sources were found")
    for path in files:
        if "__pycache__" not in path.parts:
            compile(path.read_bytes(), str(path.relative_to(ROOT)), "exec")
    print(f"Compiled {len(files)} Python sources without imports.", flush=True)
    # ListBuildsForProject rejects SortOrder on a subsequent NextToken.
    # The release runner only consumes the latest first-page build IDs.
    template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
    release_spec = template["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]
    build_list = [line for line in release_spec.splitlines() if "aws codebuild list-builds-for-project --project-name wecare-release-automation" in line]
    assert len(build_list) == 1 and "--no-paginate" in build_list[0] and "--sort-order DESCENDING" in build_list[0], "Release build listing must not auto-paginate with SortOrder"
    # The exact existing CodeBuild ARN is stable; preserve explicit resource order.
    release_project = template["Resources"]["ReleaseProject"]["Properties"]
    trigger_role = template["Resources"]["TriggerRole"]
    trigger_statements = trigger_role["Properties"]["Policies"][0]["PolicyDocument"]["Statement"]
    project_statements = [item for item in trigger_statements if "codebuild:StartBuild" in item.get("Action", [])]
    assert release_project["Name"] == "wecare-release-automation" and trigger_role["DependsOn"] == "ReleaseProject"
    assert len(project_statements) == 1 and project_statements[0]["Resource"] == "arn:aws:codebuild:us-east-1:775261844268:project/wecare-release-automation"
    assert set(project_statements[0]["Action"]) == {"codebuild:StartBuild", "codebuild:ListBuildsForProject", "codebuild:BatchGetBuilds"}
    print("Release automation build-list pagination guard passed.", flush=True)
    print("== test_release_retry_budget.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_release_retry_budget.py")], cwd=ROOT, check=True)
    print("== test_release_train.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_release_train.py")], cwd=ROOT, check=True)
    print("== test_release_gate_evidence.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_release_gate_evidence.py")], cwd=ROOT, check=True)
    print("== test_docs_release_concurrency.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_docs_release_concurrency.py")], cwd=ROOT, check=True)
    print("== recovery target validation ==", flush=True)
    for mode in ("--plan", "--apply", "--verify"):
        for target in ("123", "abcdefgh1234", "１２３４５６７８９０１２", "775261844268"):
            invalid = subprocess.run(
                [sys.executable, str(ROOT / "scripts" / "recover_into_account.py"),
                 mode, "--target-account", target],
                cwd=ROOT, capture_output=True, text=True,
            )
            assert invalid.returncode == 2 and "separate, explicitly chosen 12-digit AWS account" in invalid.stderr, (
                mode, target, invalid.returncode, invalid.stderr
            )
    print("== test_primary_backup_verification.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_primary_backup_verification.py")], cwd=ROOT, check=True)
    print("== test_bulk_job_model.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_bulk_job_model.py")], cwd=ROOT, check=True)
    print("== test_cognito_message_log_policy.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_cognito_message_log_policy.py")], cwd=ROOT, check=True)
    print("== test_heartbeat_alarms.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_heartbeat_alarms.py")], cwd=ROOT, check=True)
    print("== test_release_payment_watch.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_release_payment_watch.py")], cwd=ROOT, check=True)
    print("== test_auto_merge_repair.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_auto_merge_repair.py")], cwd=ROOT, check=True)
    print("== test_checkout_fixture_payment_sdk.mjs ==", flush=True)
    subprocess.run(["node", str(ROOT / "scripts" / "test_checkout_fixture_payment_sdk.mjs")], cwd=ROOT, check=True)
    print("== test_paid_contact_lock.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_paid_contact_lock.py")], cwd=ROOT, check=True)
    print("== test_ws_partner_routes.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_ws_partner_routes.py")], cwd=ROOT, check=True)
    print("== check_f001_subscribe.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_f001_subscribe.py")], cwd=ROOT, check=True)
    print("== test_staff_record_search.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_staff_record_search.py")], cwd=ROOT, check=True)
    print("== test_route_audit_contract.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_route_audit_contract.py")], cwd=ROOT, check=True)
    print("== test_api_authorization_drift.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_api_authorization_drift.py")], cwd=ROOT, check=True)
    print("== test_lambda_auth_hardening.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_lambda_auth_hardening.py")], cwd=ROOT, check=True)
    print("== test_shared_role_network_guard.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_shared_role_network_guard.py")], cwd=ROOT, check=True)
    print("== test_cross_account_copy_verification.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_cross_account_copy_verification.py")], cwd=ROOT, check=True)
    print("== check_get_private_operational_roots.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts/check_get_private_operational_roots.py")], cwd=ROOT, check=True)
    print("== test_amplify_revision.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_amplify_revision.py")], cwd=ROOT, check=True)
    print("== test_arogya_retirement.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_arogya_retirement.py")], cwd=ROOT, check=True)
    print("== test_release_exact_commit.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_release_exact_commit.py")], cwd=ROOT, check=True)
    for name in CHECKS:
        print(f"== {name} ==", flush=True)
        subprocess.run(["node", str(ROOT / "scripts" / name)], cwd=ROOT, check=True)
    print("== legalcheck.js ==", flush=True)
    subprocess.run(["node", str(ROOT / "tools" / "audit" / "legalcheck.js")], cwd=ROOT, check=True)
    print("== check_gst_export.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_gst_export.py")], cwd=ROOT, check=True)
    print("== check_catalogue_display_skus.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_catalogue_display_skus.py")],
                   cwd=ROOT, check=True)
    print("== check_catalogue_express49.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_catalogue_express49.py")], cwd=ROOT, check=True)
    print("== check_shop_unified_pricing.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_shop_unified_pricing.py")], cwd=ROOT, check=True)
    print("== check_native_catalogue_admin.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_native_catalogue_admin.py")],
                   cwd=ROOT, check=True)
    for name in ("check_catalog_media_missing.py", "check_catalog_read_alias.py"):
        print(f"== {name} ==", flush=True)
        subprocess.run([sys.executable, str(ROOT / "scripts" / name)], cwd=ROOT, check=True)
    print("== check_public_asset_audit.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_public_asset_audit.py")],
                   cwd=ROOT, check=True)
    print("== check_website_single_item.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_website_single_item.py")],
                   cwd=ROOT, check=True)
    print("== check_website_flow_forms.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_website_flow_forms.py")],
                   cwd=ROOT, check=True)
    print("== check_staff_persistent_session.cjs ==", flush=True)
    subprocess.run(["node", str(ROOT / "scripts/check_staff_persistent_session.cjs")], cwd=ROOT, check=True)
    print("== check_staff_persistent_session.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts/check_staff_persistent_session.py")], cwd=ROOT, check=True)
    print("== check_website_auth.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_website_auth.py")],
                   cwd=ROOT, check=True)
    print("== check_website_required_details.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_website_required_details.py")], cwd=ROOT, check=True)
    print("== check_customer_profile_sparse_indexes.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_customer_profile_sparse_indexes.py")],
                   cwd=ROOT, check=True)
    print("== check_storefront_catalog_paging.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_storefront_catalog_paging.py")],
                   cwd=ROOT, check=True)
    print("== check_storefront_catalog_publication.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_storefront_catalog_publication.py")],
                   cwd=ROOT, check=True)
    print("== check_waba_catalog_connection.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_waba_catalog_connection.py")],
                   cwd=ROOT, check=True)
    print("== check_workspace_settings.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_workspace_settings.py")],
                   cwd=ROOT, check=True)
    print("== check_payflow_evidence.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_payflow_evidence.py")], cwd=ROOT, check=True)
    print("== check_item_process_contracts.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_item_process_contracts.py")], cwd=ROOT, check=True)
    print("== check_f002_leave_review.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_f002_leave_review.py")], cwd=ROOT, check=True)
    print("== check_travel_abuse_contracts.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_travel_abuse_contracts.py")], cwd=ROOT, check=True)
    print("== check_travel_share_contracts.py ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "check_travel_share_contracts.py")], cwd=ROOT, check=True)
    # Keep the same provider-free acceptance cases on Amplify's Python 3.10
    # without adding pytest or changing the production dependency set.
    print("== test_website_request_replies.py (offline acceptance) ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts/acceptance/test_website_request_replies.py")],
                   cwd=ROOT, check=True)
    print("== checkout_release_check.py --source-only ==", flush=True)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "checkout_release_check.py"), "--source-only"],
                   cwd=ROOT, check=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
