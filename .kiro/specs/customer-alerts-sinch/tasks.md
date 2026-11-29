# Tasks: customer alerts over Sinch India SMS and RCS

## Done in this change (not deployed)

- [x] 1. Audit existing call, message, SMS, RCS, worker, IAM and provider-policy code (design.md)
- [x] 2. `notifications/alerts.py`: registry, producer, processor, strict claims, cooldown,
      consent, loop rules, RCS classification, SSM reconciliation
- [x] 3. `notifications/sinch_sms.py`: text-only request builder; adapter refuses until a
      verified transport exists
- [x] 4. `notification-worker`: `action=alert`
- [x] 5. Producers: plivo-answer (inbound only), whatsapp-calling (Graph connect + SIP
      post-call), inbound-whatsapp, rcs-dlr, outbound-whatsapp (LIVE update with wamid)
- [x] 6. Remove WDBEEP and the old DLT keys everywhere (backend, UI, data model, scripts)
- [x] 7. Narrow provider-policy change for Sinch SMS
- [x] 8. IAM policy template and async failure destination
- [x] 9. Proposed RCS successors with the shared header (`rcs/templates/proposed/`)
- [x] 10. Tests (97, mocked) and live read-only reconciliation of SSM and RCS templates

## Blocked on the owner or Sinch

- [x] 11a. Push API v3.7 contract received; transport implemented (`sinch_sms.push_transport`)
- [ ] 11. Confirm with Sinch: IP whitelisting, `selfid`/`msgid` behaviour, DLR URL; and (endpoint, auth, request
      schema, DLT field names, DLR callback) and confirm WCDIGI, entity, both template
      bindings and chain 1715471547870811008 on the Sinch account
- [ ] 12. Store the credential in `wecare/sinch/sms` through the authorised entry workflow
- [x] 13a. Secrets Manager grant scoped to `wecare/sinch/sms-??????` (infra/notification-alerts-iam.yml)
- [ ] 13. Build the Sinch SMS DLR webhook (Push section 8.1) once Sinch confirms the callback setup
- [ ] 13b. Set `SINCH_SMS_TRANSPORT_ENABLED=true` and `NOTIF_ALERT_SMS_ENABLED=true` on the worker
- [ ] 14. Decide whether to add `sinchChainId` to the SSM parameter
- [ ] 15. Approve submitting `wecareivralert_v2` / `smsalert_v2`; read back as approved
- [ ] 16. Approve enabling TTL (`ttl`) on WebhookDedup (free; it is currently disabled)

## Release (each step needs explicit authorization)

- [ ] 17. Merge the PR
- [ ] 18. Deploy `infra/notification-alerts-iam.yml` (new stack `wecare-notification-alerts-iam`)
      and update `wecare-async-failure-destinations`
- [ ] 19. Deploy Lambdas from the merged commit: notification-worker, plivo-answer,
      whatsapp-calling, inbound-whatsapp, rcs-dlr, outbound-whatsapp, sms-aws
- [ ] 20. Remove retired env on plivo-answer (`POST_CALL_SMS_ENABLED`, `DLT_TEMPLATE_KEY`,
      `SMS_FUNCTION`) and `NOTIF_RCS_TEMPLATE_NAME` on whatsapp-calling; regenerate
      `config/lambda-env-manifest.json`
- [ ] 21. Enable RCS only: `NOTIF_ALERT_RCS_ENABLED=true` on the worker, then
      `NOTIF_ALERT_PRODUCER_ENABLED=true` on one producer at a time; one owner test call
- [ ] 22. Enable SMS after tasks 11-13: `NOTIF_ALERT_SMS_ENABLED=true`


## OAuth-only correction (staged)

- Historical WECARE code at eb995b998b0b4a90b85ed2b52b096678083fbb26 used
  `https://jumbo.aclgateway.com/v12/enterprises/messages.json`, bearer authorization,
  and a multi-message array. It describes a provisioned no-IP-whitelist route.
- The supplied Push v3.7 guide documents the v4 multi-JSON DLT placement (dpi on
  the envelope, dtm/tc per message). It does not establish the v12 DLT contract.
  The new adapter is a **candidate**, not a verified live provider contract.
- Before deployment/activation: obtain the v12 DLT and msgid semantics from Sinch;
  confirm WCDIGI and both registered templates; securely add `oauth_token` to
  `wecare/sinch/sms` (app_id or appid; oauth_host fixed to jumbo.aclgateway.com).
  Do not reuse portal/RCS credentials or the Push password as an OAuth token.
- Keep `SINCH_SMS_OAUTH_DLT_VERIFIED` absent/false until the exact request and
  duplicate semantics are confirmed. No legacy password fallback or NAT changes.
- Run focused regression tests and a separately authorized QA smoke test;
  gateway acceptance is not handset delivery. Do not claim live delivery without DLR.
