# amplify/

- `functions/**`: Lambda handler code, shared `lambda_utils`, flow JSON, Dockerfiles. Deployed by `scripts/deploy_all_lambdas.py` and `scripts/provision_*.py`.
- `infra/*.json`: CloudFormation templates for live infrastructure.

There is no Amplify Gen 2 backend. The `defineBackend`/`defineData`/`defineFunction` TypeScript definitions (`backend.ts`, `data/resource.ts`, `functions/**/resource.ts`, etc.) were never deployed and were removed; recover them from git history if needed. Amplify Hosting (Gen 3) serves the frontend only. Live tables are owned by `scripts/provision_*.py` and `infra/*.json`; `scripts/audit_data_model_drift.py --gate` checks that table names in code exist in the account.
