const { has } = require('./lib/source_match.cjs');
// Owner-approved general status palette; scientific severity colors are not UI state colors.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const required = [
  [
    "src/styles/tokens.css",
    "--warning: #52635a;"
  ],
  [
    "src/styles/tokens.css",
    "--warning-light: #f3f5f0;"
  ],
  [
    "src/styles/tokens.css",
    "--warning-bg: #f3f5f0;"
  ],
  [
    "src/styles/tokens.css",
    "--danger: #374151;"
  ],
  [
    "src/styles/tokens.css",
    "--status-pending-fg: #52635a;"
  ],
  [
    "src/styles/tokens.css",
    "--status-pending-bg: #f3f5f0;"
  ],
  [
    "src/styles/tokens.css",
    "--status-pending: #6b7280;"
  ],
  [
    "src/styles/tokens.css",
    "--wc-toast-neutral-surface: #f3f5f0;"
  ],
  [
    "src/styles/tokens.css",
    "--public-status-neutral-ink: var(--danger);"
  ],
  [
    "src/lib/design-tokens.ts",
    "pending: { fg: '#52635a', bg: '#f3f5f0', solid: '#6b7280' }"
  ],
  [
    "src/components/service/ServiceDataState.tsx",
    "<DataCoverageNotice message={partialLabel}/>"
  ],
  [
    "src/components/ui/DataCoverageNotice.tsx",
    "role=\"status\""
  ],
  [
    "src/components/public/PublicNotice.tsx",
    "role = tone === 'error' ? 'alert' : 'status'"
  ],
  [
    "src/components/public/PublicNotice.tsx",
    "tone-error:not(.is-toast){font-weight:600;border-inline-start-color:var(--public-brand-lime)"
  ],
  [
    "src/components/NanoClimateUiPrimitives.tsx",
    "background:var(--public-status-neutral-surface);color:var(--public-status-neutral-ink)"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "is-stale{color:var(--public-status-neutral-ink);font-weight:600}"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "Older reading · "
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "airDial.segments[i].color"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "#6ba557 0 20%,#d4cc48 20% 40%"
  ],
  [
    "src/styles/Dashboard.css",
    "border: 1px solid var(--warning);"
  ],
  [
    "src/styles/inner-pages.css",
    "border: 1px solid var(--warning);"
  ],
  [
    "src/components/ui/ContextualFeedback.tsx",
    "data-notice-tone={type}"
  ],
  [
    "src/contexts/ActionNotificationProvider.tsx",
    "const duration = (type === 'error' || type === 'warning') ? 0"
  ],
  [
    "src/components/ui/ContextualFeedback.tsx",
    "urgent ? 'alert' : 'status'"
  ],
  [
    "src/styles/inner-ux.css",
    "[data-wc-action-feedback][data-notice-tone=\"warning\"]"
  ],
  [
    "src/styles/inner-ux.css",
    "Reference 2: every outcome is the same pale green card"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state=\"error\"]"
  ]
];
const forbidden = [
  [
    "src/styles/tokens.css",
    "--warning: #b45309"
  ],
  [
    "src/styles/tokens.css",
    "--status-pending: #f59e0b"
  ],
  [
    "src/lib/design-tokens.ts",
    "pending: { fg: '#b45309'"
  ],
  [
    "src/components/service/ServiceDataState.tsx",
    "#fffbeb"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "color:#80551b"
  ]
];
const cache = new Map();
function read(path) { if (!cache.has(path)) cache.set(path, readFileSync(path, 'utf8')); return cache.get(path); }
for (const [path, needle] of required) assert.ok(has(read(path), needle), path + ': missing ' + needle);
for (const [path, needle] of forbidden) assert.ok(!read(path).includes(needle), path + ': retired status paint ' + needle);
console.log('Neutral status contract passed (' + (required.length + forbidden.length) + ' assertions).');
