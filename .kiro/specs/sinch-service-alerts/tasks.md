# Implementation and readiness checklist

- [x] Inspect repository provider policy, notification store, worker, contact consent ledger and live RCS template inventory (prior verified read).
- [x] Add exact event/template mapping, consent/cutover/opt-out gates, service-v1 claim namespace and atomic cooldown.
- [x] Stage RCS adapter with strict approval/media read-back, no legacy fallback, consent recheck and real provider message ID requirement.
- [x] Stage incoming WhatsApp/RCS and signed Plivo hooks; stage outgoing dedicated order status confirmation hook.
- [x] Add focused mocked unit test script: python scripts/check_sinch_service_alerts.py.
- [ ] Run focused test and existing repository CI; review complete diff. No full test result is claimed until observed.
- [ ] Verify actual Sinch India enterprise SMS access, account endpoint/schema, DLT sender/template approvals, credential custody and delivery callbacks. Implement actual SMS sender and SSM/approved binding validation; update narrow provider policy/checker only for this workflow.
- [ ] Verify anonymous HTTPS access and PNG dimensions of specified S3 header. Prepare provider-supported versioned successors or approved media update; obtain reapproval and read back. Keep current approved cards unchanged until authorized.
- [ ] Verify signed Plivo incoming event shape/timestamp on actual callbacks. Wire verified inbound SMS route if provisioned. Complete genuine non-order service update classification and authenticated replay handling.
- [ ] Finish durable producer replay/reconciliation, RCS/SMS receipt integration, least-privilege IAM, legacy suppression at cutover, throughput limits, partial failure and rollback tests.
- [ ] Obtain owner authorization for deployment and live messaging; run approved controlled smoke test only then.
