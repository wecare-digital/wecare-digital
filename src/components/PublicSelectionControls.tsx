import React from 'react';

export interface PublicChoiceOption<T extends string | number> { key: T; label: React.ReactNode; disabled?: boolean }

/** Local selections only. URL categories continue to be real links. */
export function PublicSegmentedControl<T extends string | number>( { options, value, onChange, label, className = '' }: {
  options: readonly PublicChoiceOption<T>[]; value: T; onChange: ( key: T ) => void; label: string; className?: string;
} ) {
  return <div className={ className } data-public-choice-group="pills" role="group" aria-label={ label }>
    { options.map( option => <button type="button" key={ option.key } data-public-choice="pill" aria-pressed={ option.key === value } disabled={ option.disabled } onClick={ () => onChange( option.key ) }>{ option.label }</button> ) }
  </div>;
}

/** Binary settings, not tabs or filters. */
export function PublicSwitch( { checked, onChange, children, disabled = false }: {
  checked: boolean; onChange: ( checked: boolean ) => void; children: React.ReactNode; disabled?: boolean;
} ) {
  return <button type="button" className="public-switch" role="switch" aria-checked={ checked } disabled={ disabled } onClick={ () => onChange( !checked ) }>
    <span className="public-switch-label">{ children }</span><span className="public-switch-track" aria-hidden="true"><i /></span>
    <span className="public-switch-state" aria-hidden="true">{ checked ? 'On' : 'Off' }</span>
  </button>;
}
