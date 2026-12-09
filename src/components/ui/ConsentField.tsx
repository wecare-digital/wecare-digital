import React from 'react';
import Checkbox, { type CheckboxProps } from './Checkbox';

export interface ConsentFieldProps extends CheckboxProps {
  /** The consent statement, supplied by the caller. This component adds no copy. */
  children: React.ReactNode;
  labelClassName?: string;
}

/**
 * One checkbox plus its visible label, the shared shape for consent and acknowledgement rows.
 * It only wires the label to the native checkbox. Gating and legal logic stay with the caller.
 */
export default function ConsentField({ children, labelClassName = '', id, ...props }: ConsentFieldProps) {
  const reactId = React.useId();
  const fieldId = id ?? `consent-${reactId.replace(/:/g, '')}`;
  return (
    <label htmlFor={fieldId} className={`wc-consent ${labelClassName}`.trim()}>
      <Checkbox {...props} id={fieldId} />
      <span>{children}</span>
    </label>
  );
}
