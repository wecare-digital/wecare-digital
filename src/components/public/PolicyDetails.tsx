import React from 'react';
import { PRODUCT_REFUNDS } from '../../content/productCommerce';
import ActionDisclosure from '../ui/ActionDisclosure';
import PolicyTable from '../ui/PolicyTable';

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
} ) => {
  const paragraphs = disclaimer.split( /\n{2,}/ ).map( ( paragraph, index ) => <p key={ index }>{ paragraph.trim() }</p> );
  return (
    <ActionDisclosure className={ ['wc-policy', className].filter( Boolean ).join( ' ' ) } summary="Policy details">
      <div className="wc-policy-body">
        <PolicyTable
          ariaLabel="Policy details"
          rows={ [
            { label: labels[0], content: shipping },
            { label: labels[1], content: returns },
            { label: labels[2], content: refunds },
            ...( labels[3] !== 'Important information' ? [ { label: labels[3], content: paragraphs, note: true } ] : [] ),
          ] }
          footer={ labels[3] === 'Important information' ? paragraphs : undefined }
        />
      </div>

      <style jsx global>{`
        /* Native disclosure with shared Home typography and semantic policy rows. */
        .wc-policy{
          margin:8px 0 0;max-inline-size:700px;min-inline-size:0;
          font-family:var(--font-sans);
        }
        /* Owner-approved reversed Checkout colours, scoped to this native disclosure. */
        .wc-policy > summary{
          --wc-action-fill:var(--public-policy-surface);
          --wc-action-glyph-fill:var(--public-brand-lime);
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
        @keyframes wc-policy-open{from{transform:translateY(4px)}to{transform:translateY(0)}}
        @media(prefers-reduced-motion:reduce){.wc-policy[open] .wc-policy-body{animation:none}}
      `}</style>
    </ActionDisclosure>
  );
};

export default PolicyDetails;
