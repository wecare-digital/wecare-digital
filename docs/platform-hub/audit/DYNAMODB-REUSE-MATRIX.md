# DynamoDB reuse matrix

Evidence date: 2026-12-23, account 775261844268, us-east-1. Source: `scripts/audit/dynamodb_matrix.py` (ListTables, DescribeTable, DescribeTimeToLive, DescribeContinuousBackups only; no Scan/Query/GetItem, no PII read).

*Item counts are DynamoDB's own `ItemCount`, refreshed about every 6 hours, so brand-new or just-written tables can show 0. Treat as approximate.

SSE `default-owned-key` = DynamoDB's AWS-owned key (always encrypted at rest, no KMS key visible to us). `KMS` = customer-managed key.

## Governance and platform-hub candidates

| Table (`S:` = `stack-wecare-digital-`) | Keys | GSIs | TTL attr | SSE | PITR | Deletion protection | Items* | Billing | Stream |
|---|---|---|---|---|---|---|---|---|---|
| `S:AIInteractionsTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:AIProviderPolicyTable` | countryCode:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:AgentApprovalsTable` | planHash:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:AuditLogsTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:RateLimitTable` | id:HASH | - | lastUpdatedAt | default-owned-key | ENABLED | on | 40 | PAY_PER_REQUEST | no |
| `S:SystemConfigTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 9 | PAY_PER_REQUEST | no |
| `S:SystemEventTable` | id:HASH | wabaId-index, eventType-index | - | default-owned-key | ENABLED | on | 3 | PAY_PER_REQUEST | no |
| `S:WebhookDedup` | eventId:HASH | - | ttl | default-owned-key | ENABLED | on | 1195 | PAY_PER_REQUEST | no |
| `S:PaymentsTable` | id:HASH | orderId-index, paymentId-index | - | default-owned-key | ENABLED | on | 5 | PAY_PER_REQUEST | no |
| `S:RazorpayWebhookLogTable` | id:HASH | paymentId-index, eventType-index | - | default-owned-key | ENABLED | on | 12 | PAY_PER_REQUEST | no |
| `S:WhatsAppPhonesTable` | displayPhoneNumber:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:WhatsAppTemplateRegistryTable` | templateId:HASH | templateName-index | - | default-owned-key | ENABLED | on | 15 | PAY_PER_REQUEST | no |
| `wecare-google-mcp` | pk:HASH | - | expiresAt | KMS (dd0e4d8c-568a-4d61-993c-98f74cb4a0cf) | ENABLED | on | 0 | PAY_PER_REQUEST | no |

Reuse notes:

- The three AI governance tables (`AIInteractionsTable`, `AIProviderPolicyTable`, `AgentApprovalsTable`) exist with PITR and deletion protection but show 0 items: provisioned, not yet populated (inferred; count lag applies).
- `AuditLogsTable` (1 item) and `SystemEventTable` (3) are barely used; reuse for hub audit is possible but they are on the AWS-owned key and have no TTL.
- `WebhookDedup` has TTL on `ttl` and is the store the abandoned-checkout receiver writes unsigned-request summaries into (1195 items).
- `PaymentsTable` (5 items) and `RazorpayWebhookLogTable` (12) are payment evidence; role access is wildcard-wide (gap G-07).
- `wecare-google-mcp` is the only governance-adjacent table on a customer-managed KMS key, with TTL on `expiresAt`; OAuth client/token records for the MCP live here.

Fleet-wide: all 82 tables have PITR enabled and deletion protection on; all are PAY_PER_REQUEST; no table has a stream.

## Other CRM / customer / message / order / invoice tables

