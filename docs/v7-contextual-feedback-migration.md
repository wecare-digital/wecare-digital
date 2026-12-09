# V7 contextual feedback migration

## API

- `src/components/ui/ContextualFeedback.tsx`: `ContextualFeedback` (card, errors are persistent `role=alert`, other states `role=status`) and `InlineFeedbackStatus`.
- `src/hooks/useContextualFeedback.ts`: per-control state machine (`run`, `setStatus`, `reset`) and `contextualLabel` for trigger label swaps.
- `src/hooks/useInlineNotice.tsx`: drop-in for `useToastContext`. `const { toast, feedback } = useInlineNotice();` keeps `toast.success/error/warning/info` and renders `{ feedback }` inline inside the screen. Errors and warnings persist until the next action; success and info clear after 4 seconds. Uses `aria-live`, logical CSS properties for RTL.

## Migrated (now using useInlineNotice)

| File | toast calls |
|---|---|
| `src/components/workspace/channels/RcsSend.tsx` | 6 |
| `src/components/workspace/channels/RcsTemplates.tsx` | 6 |
| `src/components/workspace/customers/ConsentPanel.tsx` | 2 |
| `src/components/workspace/customers/ContactCleanupPanel.tsx` | 4 |
| `src/components/workspace/messaging/Automation.tsx` | 7 |
| `src/components/workspace/messaging/Scheduled.tsx` | 3 |
| `src/components/workspace/platform/CorsSettings.tsx` | 4 |
| `src/components/workspace/platform/LambdaFunctions.tsx` | 4 |
| `src/components/workspace/whatsapp/business-profile.tsx` | 5 |
| `src/components/workspace/whatsapp/connected-accounts.tsx` | 10 |
| `src/components/workspace/whatsapp/flow-hub.tsx` | 17 |
| `src/components/workspace/whatsapp/flows.tsx` | 4 |
| `src/components/workspace/whatsapp/groups.tsx` | 17 |
| `src/components/workspace/whatsapp/my-account.tsx` | 6 |
| `src/components/workspace/whatsapp/send-test.tsx` | 31 |
| `src/components/workspace/channels/Voice.tsx` | 11 |
| `src/components/workspace/messaging/Analytics.tsx` | 1 |
| `src/components/workspace/messaging/Content.tsx` | 1 |
| `src/components/workspace/messaging/Cost.tsx` | 1 |
| `src/components/workspace/messaging/DocsScraper.tsx` | 7 |
| `src/components/workspace/messaging/Links.tsx` | 17 |
| `src/components/workspace/messaging/Search.tsx` | 1 |
| `src/components/workspace/pay/InvoiceRecords.tsx` | 2 |
| `src/components/workspace/service/CustomerDropDocs.tsx` | 3 |
| `src/components/workspace/whatsapp/bsuid.tsx` | 9 |
| `src/components/workspace/whatsapp/campaign.tsx` | 1 |
| `src/components/workspace/whatsapp/conversions-api.tsx` | 6 |
| `src/components/workspace/whatsapp/cost-controls.tsx` | 1 |
| `src/components/workspace/whatsapp/ctwa-ads.tsx` | 10 |
| `src/components/workspace/whatsapp/embedded-signup.tsx` | 1 |
| `src/components/workspace/whatsapp/flow-publish.tsx` | 5 |
| `src/components/workspace/whatsapp/scripts.tsx` | 1 |
| `src/components/workspace/whatsapp/subscribe-settings.tsx` | 4 |
| `src/components/workspace/whatsapp/template-builder.tsx` | 3 |
| `src/components/workspace/whatsapp/webhooks.tsx` | 5 |
| `src/components/ws/collect/CollectCreatePanel.tsx` | 1 |
| `src/pages/workspace/engage/broadcast/index.tsx` | 2 |
| `src/pages/workspace/engage/logs/index.tsx` | 4 |
| `src/pages/workspace/task/index.tsx` | 4 |
| `src/components/workspace/platform/CodeRepo.tsx` | 0 |

## Remaining (still using useToastContext / useOptionalToastContext, floating host kept)

| File | matching lines |
|---|---|
| `src/components/workspace/channels/Sms.tsx` | 2 |
| `src/components/workspace/commerce/Orders.tsx` | 3 |
| `src/components/workspace/customers/ManageData.tsx` | 2 |
| `src/components/workspace/platform/WaGraphTools.tsx` | 2 |
| `src/components/workspace/service/WebsiteDropDocsOrders.tsx` | 2 |
| `src/components/workspace/whatsapp/calling.tsx` | 2 |
| `src/components/workspace/whatsapp/catalog-builder.tsx` | 2 |
| `src/components/workspace/whatsapp/migration.tsx` | 2 |
| `src/components/workspace/whatsapp/templates.tsx` | 2 |
| `src/components/workspace/whatsapp/waba-dashboard.tsx` | 2 |
| `src/components/ws/customers/CustomerActionsSheet.tsx` | 3 |
| `src/components/ws/customers/CustomerList.tsx` | 2 |
| `src/components/ws/inbox/InboxView.tsx` | 2 |
| `src/contexts/ToastContext.tsx` | 3 |
| `src/hooks/useInlineNotice.tsx` | 1 |
| `src/pages/workspace/customers/index.tsx` | 2 |
| `src/pages/workspace/engage/inbox/index.tsx` | 2 |

Voice and Links render the notice inside their create/edit modals while those are open, so it is never behind an overlay. CodeRepo imported the context without using it; the import was removed.

Deferred by design: files whose messages originate inside modals or sheets (Sms, templates, ManageData, Orders, CustomerActionsSheet) and large screens (calling, inbox, WaGraphTools, migration, catalog-builder, customers/index). An inline notice behind a modal overlay would be hidden.

Regenerate with: `grep -rcE 'useToastContext|useOptionalToastContext' src | grep -v ':0'`
