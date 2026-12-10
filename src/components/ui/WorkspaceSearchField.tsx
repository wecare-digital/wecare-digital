import React from 'react';
import { PublicSearchAccessories, PublicSearchLabel } from '../PublicSearchControls';

export interface WorkspaceSearchFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type' | 'value' | 'size'> {
  label: string;
  value: string;
  onChange: (query: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}

/** The route owns query/filtering behavior; native input props retain its keyboard,
 * form and accessible wiring while the shared search foundation owns presentation. */
export default function WorkspaceSearchField({ label, value, onChange, className, style, disabled = false, readOnly = false, inputRef, ...inputProps }: WorkspaceSearchFieldProps) {
  return <div className={className} style={style} data-wc-workspace-search="" data-public-search-field="standard">
    <PublicSearchLabel>{label}</PublicSearchLabel>
    <input {...inputProps} ref={inputRef} type="search" aria-label={inputProps['aria-label'] || label} data-public-ui="" value={value}
      disabled={disabled} readOnly={readOnly} onChange={event => onChange(event.target.value)} />
    {!disabled && !readOnly && <PublicSearchAccessories query={value} onClear={() => onChange('')} inline />}
  </div>;
}
