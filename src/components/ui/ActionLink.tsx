import React, { forwardRef } from 'react';

export type ActionLinkVariant = 'primary' | 'secondary' | 'quiet';

export interface ActionLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: ActionLinkVariant;
  /** Shows the V6 circular arrow glyph. Default true. */
  arrow?: boolean;
}

/**
 * Native link with the V6 action appearance. It renders a real anchor (navigation semantics,
 * href, target, rel) and adds no visible copy of its own. Use Button for operations.
 */
const ActionLink = forwardRef<HTMLAnchorElement, ActionLinkProps>(
  function ActionLink({ variant = 'secondary', arrow = true, ...props }, ref) {
    const external = props.target === '_blank';
    return (
      <a
        rel={external ? 'noopener noreferrer' : undefined}
        {...props}
        ref={ref}
        data-wc-action={variant}
        data-wc-action-arrow={arrow ? '' : undefined}
      />
    );
  }
);

export default ActionLink;
