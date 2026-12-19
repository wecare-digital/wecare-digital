# Light-only website surface audit — 19 December 2026

Owner direction: no dark-filled application or marketing UI surfaces. Forest green remains ink for text, icons, focus and small data glyphs. White and existing pale/lime tokens are surfaces. Do not change customer/provider imagery, externally hosted checkout artwork, OS forced colors, chart indicator meaning, or authorization in order to recolor an application.

## Conditional-state re-audit

At revision `ce69b661`, GitHub code search returned 54 matches for accent/background; direct conditional-fill inspection identified the legacy Customers active page button and WhatsApp Calling completed step in addition to the two Lambda filters addressed in Loop 08. The candidate changes both remaining controls to lime with forest text and adds regression assertions. Forest switch thumbs and small order timeline dots are retained as functional indicators, not large application surfaces. This query is not an exhaustive semantic or browser scan.

## Evidence
- Latest audit baseline `cfdaaaa5c26b062ec1f36089164106c68c6b9039`, then checked all edited blobs unchanged at merged CRM/Inbox revision `a7e7376aa496d4a3c216e789d3673c6a0ed78ab1`.
- 642 TypeScript/JavaScript source files and 23 CSS files scanned for explicit dark background declarations; zero read failures. The scan is static and cannot establish every computed/dynamic background.
- This patch covers shared CSS, public Home workflow and Hilos code panes, authentication code preview, modal scrims, catalog/collection controls, communication badges, architecture/SEO/template previews. PR #3739 independently covers WS Inbox, full editor and authoritative reference; avoid overwriting its changes.
- Scoped lint on changed TSX: zero errors; existing advisory warnings. No live transaction, provider send, data mutation, role change, or legacy route retirement.

## Acceptance gates
Run full CI and static build; verify the generated token mirror, normal/hover/focus/disabled/error states, contrast (4.5:1 normal text), directional message distinction, dialog isolation, mobile/RTL and forced colors. Browser computed-style census across public and approved authenticated fixtures must distinguish genuine UI fills from external imagery and data glyphs. Any remaining dark UI backgrounds must be inventoried and corrected before final audit. Do not certify production solely from this static scan.

## Changed source consumers
- `src/styles/Pages.css`
- `src/styles/button.css`
- `src/styles/public-commerce-foundation.css`
- `src/styles/Dashboard.css`
- `src/styles/inner-ux.css`
- `src/styles/Layout.css`
- `src/styles/inner-pages.css`
- `src/styles/flex-layout.css`
- `src/components/workspace/service/VaultJourneyPreview.module.css`
- `src/components/workspace/pay/VaultWorkspace.module.css`
- `src/styles/tokens.css`
- `src/components/ui/Modal.tsx`
- `src/components/workspace/channels/RcsTemplates.tsx`
- `src/contexts/ConfirmContext.tsx`
- `src/components/ui/StatusBadge.tsx`
- `src/components/seo/InstructionsContent.tsx`
- `src/components/wa/json.tsx`
- `src/components/wa/inputs.tsx`
- `src/components/workspace/seo/PagesManager.tsx`
- `src/components/workspace/seo/Tools.tsx`
- `src/components/workspace/whatsapp/calling.tsx`
- `src/components/workspace/platform/SystemArchitecture.tsx`
- `src/components/workspace/whatsapp/migration.tsx`
- `src/components/workspace/platform/CorsSettings.tsx`
- `src/components/workspace/whatsapp/webhooks.tsx`
- `src/pages/workspace/customers/index.tsx`
- `src/components/workspace/messaging/Automation.tsx`
- `src/components/workspace/channels/Sms.tsx`
- `src/components/workspace/channels/Voice.tsx`
- `src/components/workspace/customers/ConsentPanel.tsx`
- `src/components/workspace/customers/ManageData.tsx`
- `src/components/workspace/pay/PaymentCustomerEditor.tsx`
- `src/components/workspace/pay/ContributeStaffControls.tsx`
- `src/components/ws/collect/VaultPanel.tsx`
- `src/components/ws/collect/CollectCreatePanel.tsx`
- `src/components/ws/collect/CollectLogPanel.tsx`
- `src/components/workspace/whatsapp/waba-dashboard.tsx`
- `src/components/workspace/whatsapp/templates.tsx`
- `src/components/security/TotpSetup.tsx`
- `src/components/WorkflowTerminal.tsx`
- `src/pages/hilos/index.tsx`

See [design reference](/ws/design-reference), [migration acceptance register](../../continuity/WS-MIGRATION-ACCEPTANCE-20261219.md), and [tokens](tokens/README.md).

## Production browser sample

Amplify 1722 reported SUCCEED at revision ce69b66150a27512ea8dd909661c0a7c7c0b0d15. Thirteen sampled public routes (listed in the WS migration acceptance register) yielded 8251 visible-sized elements and zero flagged large dark computed backgrounds. Threshold: width ≥40px, height ≥20px, area >4800px², RGB luma <105 and nontransparent. This is a sampled computed-color check, not a WCAG contrast or screenshot regression result. Gradient/image content, transient states, authenticated states and other viewports remain unverified.
