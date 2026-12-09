import React from 'react';

export interface ActionDisclosureProps extends Omit<React.DetailsHTMLAttributes<HTMLDetailsElement>, 'children'> {
  /** The visible summary label. Supplied by the caller; this component adds no copy. */
  summary: React.ReactNode;
  variant?: 'secondary' | 'quiet';
  size?: 'sm' | 'md' | 'lg';
  summaryClassName?: string;
  children?: React.ReactNode;
}

/**
 * Native details/summary disclosure with the V6 action summary and chevron. Keyboard and
 * screen-reader behaviour come from the platform, with no script.
 */
export default function ActionDisclosure({ summary, variant = 'secondary', size, summaryClassName, children, ...props }: ActionDisclosureProps) {
  return (
    <details {...props}>
      <summary
        className={summaryClassName}
        data-public-disclosure="action"
        data-public-disclosure-chevron=""
        data-wc-action={variant}
        data-wc-action-size={size}
      >{summary}</summary>
      {children}
    </details>
  );
}
