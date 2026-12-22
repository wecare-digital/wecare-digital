# Meta / external documentation scraper — WECARE.DIGITAL
# Playwright + headless Chromium is far larger than the 250MB zip limit,
# so this Lambda is packaged as a container image (deploy via ECR).
#
# Build context is the repository root (see docs-scraper-deploy.yml) because
# handler.py imports amplify/functions/shared/lambda_utils.
# The generic Playwright image includes unused browser engines and multimedia
# packages. Use a smaller supported Debian/Python base and install only
# Chromium's headless shell and its required native dependencies.
# Stays on Debian 12 (bookworm). Debian 13 (trixie) was tried on 15 Dec 2026: it removes the
# krb5/glib findings but adds util-linux, cups and sqlite HIGH CVEs, and the ECR scan rated it
# 17 HIGH against bookworm's 12, so the release scan gate refused it (build b35).
# Remaining OS findings (checked 17 Dec 2026, trivy on a local arm64 build of this file):
# krb5 (libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 1.20.1-2+deb12u5) and
# libsqlite3-0 (3.40.1-2+deb12u2) are already the newest bookworm packages, and the Debian
# security tracker lists no newer bookworm version, so `apt-get upgrade` cannot clear them.
# libfontenc1 is purged below. Re-check the tracker for krb5 and sqlite3 before changing this
# base; only a newer Debian release carries fixes (trixie: krb5 1.21.3-5+deb13u2, sqlite
# 3.46.1-7+deb13u2) and that base was already refused by the scan gate (see above).
# Default to Docker's official ECR Public mirror; production supplies the private cache prefix.
# The digest stays literal so the release vulnerability gate can verify the exact base.
ARG DOCS_BASE_REGISTRY=public.ecr.aws/docker/library
FROM ${DOCS_BASE_REGISTRY}/python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /var/task

COPY amplify/functions/operations/docs-scraper/requirements.txt ./requirements.txt
# awslambdaric IS PINNED, and the pin is load-bearing rather than tidiness.
#
# It used to be unpinned. On 2026-09-28 at 15:38 UTC, AWS published awslambdaric
# 4.1.0 to PyPI as an sdist with NO wheels at all - 4.0.0 shipped nineteen files
# including manylinux2014_x86_64 wheels for cp39 through cp314; 4.1.0 shipped one
# tarball. The next build of this image started two and a half minutes later, pip
# selected 4.1.0, found nothing prebuilt, and fell back to compiling from source.
# That runs the sdist's scripts/preinstall.sh, which needs cmake, which this
# Playwright base image does not carry:
#
#   Error: cmake is not installed.
#   ERROR: Failed to build 'awslambdaric' when getting requirements to build wheel
#
# So an unpinned dependency turned a third party's release into a red deploy for
# this repository, with no change on our side. Nothing about the runner or the
# base image moved. Pinning to 4.0.0 - the newest release that publishes a
# manylinux x86_64 wheel - means pip installs a binary and never invokes a
# compiler, so the build does not depend on cmake being present.
#
# Before raising this pin, check that the target version actually publishes a
# wheel for this image's Python and architecture. If a future version is
# sdist-only by design, the alternative is `apt-get install -y cmake` above this
# line, which costs build time on every layer rebuild to gain nothing else.
RUN pip install --no-cache-dir --only-binary=awslambdaric -r requirements.txt awslambdaric==4.0.0 \
    && pip check

# Only install the headless Chromium variant used by the handler. The exact
# Playwright pin selects its matching browser. `--with-deps` also pulls in the Xvfb
# X server, which headless shell never starts; it is purged afterwards because it
# carried most of the remaining OS findings (xserver CVEs). Apply available OS security
# updates and remove apt caches; no runtime package downloads are required.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends libatomic1 \
    && python -m playwright install --with-deps --only-shell chromium \
    && chmod -R a+rX /ms-playwright \
    && apt-get purge -y --auto-remove xvfb xserver-common xfonts-scalable xfonts-utils libfontenc1 \
    && rm -rf /var/lib/apt/lists/*

# The Playwright dependency installer marks legacy X11 font utilities explicitly
# installed even after the unused Xvfb server is removed. Headless Chromium uses
# Fontconfig and scalable fonts instead. Fail the candidate build if removal
# breaks the exact installed browser, font rendering, or Python runtime.
# Do not remove Kerberos or SQLite libraries required by other dependencies.
RUN test "$(dpkg-query -W -f='${db:Status-Status}' fonts-liberation)" = installed \
    && ! dpkg-query -W -f='${db:Status-Status}' libfontenc1 2>/dev/null | grep -qx installed \
    && python -c "import sqlite3, boto3, bs4, lxml; assert sqlite3.connect(':memory:').execute('SELECT 1').fetchone()==(1,)" \
    && python -c "from playwright.sync_api import sync_playwright; p=sync_playwright().start(); b=p.chromium.launch(headless=True,args=['--no-sandbox','--disable-dev-shm-usage']); c=b.new_context(service_workers='block'); page=c.new_page(); page.route('**/*',lambda route: route.abort()); page.set_content('<html><body style=font-family:Arial><h1>Headless fixture</h1></body></html>'); assert page.locator('h1').inner_text()=='Headless fixture'; assert page.screenshot().startswith(bytes([137,80,78,71])); b.close(); p.stop(); print('DOCS_HEADLESS_SMOKE PASS synthetic-only')"

COPY amplify/functions/operations/docs-scraper/handler.py ./handler.py
COPY amplify/functions/shared/lambda_utils ./lambda_utils

ENTRYPOINT ["python", "-m", "awslambdaric"]
CMD ["handler.lambda_handler"]
