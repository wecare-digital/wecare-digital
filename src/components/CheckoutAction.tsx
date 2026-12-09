import React from 'react';
import Button from './ui/Button';

interface CheckoutActionProps {
  children: React.ReactNode;
  disabled?: boolean;
  busy?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
}

/** Shared V6 checkout action. Pricing and payment logic belong to callers. */
const CheckoutAction: React.FC<CheckoutActionProps> = ( {
  children, disabled = false, busy = false, onClick, ariaLabel,
} ) => (
  <Button variant="secondary" className="checkout-action" style={ { width: 'max-content', maxWidth: '100%' } }
    loading={ busy } disabled={ disabled } onClick={ onClick } ariaLabel={ busy ? undefined : ariaLabel }>
    { busy ? 'One moment…' : children }
  </Button>
);

export default CheckoutAction;
