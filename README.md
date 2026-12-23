# WECARE.DIGITAL

Source for the WECARE.DIGITAL website and its backend. The site is a statically exported Next.js app (`output: 'export'`, written to `out/`). The backend is AWS Lambda code, CloudFormation templates and provisioning scripts.

## Layout

| Path | Contents |
|---|---|
| `src/` | Next.js pages, components, styles and libraries |
| `content/`, `seo/`, `public/` | Page content, SEO data and static assets |
| `amplify/functions/` | Lambda handlers, shared `lambda_utils`, WhatsApp Flow JSON |
| `amplify/infra/`, `infra/` | CloudFormation templates for live infrastructure |
| `scripts/` | Build steps, release gates (`check_*`), deploy and provisioning scripts |
| `tests/` | Python and Node tests |
| `tools/` | Cloud QA, Gen 3 front door generator and other operator tooling |
| `ios/`, `android/`, `native/` | Capacitor native shells |

`amplify/README.md` explains why there is no Amplify Gen 2 backend.

## Build

Requires Node 24 or newer (`.nvmrc`) and Python 3 for the gate scripts.

```
npm ci
npm run typecheck
npm run lint
npm run build      # generates pages, runs next build, then verify:content
npm run dev        # local development
```

Python release gates install from `requirements-ci.txt` (hash-pinned).

## CI

`.github/workflows/ci.yml` runs on pull requests to `wecare.digital`. It calls `scripts/check_pr_contracts.py`, which picks the checks that apply to the changed files. `auto-merge.yml` and `auto-merge-repair.yml` handle merging.

## Deploy

The frontend is hosted on Amplify Gen 3 (`amplify.jsonc`, app `wecare-digital`, environment `production`) behind a CloudFront front door that routes `/api/*`, `/r/*`, `/auth/*` and `/get/*` to the backend. Lambdas are deployed separately by `scripts/deploy_all_lambdas.py` and the release automation CodeBuild flow.

- Amplify layout and backend ownership: `amplify/README.md`
- Cut-over, rollback and front door: `docs/runbooks/gen3-cutover.md`
- Release and on-call procedure: `docs/runbooks/ONCALL-RELEASE-RUNBOOK.md`, `docs/runbooks/ONCALL-RUNBOOK.md`

Deploys use AWS credentials from your own session; none are stored in the repo.

## Docs

| Location | Contents |
|---|---|
| `docs/runbooks/` | Operational runbooks |
| `docs/continuity/` | Status, routing policy and acceptance registers |
| `docs/design/foundation/` | Design system, tokens and component inventory |
| `docs/whatsapp/` | WhatsApp Flow register and integration standard |
| `docs/green-ledger/` | MatterCount (Green Ledger) design records |
| `SECURITY.md` | Security policy |
