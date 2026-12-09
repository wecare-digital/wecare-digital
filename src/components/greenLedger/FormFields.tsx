import Select from '../ui/Select';
/**
 * Form controls for the Green Ledger energy calculator.
 *
 * Every control has a visible <label>, a "Why do we need this?" disclosure built on native
 * <details>/<summary> (keyboard and screen reader support with no script), and an inline error
 * linked with aria-describedby. Numeric fields start blank: blank is UNKNOWN, 0 is a stated zero.
 * Classes are gl- prefixed; shared screen and print rules live in GreenLedgerStyles.tsx.
 */
import React from 'react';
import FieldFeedbackFrame from '../ui/FieldFeedback';
import type { FieldOption, FieldSpec } from '../../lib/greenLedger/fields';

export const domId = ( key: string ): string => `gl-${ key.replace( /[^a-zA-Z0-9_-]/g, '-' ) }`;

interface ShellProps {
  idBase: string;
  spec: FieldSpec;
  labelOverride?: string;
  error?: string;
  children: ( aria: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string } ) => React.ReactNode;
}

const Shell: React.FC<ShellProps> = ( { idBase, spec, labelOverride, error, children } ) => {
  const id = domId( idBase );
  const errId = `${ id }-error`;
  return (
    <div className={ `gl-field${ error ? ' has-error' : '' }` }>
      <FieldFeedbackFrame state={ error ? 'invalid' : undefined } message={ error } id={ errId }>
      <div className="public-outlined-field" data-public-integrated-field="">
        <label htmlFor={ id } className="gl-label">
        { labelOverride ?? spec.label }
        { spec.unit ? <span className="gl-unit"> ({ spec.unit })</span> : null }
      </label>
        { children( { id, 'aria-invalid': Boolean( error ), 'aria-describedby': error ? errId : undefined } ) }
      </div>
      </FieldFeedbackFrame>
      <details className="gl-help">
        <summary data-public-action="" data-public-disclosure="action" data-wc-action="secondary"><span>Why do we need this?</span><span data-wc-action-glyph="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="m6 9 6 6 6-6" /></svg></span></summary>
        <p>{ spec.help }</p>
      </details>
    </div>
  );
};

interface TextProps {
  idBase: string;
  spec: FieldSpec;
  value: string;
  onChange: ( v: string ) => void;
  error?: string;
  labelOverride?: string;
}

export const TextField: React.FC<TextProps> = ( { idBase, spec, value, onChange, error, labelOverride } ) => {
  const numeric = spec.kind === 'decimal' || spec.kind === 'integer';
  return (
    <Shell idBase={ idBase } spec={ spec } error={ error } labelOverride={ labelOverride }>
      { ( aria ) => (
        <input
          { ...aria }
          className="gl-input" data-public-form-field=""
          type="text"
          inputMode={ spec.kind === 'integer' ? 'numeric' : numeric ? 'decimal' : 'text' }
          autoComplete="off"
          spellCheck={ false }
          maxLength={ spec.maxLength ?? 40 }
          value={ value }
          onChange={ ( e ) => onChange( e.target.value ) }
        />
      ) }
    </Shell>
  );
};

interface SelectProps {
  idBase: string;
  spec: FieldSpec;
  value: string;
  options: readonly FieldOption[];
  onChange: ( v: string ) => void;
  error?: string;
  labelOverride?: string;
}

export const SelectField: React.FC<SelectProps> = ( { idBase, spec, value, options, onChange, error, labelOverride } ) => (
  <Shell idBase={ idBase } spec={ spec } error={ error } labelOverride={ labelOverride }>
    { ( aria ) => (
      <Select id={ aria.id } ariaLabel={ labelOverride ?? spec.label } invalid={ aria['aria-invalid'] }
        describedBy={ aria['aria-describedby'] } className="gl-input" menuClassName="public-checkout-select"
        value={ value } onChange={ onChange } options={ options.map( o => ({ value:o.value,label:o.label }) ) } />
    ) }
  </Shell>
);

interface CheckProps {
  idBase: string;
  spec: FieldSpec;
  checked: boolean;
  onChange: ( v: boolean ) => void;
}

export const CheckboxField: React.FC<CheckProps> = ( { idBase, spec, checked, onChange } ) => {
  const id = domId( idBase );
  return (
    <div className="gl-field gl-check">
      <div className="gl-check-row">
        <input id={ id } className="gl-checkbox" type="checkbox" checked={ checked } onChange={ ( e ) => onChange( e.target.checked ) } />
        <label htmlFor={ id } className="gl-label">{ spec.label }</label>
      </div>
      <details className="gl-help">
        <summary data-public-action="" data-public-disclosure="action" data-wc-action="secondary"><span>Why do we need this?</span><span data-wc-action-glyph="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="m6 9 6 6 6-6" /></svg></span></summary>
        <p>{ spec.help }</p>
      </details>
    </div>
  );
};
