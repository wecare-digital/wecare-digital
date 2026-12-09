import React from 'react';
import { PRODUCT_REFUNDS } from '../../content/productCommerce';

interface PolicyDetailsCopy {
  shipping: string;
  returns: string;
  disclaimer: string;
}

interface PolicyDetailsProps extends PolicyDetailsCopy {
  className?: string;
  refunds?: string;
  labels?: readonly [string, string, string, string];
}

/**
 * Canonical public commerce-policy disclosure.
 *
 * Three labelled policy rows; retain the existing disclaimer as unlabelled copy.
 * A route-specific fourth heading (for example Privacy rights) remains explicit.
 * The final note is deliberately neutral, not another highlighted category.
 */
const PolicyDetails: React.FC<PolicyDetailsProps> = ( {
  shipping,
  returns,
  disclaimer,
  className,
  refunds = PRODUCT_REFUNDS,
  labels = ['Delivery and fulfilment', 'Returns', 'Refunds and cancellations', 'Important information'],
} ) => (
  <details className={ ['wc-policy', className].filter( Boolean ).join( ' ' ) }>
    <summary data-public-disclosure="action" data-public-disclosure-chevron="" data-wc-action="secondary">Policy details</summary>
    <div className="wc-policy-body">
      <table className="wc-policy-table" aria-label="Policy details">
        <tbody>
          <tr><th scope="row">{ labels[0] }</th><td>{ shipping }</td></tr>
          <tr><th scope="row">{ labels[1] }</th><td>{ returns }</td></tr>
          <tr><th scope="row">{ labels[2] }</th><td>{ refunds }</td></tr>
          { labels[3] !== 'Important information' && (
            <tr className="wc-policy-note"><th scope="row">{ labels[3] }</th><td>{ disclaimer.split( /\n{2,}/ ).map( ( paragraph, index ) => <p key={ index }>{ paragraph.trim() }</p> ) }</td></tr>
          ) }
        </tbody>
        { labels[3] === 'Important information' && (
          <tfoot><tr><td colSpan={ 2 }>{ disclaimer.split( /\n{2,}/ ).map( ( paragraph, index ) => <p key={ index }>{ paragraph.trim() }</p> ) }</td></tr></tfoot>
        ) }
      </table>
    </div>

    <style jsx>{`
      /* Native disclosure with shared Home typography and semantic policy rows. */
      .wc-policy{
        margin:8px 0 0;max-inline-size:700px;min-inline-size:0;
        font-family:var(--font-sans);
      }
      .wc-policy summary{
        --public-action-fill:var(--public-policy-surface);
        --public-button-hover:var(--public-brand-lime);
        inline-size:max-content;max-inline-size:100%;list-style:none;
      }
      .wc-policy summary::-webkit-details-marker{display:none}
      .wc-policy-body{
        margin-block-start:12px;padding:0;min-inline-size:0;box-sizing:border-box;
        background:var(--public-bg);border:1px solid var(--public-card-hairline);
        border-block-start:2px solid var(--public-brand-lime);border-radius:var(--public-card-radius);
        overflow:hidden;
      }
      .wc-policy[open] .wc-policy-body{animation:wc-policy-open .22s cubic-bezier(.16,1,.3,1) both}
      .wc-policy-table{width:100%;table-layout:fixed;border-collapse:collapse;font-family:var(--font-sans)}
      .wc-policy-table :is(th,td){
        padding:14px var(--public-table-cell-inline);text-align:start;vertical-align:top;
        font-size:var(--public-body-size);font-weight:var(--public-body-weight);
        line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
        color:var(--public-forest-ink);overflow-wrap:anywhere;text-wrap:pretty;
        border:0;border-block-end:1px solid var(--public-card-hairline);
      }
      .wc-policy-table th{width:34%;font-weight:var(--public-card-weight);background:var(--policy-tint);border-inline-start:3px solid var(--policy-accent)}
      .wc-policy-table tbody tr:nth-child(1){--policy-accent:var(--public-accent-green);--policy-tint:var(--public-accent-green-tint)}
      .wc-policy-table tbody tr:nth-child(2){--policy-accent:var(--public-accent-blue);--policy-tint:var(--public-accent-blue-tint)}
      .wc-policy-table tbody tr:nth-child(3){--policy-accent:var(--public-accent-purple);--policy-tint:var(--public-accent-purple-tint)}
      .wc-policy-table .wc-policy-note{--policy-accent:var(--public-policy-note-edge);--policy-tint:var(--public-policy-note-surface)}
      .wc-policy-table .wc-policy-note td,.wc-policy-table tfoot td{background:var(--public-policy-note-surface);border-block-end:0}
      .wc-policy-table p{margin:0;font:inherit;letter-spacing:inherit;color:inherit}
      .wc-policy-table p+p{margin-block-start:10px}
      @keyframes wc-policy-open{from{transform:translateY(4px)}to{transform:translateY(0)}}
      /* Phones keep Home's body size: rows stack (label above text) instead of shrinking type to fit two columns. */
      @media(max-width:767px){.wc-policy-table,.wc-policy-table :is(tbody,tfoot,tr){display:block}.wc-policy-table :is(th,td){display:block;width:auto;padding:12px 14px}.wc-policy-table tbody th{border-block-end:0;padding-block-end:6px}}
      @media(forced-colors:active){.wc-policy-table :is(th,td){background:Canvas;color:CanvasText;border-block-end-color:CanvasText}.wc-policy-table th{border-inline-start-color:CanvasText}}
      @media(prefers-reduced-motion:reduce){.wc-policy[open] .wc-policy-body{animation:none}}
    `}</style>
  </details>
);

export default PolicyDetails;
