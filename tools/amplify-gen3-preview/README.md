# Isolated Amplify Gen 3 compatibility preview

Production still uses Amplify Hosting `WEB`, a Next.js static export, and independently
deployed Lambda/backend resources. Do **not** run `ampx pipeline-deploy`, repoint DNS,
change the production app, or add a new database or auth system. AWS's migration
guide says static sites with custom response headers and external reverse-proxy
rules must stay on Hosting until the relevant framework routes can be reproduced.
This fixture tests the first compatibility surface without copying production
customers, credentials, environment variables, or origins.

## Prepare and test

On an authorized checkout, with Python/PyYAML and Node 24+ available:
```bash
python3 tools/amplify-gen3-preview/test_prepare.py
python3 tools/amplify-gen3-preview/prepare.py --output /tmp/wecare-gen3-compat
cd /tmp/wecare-gen3-compat
npm install --package-lock-only --ignore-scripts
npm ci
npm run build
npm start -- --hostname 127.0.0.1 --port 4371
```

From the repository root in a second terminal, run
`python3 tools/amplify-gen3-preview/check_local.py`. The fixture disables
automatic slash redirects so the original API and authentication paths reach
the handlers directly. The probe checks GET and POST without following redirects.

The generator pins dependencies from the repository lockfile, translates every
currently supported `customHttp.yml` pattern preserving rule order and values,
and refuses unknown patterns and cache exceptions for private routes. The five
proxy paths rewrite to **synthetic local routes** only. The fixture is not the
real application's build or evidence of compatibility of live auth/payment APIs.

## Deploy isolated preview only, using the latest AWS CLI v2

[Official AI-agent instructions](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.md)
and [host migration guide](https://docs.aws.amazon.com/amplify/latest/userguide/migrate-app.html).

After the separate preview resource/role approval, verify the caller is the
approved AWS account using the existing authorized session. Do not copy tokens.
Check `aws amplifygen3 help` and `aws amplifygen3 app list` first. Reuse an existing
authorized compatibility app if one exists; otherwise, from the fixture folder:

```bash
aws amplifygen3 create --name wecare-gen3-compatibility
aws amplifygen3 deploy
```

Use the CLI's returned preview URL, never the production domain. Do not select
production or create backend resources. If the platform requires a broader role
or new billable service, stop and request scoped approval.

## Preview acceptance (not production acceptance)

- Verify actual HTTP headers on the default page, hashed Next assets, media,
  versioned fonts, Nano Climate exceptions, and Apple association path. Test
  matching and precedence; do not infer deployed header parity from config.
- Use synthetic GET/POST to the five mock paths and verify path/query handling,
  status, body and no-store for private routes. No customer messages or orders.
- Validate redirects (including the four Dastavez rules) and missing-page behavior
  against the actual current Hosting rules. The fixture intentionally does not
  implement the production fallback or external origins.
- Verify the actual application SSR build and the static export-dependent build
  scripts, public SEO, mobile exports, security headers, same-site cookies,
  authentication/authorization, payment, checkout, Workspace, Flight, and
  public-route tests with approved synthetic sessions. These are separate gates.
- Prove exact protected commit deployment and preserve the existing CodeBuild
  release contract, Lambda alias parity, backend credentials, and security alarms.
  Do not enable a new production release path without an independently reviewed
  plan; never migrate the domain directly during this fixture.