| Table (`S:` = `stack-wecare-digital-`) | Keys | GSIs | TTL attr | SSE | PITR | Deletion protection | Items* | Billing | Stream |
|---|---|---|---|---|---|---|---|---|---|
| `S:AutomationRulesTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:BulkJobsTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:BulkRecipientsTable` | id:HASH | jobId-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:CartTable` | cartId:HASH | customerId-updatedAt-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:CatalogCacheTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:CommerceKeys` | orderId:HASH | - | - | default-owned-key | ENABLED | on | 47 | PAY_PER_REQUEST | no |
| `S:ContactsTable` | id:HASH | bsuid-index, email-index, phone-index | - | default-owned-key | ENABLED | on | 25 | PAY_PER_REQUEST | no |
| `S:ConversationHistoryTable` | phoneHash:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:ConversationMetaTable` | conversationId:HASH | - | - | default-owned-key | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:CrmActivities` | activityId:HASH | leadId-at-index, opportunityId-at-index, contactId-at-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:CrmLeads` | leadId:HASH | state-createdAt-index, contactPipelineKey-index, contactId-createdAt-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:CrmOpportunities` | opportunityId:HASH | stageId-createdAt-index, contactId-createdAt-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:CrmPipelines` | pipelineId:HASH | isDefault-index | - | default-owned-key | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:CrmStages` | stageId:HASH | pipelineId-displayOrder-index | - | default-owned-key | ENABLED | on | 7 | PAY_PER_REQUEST | no |
| `S:CustomerSessionsTable` | sidHash:HASH | - | absoluteExpiresAt | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:DLQMessagesTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:DLTTemplates` | templateId:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:DocumentHistoryTable` | historyId:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:DocumentTable` | documentId:HASH | customerPhone, orderId, sourceType, verificationStatus | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:DownloadGrantsTable` | grantId:HASH | order-index | - | default-owned-key | ENABLED | on | 4 | PAY_PER_REQUEST | no |
| `S:FaqTable` | faqId:HASH | category | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:FlowDraftTable` | draftKey:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:FlowLogTable` | logId:HASH | flowCode, phone, flowId | - | default-owned-key | ENABLED | on | 108 | PAY_PER_REQUEST | no |
| `S:FlowRegistryTable` | flowId:HASH | wabaId, flowCode, category, status | - | default-owned-key | ENABLED | on | 57 | PAY_PER_REQUEST | no |
| `S:FlowSubmissionTable` | submissionId:HASH | submissionNumber, flowCode, orderId, phone, paymentRefId, flowId, paymentStatus, status | - | default-owned-key | ENABLED | on | 3 | PAY_PER_REQUEST | no |
| `S:IdentityClaimsTable` | claimKey:HASH | - | - | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 51 | PAY_PER_REQUEST | no |
| `S:InvoiceAssetsTable` | invoiceId:HASH, assetType:RANGE | - | - | default-owned-key | ENABLED | on | 2 | PAY_PER_REQUEST | no |
| `S:InvoiceDeliveryLogTable` | invoiceId:HASH, timestamp:RANGE | - | - | default-owned-key | ENABLED | on | 7 | PAY_PER_REQUEST | no |
| `S:InvoiceItemsTable` | invoiceId:HASH, itemIndex:RANGE | - | - | default-owned-key | ENABLED | on | 3 | PAY_PER_REQUEST | no |
| `S:InvoiceSequenceTable` | fy:HASH | - | - | default-owned-key | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:InvoicesTable` | invoiceId:HASH | orderStatusRetry-index, referenceId-index, contactId-index | - | default-owned-key | ENABLED | on | 2 | PAY_PER_REQUEST | no |
| `S:LinkClicksTable` | shortCode:HASH, clickedAt:RANGE | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:MediaFilesTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 5 | PAY_PER_REQUEST | no |
| `S:MessagesTable` | id:HASH | inbox-contact-timestamp-index, whatsappMessageId-index, inbox-channel-timestamp-index, paymentReferenceId-index, channel-index, contactId-index, partnerWabaId-index | - | default-owned-key | ENABLED | on | 472 | PAY_PER_REQUEST | no |
| `S:NotificationAttempts` | attemptId:HASH | deliveryId-at-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:NotificationDeliveries` | deliveryId:HASH | eventClaimKey-index, state-createdAt-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:NotificationEvents` | eventClaimKey:HASH | canonicalCallId-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:NotificationOutbox` | jobId:HASH | status-availableAt-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:OrderTable` | orderId:HASH | shortId, customerPhone, customerId-createdAt-v2-index, orderStatus, source, customerId-createdAt-index | - | default-owned-key | ENABLED | on | 2 | PAY_PER_REQUEST | no |
| `S:PartnerLedger` | wabaId:HASH, ts:RANGE | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:PartnerWallet` | wabaId:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:PaymentAttemptsTable` | paymentAttemptId:HASH | status-index, referenceId-index, customerId-index | - | default-owned-key | ENABLED | on | 4 | PAY_PER_REQUEST | no |
| `S:ProductsTable` | id:HASH | slug-updatedAt-index, category-updatedAt-index, status-updatedAt-index | - | default-owned-key | ENABLED | on | 298 | PAY_PER_REQUEST | no |
| `S:PstnSoftphoneSessions` | sessionId:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:PushTokensTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:RequestStatusHistoryTable` | historyId:HASH | submissionId, orderId | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:ScheduledMessagesTable` | id:HASH | status-scheduledAt-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:SecureFilesTable` | fileId:HASH | owner-created-index | - | default-owned-key | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:SeoToolsTable` | id:HASH | slug-createdAt-index, recordType-createdAt-index | - | default-owned-key | ENABLED | on | 2848 | PAY_PER_REQUEST | no |
| `S:ServiceRequestsTable` | requestId:HASH | orderId-index, customerId-createdAt-index | - | default-owned-key | ENABLED | on | 2 | PAY_PER_REQUEST | no |
| `S:ShortLinksTable` | shortCode:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:SiteLanguageCache` | cacheKey:HASH | - | - | default-owned-key | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:StaffSessionsTable` | sidHash:HASH | - | absoluteExpiresAt | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:TemplateAnalyticsTable` | id:HASH | templateName-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:TravelAlerts` | emailKey:HASH, alertId:RANGE | - | expiresAt | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:TravelCommerce` | referenceId:HASH | customer-created-index, kind-created-index | expiresAt | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 1 | PAY_PER_REQUEST | no |
| `S:VoiceAwsTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:VoiceCDRTable` | id:HASH | - | - | default-owned-key | ENABLED | on | 66 | PAY_PER_REQUEST | no |
| `S:WhatsAppCallingTable` | id:HASH | callId-index | - | default-owned-key | ENABLED | on | 5 | PAY_PER_REQUEST | no |
| `S:WhatsAppGroupTable` | id:HASH | groupId-index, wabaId-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:WhatsAppInboundTable` | id:HASH | whatsappMessageId-index, senderPhone-status-index | - | default-owned-key | ENABLED | on | 257 | PAY_PER_REQUEST | no |
| `S:WhatsAppOutboundTable` | id:HASH | whatsappMessageId-index, paymentReferenceId-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:WhatsAppTemplateFlowMappingTable` | flowId:HASH, templateId:RANGE | templateId-index | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `S:WhatsAppVoiceTable` | messageId:HASH | - | - | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `wecare-dastavez-sonnet-Usage-KOJSXOISK2NA` | pk:HASH | - | expires | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `wecare-mattercount` | owner:HASH, snapshot:RANGE | - | - | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 3 | PAY_PER_REQUEST | no |
| `wecare-release-automation-RetryLedger-19I50R3QS8D2N` | claim:HASH | - | - | KMS (900ded8f-6578-4f20-84a0-96a07c7bd58d) | ENABLED | on | 90 | PAY_PER_REQUEST | no |
| `wecare-travel-share-records` | id:HASH | - | expiresAt | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |
| `wecare-vayulok-rate-limit` | pk:HASH | - | expires_at | default-owned-key | ENABLED | on | 0 | PAY_PER_REQUEST | no |

Billing modes: PAY_PER_REQUEST=82.
Tables on a customer-managed KMS key: S:CustomerSessionsTable, S:IdentityClaimsTable, S:StaffSessionsTable, S:TravelAlerts, S:TravelCommerce, wecare-google-mcp, wecare-mattercount, wecare-release-automation-RetryLedger-19I50R3QS8D2N.
