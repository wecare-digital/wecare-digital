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

## Second batch (modal, sheet and large screens)

All remaining workspace consumers now use `useInlineNotice`: Sms, templates, ManageData, workspace Orders (both components), CustomerActionsSheet, WebsiteDropDocsOrders, calling, inbox/index, WaGraphTools, migration, catalog-builder, customers/index, waba-dashboard, InboxView and CustomerList.

- Modal and sheet screens (Sms, templates, ManageData, Orders detail and create, CustomerActionsSheet, customers/index add and edit, inbox composer modal) render `{ feedback }` inside the open modal body. The page-level notice is hidden while a modal is open, so a notice never sits behind an overlay.
- Tabbed screens (WaGraphTools, catalog-builder) keep one notice above the tab content and pass `toast` to the tab components as a plain prop.
- InboxView renders the notice directly above the composer, next to the send and delete actions.
- `useCustomerMenuQuickSend` no longer reads the workspace toast. It returns a `notice` string (confirmed outcome, polite status) alongside `error`; `dismissError` clears both. The hook currently has no callers.
- Errors and warnings stay persistent (role=alert); success and info auto-clear with a polite status.

## Retirement of the toast adapters

- Deleted `src/contexts/ToastContext.tsx` and `src/components/public/PublicToastProvider.tsx`.
- Removed the `PublicToastProvider` and `ToastProvider` wrappers from `_app.tsx`, `AuthShell.tsx` and `WsAuthShell.tsx` (`ConfirmProvider` and the in-flow `ActionFeedbackSlot` outlets stay).
- `useCustomerMenuQuickSend` no longer depends on a public toast. It always returns the confirmed outcome in `notice`.
- `wa/copy.tsx` keeps the `CopyAnnouncer` live region so "Copied" and "Copy failed" are announced.
- `ActionNotificationProvider` and `ActionFeedbackNotice` are kept because contract scripts and the design reference still use them; nothing mounts the provider any more.
- `node scripts/check_contextual_feedback.cjs` now scans `src` and fails if any of `useToastContext`, `useOptionalToastContext`, `usePublicToast`, `useOptionalPublicToast`, `PublicToastProvider`, `ToastProvider` or `contexts/ToastContext` reappears, or if the two deleted files return. It is listed in `scripts/check_release_contracts.py`.
