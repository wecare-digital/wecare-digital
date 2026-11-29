# Sinch India SMS and RCS service alerts

## Scope
Use the existing WECARE notification domain for eligible customer service events. Do not deploy or activate without explicit owner approval. India SMS must use verified Sinch enterprise SMS access; RCS must use the existing Sinch India ACL integration. Preserve unrelated AWS SMS and existing provider policies.

## Acceptance requirements
1. Incoming eligible WhatsApp customer messages, incoming WhatsApp calls, signed Plivo incoming IVR calls, and verified incoming SMS/RCS messages map to SMS Alert (1777179463224608235) and RCS wecareivralert. Successfully sent genuine WhatsApp service/order updates map to SMS AlertWA (1777179461096551225) and RCS smsalert. No generic bot replies or delivery receipts as triggers.
2. One independent job per eligible channel, persistent deduplication by provider event and channel, customer cooldown, no direct-send fallback after ambiguity.
3. Use WCDIGI, PE ID 1701179454998928358 and exact registered SMS text, including LF/space sequence for AlertWA. SMS never carries image media. Read SSM /wecare/config/sms-dlt-india and validate provider-specific bindings before implementing live SMS.
4. Both RCS cards must preserve titles, description, action/postback, and use the user-specified header at https://wecare-digital-get.s3.us-east-1.amazonaws.com/secure/d/public/whatsapp/wa-tpl/rcs-header.png; require provider approval/read-back. Do not edit live approved templates in this branch.
5. Authenticate ingress; verify India mobile destination and real provider IDs; consult canonical consent ledger for SERVICE purpose and suppress opt-outs and business numbers. Never manufacture consent. No production deployment, provider template write or live sends.
6. Maintain separate outcomes, verify ambiguous provider responses before retry, bounded retry, delivery callbacks, logs without customer numbers, least-privilege IAM, and rollback flags.

## Current readiness
This branch is a staged partial implementation. Sinch SMS endpoint, credentials, DLT bindings and receipts remain unverified. RCS existing templates are approved with old media, not the requested S3 header. Inbound SMS has no verified route. Non-order service update producers, provider receipt integration and IAM grants require additional work. Do not enable the feature or merge/deploy as production-ready.
