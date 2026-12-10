import React from 'react';
import Button from './ui/Button';

export interface PublicChoiceOption<T extends string | number> { key: T; label: React.ReactNode; disabled?: boolean }

/** Local selections only. URL categories continue to be real links. */
export function PublicSegmentedControl<T extends string | number>( { options, value, onChange, label, className = '', appearance = 'pills' }: {
  options: readonly PublicChoiceOption<T>[]; value: T; onChange: ( key: T ) => void; label: string; className?: string; appearance?: 'pills' | 'segments';
} ) {
  return <div className={ className } data-public-choice-group={ appearance } role="group" aria-label={ label }>
    { options.map( option => <Button variant="bare" key={ option.key } data-public-choice={ appearance === 'segments' ? 'segment' : 'pill' } aria-pressed={ option.key === value } disabled={ option.disabled } onClick={ () => onChange( option.key ) }>{ option.label }</Button> ) }
  </div>;
}
