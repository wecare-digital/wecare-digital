import React from 'react';
import ActionGlyph from './ui/ActionGlyph';

interface CheckoutActionProps {
  children: React.ReactNode;
  disabled?: boolean;
  busy?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}

/** Shared checkout CTA: V6 action with the trailing circular glyph; appearance comes from public-interactions.css. */
const CheckoutAction: React.FC<CheckoutActionProps> = ( {
  children,
  disabled = false,
  busy = false,
  onClick,
  ariaLabel,
} ) => (
  <>
    <button
      type="button"
      className="checkout-action" data-wc-action="secondary"
      onClick={ onClick }
      disabled={ disabled }
      aria-busy={ busy }
      aria-label={ busy ? undefined : ariaLabel }
    >
      <span>{ busy ? 'One moment…' : children }</span>
      <ActionGlyph busy={ busy } />
    </button>
    <style jsx>{`
      .checkout-action{gap:8px;width:max-content;max-width:100%}
      .checkout-action > span{min-width:0;overflow-wrap:anywhere}
      .checkout-action[aria-busy='true']{cursor:progress}
    `}</style>
  </>
);

export default CheckoutAction;
