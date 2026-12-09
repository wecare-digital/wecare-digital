import React, { forwardRef } from 'react';

/** Native radio semantics and the canonical V8 selection skin (same skin as Checkbox). */
export type RadioProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>;

const Radio = forwardRef<HTMLInputElement, RadioProps>(
  function Radio({ className = '', ...props }, ref) {
    return <input {...props} ref={ref} type="radio" className={`wc-check ${className}`.trim()} />;
  }
);

export default Radio;
