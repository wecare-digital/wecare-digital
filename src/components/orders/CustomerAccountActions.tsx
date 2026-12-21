import React from 'react';
import { requestHref, type RequestAction } from '../../lib/orderActionRoute';
import ActionLink from '../ui/ActionLink';

/** Authenticated account actions select a page, never send or save on activation.
 * The links render through ActionLink (outside this scope), so their rules are :global and
 * keep the scoped specificity through [data-wc-action]. */
export default function CustomerAccountActions ( { active }: { active?: RequestAction } ): React.ReactElement {
  return <nav className="customer-account-actions" aria-label="Customer account actions">
    <ActionLink variant="secondary" href={ requestHref( { action: 'customer-information' } ) } aria-label="Customer Information" title="Customer Information" aria-current={ active === 'customer-information' ? 'page' : undefined }>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 21v-2a7 7 0 0 0-7-7h-2a7 7 0 0 0-7 7v2M16 5a4 4 0 1 1-8 0 4 4 0 0 1 8 0" /></svg>
      <span>Customer Information</span>
    </ActionLink>
    <style jsx>{`
      .customer-account-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;max-width:100%;margin:0}
      .customer-account-actions :global(a[data-wc-action]){box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;min-width:44px;max-width:100%;padding:8px 12px;border:0;border-radius:var(--public-hover-radius);background:var(--public-form-rest-surface);color:var(--public-forest-ink);font:600 var(--public-supporting-size)/1.3 var(--font-sans);text-decoration:none;overflow-wrap:anywhere}
      .customer-account-actions :global(a[data-wc-action]:hover),.customer-account-actions :global(a[data-wc-action][aria-current="page"]){background:var(--public-brand-lime)}
      .customer-account-actions :global(a[data-wc-action]:focus-visible){outline:2px solid var(--public-control-focus);outline-offset:2px}
      .customer-account-actions svg{width:22px;height:22px;flex:0 0 22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      .customer-account-actions span{min-width:0}
      @media(max-width:359px){.customer-account-actions :global(a[data-wc-action]){padding:8px}}
      @media(forced-colors:active){.customer-account-actions :global(a[data-wc-action]){border:1px solid LinkText}.customer-account-actions :global(a[data-wc-action]:focus-visible){outline-color:Highlight}}
    `}</style>
  </nav>;
}
