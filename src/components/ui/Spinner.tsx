/**
 * Spinner Component - WECARE.DIGITAL
 * Unified loading spinner for buttons and content.
 * Motion stops under prefers-reduced-motion (see .spinner in inner-ux.css).
 */

import React from 'react';

interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Accessible name. When set the spinner is announced as a status; otherwise it is decorative. */
  label?: string;
  /** 'inherit' follows the surrounding text colour (default). */
  tone?: 'inherit' | 'brand' | 'muted';
}

const toneColor = { inherit: undefined, brand: 'var(--color-primary, currentColor)', muted: 'var(--color-text-muted, currentColor)' } as const;

const Spinner: React.FC<SpinnerProps> = ({ size = 'md', className = '', label, tone = 'inherit' }) => {
  const sizeMap = {
    sm: 14,
    md: 18,
    lg: 24,
  };

  const dimension = sizeMap[size];

  return (
    <svg
      className={`spinner spinner-${size} ${className}`}
      width={dimension}
      height={dimension}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-spinner-tone={tone === 'inherit' ? undefined : tone}
      style={toneColor[tone] ? { color: toneColor[tone] } : undefined}
    >
      <circle
        className="spinner-track"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3"
        strokeOpacity="0.2"
      />
      <path
        className="spinner-head"
        d="M12 2a10 10 0 0 1 10 10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
};

export default Spinner;
