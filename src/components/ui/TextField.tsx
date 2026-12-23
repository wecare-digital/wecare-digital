import React from 'react';
import FieldFeedbackFrame from './FieldFeedback';
export interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'size' | 'type'> {
  /** Visible label. Always rendered; it is the field's accessible name. */
  label: string;
  value: string;
  /** The new string, never an event. */
  onChange: (value: string) => void;
  type?: 'text' | 'tel' | 'email' | 'url' | 'password';
  /** Short, always-visible hint under the label. Linked with aria-describedby. */
  help?: string;
  /** Correction message. Sets aria-invalid, announces as an alert and replaces the help text. */
  error?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}
/**
 * Labelled single-line text input on the public form-field contract (`public-outlined-field`
 * and `data-public-form-field`, styled in public-commerce-foundation.css, 54px tall so the
 * 44px tap target is always met). Callers keep validation and copy; this only wires the label,
 * help and error text with aria-describedby and aria-invalid. Pass inputMode, autoComplete,
 * maxLength and the like straight through.
 */
export default function TextField({ label, value, onChange, type = 'text', help, error, id, className, inputRef, 'aria-describedby': describedBy, ...inputProps }: TextFieldProps) {
  const reactId = React.useId();
  const fieldId = id ?? `text-field-${reactId.replace(/:/g, '')}`;
  const helpId = `${fieldId}-help`;
  const errorId = `${fieldId}-error`;
  const described = [describedBy, error ? errorId : help ? helpId : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <FieldFeedbackFrame state={error ? 'invalid' : undefined} message={error} id={errorId}>
      <div className={`public-outlined-field${className ? ` ${className}` : ''}`} data-public-integrated-field="">
        <label htmlFor={fieldId}>{label}</label>
        <input {...inputProps} ref={inputRef} id={fieldId} type={type} value={value} data-public-form-field=""
          aria-invalid={error ? true : undefined} aria-describedby={described}
          onChange={event => onChange(event.currentTarget.value)} />
        {help && !error && <small id={helpId}>{help}</small>}
      </div>
    </FieldFeedbackFrame>
  );
}
