import React from 'react';
import { useRouter } from 'next/router';
import PolicyDetails from './PolicyDetails';
import { productPolicyCopy } from '../../content/productCommerce';
import { publicPolicyDetailsForRoute } from '../../content/publicPolicyDetails';

/**
 * One shared tail disclosure for public pages that do not already render PolicyDetails
 * inside their own commerce block. The resolver excludes Home, the redirect-only
 * 404 and routes with embedded policy details.
 */
const PublicPolicyDetails: React.FC = () => {
  const router = useRouter();
  const isVisa = router.pathname === '/elsewhere/visa' || router.pathname === '/elsewhere/visa/[country]';
  const policy = isVisa
    ? productPolicyCopy( 'elsewhere-visa', 'DIY Visa Guide' )
    : publicPolicyDetailsForRoute( router.pathname );
  if ( !policy ) return null;
  return (
    <section className="public-policy-tail" aria-label="Policy details">
      <div className="public-policy-inner">
        <PolicyDetails
          shipping={ policy.shipping }
          returns={ policy.returns }
          refunds={ policy.refunds }
          disclaimer={ policy.disclaimer }
        />
      </div>
      <style jsx>{`
        .public-policy-tail{
          width:100%;
          max-width:var(--public-content-max);
          margin:0 auto;
          padding:0 var(--public-responsive-gutter) var(--public-page-bottom);
          padding-left:var(--public-safe-gutter-left);padding-right:var(--public-safe-gutter-right);
          box-sizing:border-box;
          font-family:var(--font-sans);
          color:var(--public-text);
        }
        .public-policy-inner{width:100%;max-width:var(--public-reading-max)}
      `}</style>
    </section>
  );
};

export default PublicPolicyDetails;
