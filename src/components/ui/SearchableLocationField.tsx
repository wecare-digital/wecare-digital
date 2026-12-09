import React from 'react';
import { PublicSearchAccessories, PublicSearchLabel } from '../PublicSearchControls';

export interface LocationSuggestion {
  name: string;
  addr?: string;
  /** Present when the suggestion came from the provider, which shows its credit. */
  prediction?: unknown;
}

export type LocationSearchStatus = 'idle' | 'searching' | 'no-results' | 'unavailable';

export interface SearchableLocationFieldProps<T extends LocationSuggestion> {
  /** Integrated visual label (the input keeps its own accessible name). */
  label: React.ReactNode;
  value: string;
  onChange: ( value: string ) => void;
  onFocus?: () => void;
  onKeyDown?: ( event: React.KeyboardEvent<HTMLInputElement> ) => void;
  /** Accessible name of the input, usually including the selected location. */
  ariaLabel: string;
  /** Selected location shown while the query is empty. */
  placeholder?: string;
  /** Marks the placeholder as the selected value, so it uses value paint. */
  selectedPlaceholder?: boolean;
  id?: string;
  /** Listbox id; option ids are `${optionIdPrefix}${index}`. */
  listId: string;
  optionIdPrefix: string;
  listLabel: string;
  /** True while this field owns the open suggestion list. */
  open: boolean;
  results: readonly T[];
  activeIndex: number;
  onActiveIndexChange: ( index: number ) => void;
  onChoose: ( result: T ) => void;
  status: LocationSearchStatus;
  /** Visible text for the unavailable state; the owner supplies its existing message. */
  unavailableText: React.ReactNode;
  onClear: () => void;
  voiceAriaLabel?: string;
  onTranscript?: ( transcript: string ) => void;
  size?: 'compact' | 'standard';
  /** Hides the provider credit where an attribution exemption applies. */
  hideProviderCredit?: boolean;
  /** Layout and page classes for the field wrapper. */
  className?: string;
}

/**
 * Location search with a selected location, an editable query, an integrated label and an
 * autocomplete list (ARIA 1.2 combobox). Query, provider, keyboard and selection state stay
 * with the owner; this component only renders them. Styles live in form-controls.css
 * (`ui-location-*`) so owners with scoped styles can still theme the parts.
 */
export default function SearchableLocationField<T extends LocationSuggestion>( {
  label, value, onChange, onFocus, onKeyDown, ariaLabel, placeholder, selectedPlaceholder = false, id,
  listId, optionIdPrefix, listLabel, open, results, activeIndex, onActiveIndexChange, onChoose,
  status, unavailableText, onClear, voiceAriaLabel, onTranscript, size = 'compact',
  hideProviderCredit = false, className = '',
}: SearchableLocationFieldProps<T> ) {
  const expanded = open && results.length > 0;
  return (
    <div className={ [ 'ui-location-field', className ].filter( Boolean ).join( ' ' ) } data-public-search-field={ size }>
      <PublicSearchLabel>{ label }</PublicSearchLabel>
      <input
        id={ id }
        data-public-selected-placeholder={ selectedPlaceholder ? '' : undefined }
        type="search"
        role="combobox"
        value={ value }
        onChange={ e => onChange( e.target.value ) }
        onFocus={ onFocus }
        onKeyDown={ onKeyDown }
        aria-label={ ariaLabel }
        // ARIA 1.2: a combobox needs aria-controls only while its popup is
        // shown, and the listbox is rendered only then.
        aria-controls={ expanded ? listId : undefined }
        aria-autocomplete="list"
        aria-expanded={ expanded }
        aria-activedescendant={ open && activeIndex >= 0 ? `${optionIdPrefix}${activeIndex}` : undefined }
        placeholder={ placeholder }
        autoComplete="off"
        autoCorrect="off"
        spellCheck={ false }
      />
      <PublicSearchAccessories query={ value } onClear={ onClear } ariaLabel={ voiceAriaLabel } onTranscript={ onTranscript } />
      { expanded && (
        <div className="ui-location-panel" data-public-picker-panel=""><ul className="ui-location-results" id={ listId } role="listbox" aria-label={ listLabel }>
          { results.map( ( result, idx ) => (
            <li
              key={ `${listId}-${result.name}-${result.addr}-${idx}` }
              id={ `${optionIdPrefix}${idx}` }
              role="option"
              data-public-picker-option=""
              aria-selected={ activeIndex === idx }
              className={ activeIndex === idx ? 'is-active' : '' }
              onPointerDown={ e => { e.preventDefault(); onChoose( result ); } }
              onMouseEnter={ () => onActiveIndexChange( idx ) }
            >
              <strong>{ result.name }</strong>{ result.addr && <small>{ result.addr }</small> }
            </li>
          ) ) }
        </ul><div className="ui-location-count"><span role="status">{ results.length } { results.length === 1 ? 'result' : 'results' }</span>{ !hideProviderCredit && results.some( r => r.prediction ) && <span className="ui-location-credit" translate="no" data-wc-no-translate="true">Google Maps</span> }</div></div>
      ) }
      { open && status === 'searching' && <span className="ui-location-sr-only" role="status">Searching places…</span> }
      { open && status === 'no-results' && <span className="ui-location-empty" role="status">0 results</span> }
      { open && status === 'unavailable' && <span className="ui-location-empty" role="status">{ unavailableText }</span> }
    </div>
  );
}
