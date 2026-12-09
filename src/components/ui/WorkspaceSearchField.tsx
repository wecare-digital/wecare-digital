import React from 'react';
import { PublicSearchAccessories, PublicSearchLabel } from '../PublicSearchControls';

/** Preserve the route-owned query, filtering and loading behavior. */
export default function WorkspaceSearchField({ label, value, onChange, className, style, disabled = false, inputRef, id, autoFocus, autoComplete, placeholder, onKeyDown }: {
  label: string; value: string; onChange: (query: string) => void;
  className?: string; style?: React.CSSProperties; disabled?: boolean;
  inputRef?: React.Ref<HTMLInputElement>; id?: string; autoFocus?: boolean; autoComplete?: string;
  placeholder?: string; onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}) {
  return <div className={className} style={style} data-wc-workspace-search="" data-public-search-field="standard">
    <PublicSearchLabel>{label}</PublicSearchLabel>
    <input ref={inputRef} id={id} autoFocus={autoFocus} autoComplete={autoComplete} placeholder={placeholder} onKeyDown={onKeyDown} type="search" aria-label={label} data-public-ui="" value={value}
      disabled={disabled} onChange={event => onChange(event.target.value)} />
    {!disabled && <PublicSearchAccessories query={value} onClear={() => onChange('')} inline />}
  </div>;
}
