import React, { useEffect, useId, useState } from 'react';

export type FieldFeedbackState = 'valid' | 'invalid' | 'checking' | 'unavailable' | 'readonly';
const labels: Record<FieldFeedbackState,string> = {
  valid: 'Valid format', invalid: 'Correction required', checking: 'Checking', unavailable: 'Unavailable', readonly: 'Read only',
};

/** Presentation only. Callers provide real validation/provider states and safe, actionable copy.
 * A local valid format is never represented as a confirmed server result. */
export function FieldGlyph( { state, size }: { state: FieldFeedbackState; size?: number } ) {
  return <span data-field-feedback-glyph={ state } aria-hidden="true" style={ size ? { inlineSize: size, blockSize: size } : undefined }><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false">
    { state === 'valid' ? <path d="m5 12 4 4 10-10" /> :
      state === 'checking' ? <path d="M21 12a9 9 0 1 1-9-9" /> :
      state === 'readonly' ? <><rect x="6" y="10" width="12" height="10" rx="2" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></> :
      state === 'unavailable' ? <><path d="M20 12a8 8 0 0 0-13-6M4 9a8 8 0 0 0 12 10M3 3l18 18" /></> :
      <><circle cx="12" cy="12" r="9" /><path d="M12 7v6m0 3v1" /></> }
  </svg></span>;
}

export function FieldFeedback( { state, message, id, label }: { state: FieldFeedbackState; message?: string; id?: string; label?: string } ) {
  const uid = useId();
  const [ open, setOpen ] = useState( false );
  useEffect( () => () => { setOpen( false ); }, [ message, state ] );
  const text = label || labels[state];
  const detailId = uid + '-detail';
  return <>
    <span data-field-feedback-announcement="" id={ id || uid } role={ state === 'invalid' || state === 'unavailable' ? 'alert' : 'status' } aria-atomic="true">{ message || text }</span>
    { message ? <button type="button" data-public-ui="" data-field-feedback-icon="" aria-label={ text + ( open ? ' — hide details' : ' — show details' ) } aria-expanded={ open } aria-controls={ detailId } onClick={ () => setOpen( value => !value ) } onKeyDown={ event => { if ( event.key === 'Escape' && open ) { event.stopPropagation(); setOpen( false ); } } }><FieldGlyph state={ state } /></button>
      : <span data-field-feedback-icon="" aria-hidden="true"><FieldGlyph state={ state } /></span> }
    { message && <p id={ detailId } data-field-feedback-detail="" hidden={ !open }>{ message }</p> }
  </>;
}

/** Stable wrapper keeps interactive error disclosure OUTSIDE any wrapping label. */
export default function FieldFeedbackFrame( { children, state, message, id, label, wide = false }: {
  children: React.ReactNode; state?: FieldFeedbackState; message?: string; id?: string; label?: string; wide?: boolean;
} ) {
  return <div data-field-feedback-frame="" data-field-state={ state } data-field-wide={ wide ? 'true' : undefined }>
    { children }
    { state && <FieldFeedback state={ state } message={ message } id={ id } label={ label } /> }
  </div>;
}
