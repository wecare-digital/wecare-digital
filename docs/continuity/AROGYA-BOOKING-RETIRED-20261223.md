# Arogya booking backend retired (23 Dec 2026)

Owner decision: the Arogya booking backend is not needed.

- Removed from the repo: Lambda `wecare-arogya-booking` source, `amplify/infra/arogya-booking.json`, `scripts/build_arogya_booking.py`, its steps in `scripts/auto_release.py` and `scripts/stage_backend_packages.py`, its IAM statements in `amplify/infra/release-automation.json`, the booking form, API client and endpoint config, and the checks that asserted them.
- The Arogya Yatra pages stay as content. The request form is replaced by the existing WhatsApp contact link (`WHATSAPP_CONTACT_URL`).
- AWS: stack `wecare-arogya-booking` (Lambda, Function URL, role, log group, table `wecare-arogya-bookings`) was backed up and deleted after the table was confirmed empty (0 items). Backups: `s3://wecare-digital-get/secure/d/internal/operations/arogya-booking-retire/`.
- Not part of this change: the Apollo secret `wecare/arogya/apollo` and KMS key 95369e23 keep their existing scheduled deletion. The WhatsApp flow `arogya_yatra_appointment` is a separate feature.
- Older docs in `docs/continuity/` that mention `wecare-arogya-booking` are historical.
