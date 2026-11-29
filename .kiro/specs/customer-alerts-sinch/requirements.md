# Requirements: customer alerts over Sinch India SMS and RCS

## Introduction

When a customer contacts WECARE.DIGITAL (WhatsApp message, WhatsApp call, Plivo IVR call,
inbound RCS), or when staff send a genuine WhatsApp service/order update, the customer gets
one text SMS and one RCS rich card. The two channels are sent independently; neither is a
fallback for the other. Everything ships disabled behind flags.

## Glossary

- **Alert / AlertWA**: the two approved TRAI DLT SMS templates (Service Implicit) under
  sender WCDIGI, entity 1701179454998928358.
- **wecareivralert / smsalert**: the two approved Sinch RCS rich cards.
- **Accepted**: the provider accepted the request. Not the same as delivered to a handset.

## Requirement 1: event-to-template mapping

**User story:** As the owner, I want each qualifying event to map to exactly one SMS template
and one RCS card, so customers get the right message.

1. WHEN an inbound WhatsApp message, WhatsApp call, Plivo IVR/PSTN call or inbound RCS
   arrives THEN the system SHALL send SMS `Alert` and RCS `wecareivralert`.
2. WHEN a WhatsApp service/order update is accepted by Meta in LIVE mode THEN the system
   SHALL send SMS `AlertWA` and RCS `smsalert`.
3. The system SHALL NOT send `AlertWA` for failed sends, dry runs, unrelated templates,
   automated acknowledgements (including the automatic `processing` order status at
   capture), or any outgoing SMS/RCS.
4. Both templates SHALL reach a customer only when two distinct qualifying events occurred.
5. Inbound SMS SHALL qualify once an inbound SMS service exists (none exists today).

## Requirement 2: exact DLT SMS text

1. The SMS body SHALL be the SSM `/wecare/config/sms-dlt-india` body, byte for byte, with LF
   line breaks and the spaces in AlertWA's blank lines preserved. No trimming, signatures
   or variables.
2. WHEN SSM differs from the approved reference in any byte, sender, entity or template id
   THEN the SMS channel SHALL refuse to send.
3. SMS SHALL be text only. No image, card or media URL.

## Requirement 3: RCS cards and shared header

1. RCS SHALL send by approved template name through `wecare-rcs-send:live`.
2. Approved templates SHALL NOT be edited in place. A media change SHALL be a versioned
   successor (`*_v2`) that is submitted, approved and read back before routing switches.
3. The S3 header image SHALL be used only for RCS.

## Requirement 4: providers and readiness

1. India SMS for this workflow SHALL use Sinch India enterprise SMS, through one adapter.
2. WHILE the Sinch SMS contract, credential and DLT bindings are unverified the adapter SHALL
   refuse every send (`NOT_READY`) and SHALL NOT substitute another provider or route.
3. All other SMS (staff SMS, AWS WCDIGI ap-south-1, US toll-free) SHALL keep its AWS route.
4. The provider allow-list SHALL permit Sinch SMS only in the adapter module and the worker.

## Requirement 5: reliability

1. Webhook handlers SHALL queue alerts asynchronously and never wait on a provider.
2. Idempotency SHALL be persistent and keyed by intent, channel, template, source and source
   event id. Repeated webhooks are duplicates.
3. A per-customer, per-intent, per-channel cooldown SHALL apply (default 24 h inbound, 1 h
   WhatsApp update), configurable.
4. Retry SHALL cover only a channel that definitely did not send. A possibly-sent channel
   (timeout, crash mid-send) SHALL go to `RECONCILIATION_REQUIRED` and not be retried.
5. Exhausted retries SHALL land in the existing async failure queue.
6. Records SHALL hold provider message id, call id, conversation id, customer id, template
   id, processing status and delivery status per channel. Acceptance SHALL NOT be reported
   as delivery.

## Requirement 6: security, consent, loops

1. Only signature-verified webhooks (Meta HMAC, Plivo V3 / token, Sinch HMAC) SHALL produce
   alerts.
2. Destinations SHALL be normalised to E.164; only +91 followed by 10 digits is eligible.
3. An OPTED_OUT consent record for the channel SHALL block that channel; unreadable consent
   SHALL fail closed; opt-in can be required by flag.
4. System/reaction/revoke WhatsApp events, our own business numbers, and taps on our own
   alert cards SHALL NOT qualify.
5. Logs SHALL mask phone numbers; claim keys SHALL hash them.
6. IAM SHALL be least privilege; no credential in code, logs or env dumps.

## Requirement 7: rollout

1. Producer, SMS and RCS flags SHALL default off and accept only the exact value `true`.
2. No deploy, flag change or live message without explicit owner authorization.
