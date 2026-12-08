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
 * Keep this to four concise concepts only: fulfilment, returns,
 * refunds/cancellations, and disclaimer. No extra preface or legal footer
 * is appended here.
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
    <summary data-public-disclosure="action" data-public-disclosure-chevron="">Policy details</summary>
    <div className="wc-policy-body">
      <p><strong>{ labels[0] }:</strong> { shipping }</p>
      <p><strong>{ labels[1] }:</strong> { returns }</p>
      <p><strong>{ labels[2] }:</strong> { refunds }</p>
      { disclaimer.split( /\n{2,}/ ).map( ( paragraph, index ) => (
        <p className="wc-policy-disclaimer" key={ index }>
          { index === 0 && <strong>{ labels[3] }:</strong> }{ index === 0 ? ' ' : '' }{ paragraph.trim() }
        </p>
      ) ) }
    </div>

    <style jsx>{`
      /* One restrained, white-and-lime reading surface with native disclosure. */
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
        margin-block-start:12px;padding:4px 14px;min-inline-size:0;box-sizing:border-box;
        background:var(--public-bg);border:1px solid var(--public-card-hairline);
        border-block-start:2px solid var(--public-brand-lime);border-radius:var(--public-search-shell-radius);
      }
      .wc-policy[open] .wc-policy-body{animation:wc-policy-open .22s cubic-bezier(.16,1,.3,1) both}
      .wc-policy p{
        max-inline-size:680px;margin:0;padding:14px 0;font-size:var(--public-body-size);
        font-weight:var(--public-body-weight);line-height:var(--public-body-leading);
        letter-spacing:var(--public-body-tracking);color:var(--public-forest-ink);
        overflow-wrap:anywhere;text-wrap:pretty;
      }
      .wc-policy p + p{border-block-start:1px solid var(--public-hairline)}
      .wc-policy strong{display:block;margin-block-end:4px;color:var(--public-forest-ink);font-size:16px;font-weight:600;line-height:1.4}
      .wc-policy p.wc-policy-disclaimer + p.wc-policy-disclaimer{border-block-start:0;padding-block-start:0}
      @keyframes wc-policy-open{from{transform:translateY(6px)}to{transform:translateY(0)}}
      @media(max-width:767px){.wc-policy-body{padding-inline:10px}.wc-policy p{padding-block:12px}}
      @media(prefers-reduced-motion:reduce){.wc-policy[open] .wc-policy-body{animation:none}}
    `}</style>
  </details>
);

export default PolicyDetails;
