import React from 'react';
import { PublicSearchAccessories, PublicSearchLabel } from '../PublicSearchControls';

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

// A local filter, deliberately outside a GET form so typed terms stay off the URL.
export default function LegalSearch({id,label,value,onChange,placeholder}: Props) {
  const field = React.useRef<HTMLInputElement>(null);
  function clear() {
    onChange('');
    field.current?.focus();
  }
  return (
    <div data-public-search-field="standard">
      <PublicSearchLabel>{label}</PublicSearchLabel>
      <input id={id} ref={field} aria-label={label} type="search" autoComplete="off"
        placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)}
        onKeyDown={e=>{
          if (!e.nativeEvent.isComposing && e.key==='Escape' && value) {
            e.preventDefault();
            clear();
          }
        }}/>
      <PublicSearchAccessories query={value} onClear={clear} onTranscript={onChange}/>
    </div>
  );
}
