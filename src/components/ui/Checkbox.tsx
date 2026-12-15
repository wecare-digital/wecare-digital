import React, { forwardRef, useCallback } from 'react';

/** Native checkbox semantics and the canonical V8 selection skin. */
export type CheckboxProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { indeterminate?: boolean };

const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox({ className = '', indeterminate = false, ...props }, ref) {
    const attach = useCallback((node: HTMLInputElement | null) => {
      if (node) node.indeterminate = indeterminate;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    }, [ref, indeterminate]);
    return <input {...props} ref={attach} type="checkbox" aria-checked={indeterminate ? 'mixed' : props['aria-checked']} className={`wc-check ${className}`.trim()} />;
  }
);

export default Checkbox;
