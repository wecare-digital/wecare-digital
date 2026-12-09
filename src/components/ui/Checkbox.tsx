import React, { forwardRef } from 'react';

/** Native checkbox semantics and the canonical V8 selection skin. */
export type CheckboxProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>;

const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox({ className = '', ...props }, ref) {
    return <input {...props} ref={ref} type="checkbox" className={`wc-check ${className}`.trim()} />;
  }
);

export default Checkbox;
