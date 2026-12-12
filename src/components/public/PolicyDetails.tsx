import React from 'react';
import { useRouter } from 'next/router';
import { productDataPolicyForRoute } from '../../content/productDataPolicies';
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
  productSlug?: string;
  refunds?: string;
  labels?: readonly [string, string, string, string];
}

/**
 * Canonical public commerce and product data-policy disclosure.
 *
 * Commerce terms remain in the existing product policy. Information-only pages
 * use their own relevant rows without transaction placeholders. The first three
 * topics keep the shared accents and subsequent rows are neutral.
 */
const PolicyDetails: React.FC<PolicyDetailsProps> = ( {
  shipping,
  returns,
  disclaimer,
  className,
  productSlug,
  refunds = PRODUCT_REFUNDS,
  labels = ['Delivery and fulfilment', 'Returns', 'Refunds and cancellations', 'Important information'],
} ) => {
  const { pathname } = useRouter();
  const dataPolicy = productDataPolicyForRoute(pathname, productSlug);
  const commerce = dataPolicy?.commerce ?? true;
  const footer = dataPolicy?.footer ?? (commerce ? disclaimer : '');
  const paragraphs = footer ? footer.split( /\n{2,}/ ).map( ( paragraph, index ) => <p key={ index }>{ paragraph.trim() }</p> ) : undefined;
  const baseRows = commerce ? [
    { label: labels[0], content: dataPolicy?.delivery ?? shipping },
    { label: labels[1], content: returns },
    { label: labels[2], content: refunds },
    ...( labels[3] !== 'Important information' ? [ { label: labels[3], content: paragraphs, note: true } ] : [] ),
  ] : [];
  const contextualRows = (dataPolicy?.rows ?? []).map((row, index) => ({
    label: row.label,
    content: <p>{row.text}{row.links?.map(link => <React.Fragment key={link.href}>{' '}<a href={link.href}>{link.label}</a>.</React.Fragment>)}</p>,
    note: baseRows.length + index >= 3,
  }));
  return (
    <ActionDisclosure className={ ['wc-policy', className].filter( Boolean ).join( ' ' ) } summary="Policy details">
      <div className="wc-policy-body">
        <PolicyTable
          ariaLabel="Policy details"
          rows={ [...baseRows, ...contextualRows] }
          footer={ (!commerce || labels[3] === 'Important information') ? paragraphs : undefined }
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
