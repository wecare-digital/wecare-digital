import React from 'react';

export type SwitchAppearance = 'public' | 'workspace';

export interface SwitchProps {
  checked: boolean;
  onChange: ( checked: boolean ) => void;
  /** Visible label; the button's contents give the switch its accessible name. */
  children: React.ReactNode;
  disabled?: boolean;
  /**
   * `public` uses the public-interactions.css skin (.public-switch) and shows the On/Off state;
   * `workspace` uses the form-controls.css skin (.ui-switch). Same markup and semantics.
   */
  appearance?: SwitchAppearance;
}

/** The one binary-setting control (role="switch"). Not for tabs, filters or disclosures. */
export default function Switch( { checked, onChange, children, disabled = false, appearance = 'public' }: SwitchProps ) {
  const base = appearance === 'public' ? 'public-switch' : 'ui-switch';
  return <button type="button" data-public-ui="" className={ base } role="switch" aria-checked={ checked } disabled={ disabled } onClick={ () => onChange( !checked ) }>
    <span className={ base + '-label' }>{ children }</span><span className={ base + '-track' } aria-hidden="true"><i /></span>
    { appearance === 'public' && <span className="public-switch-state" aria-hidden="true">{ checked ? 'On' : 'Off' }</span> }
  </button>;
}
