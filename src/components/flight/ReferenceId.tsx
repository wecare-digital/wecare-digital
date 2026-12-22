import React from 'react';
import Button from '../ui/Button';
import { useActionCopy } from '../../hooks/useActionCopy';
import { searchReference } from '../../lib/searchReference';
/**
 * A labelled, selectable and copyable UUID. Nothing renders unless the value is a canonical UUID.
 * Without the Clipboard API the control says so and the ID stays one-tap selectable for a manual copy.
 */
export default function ReferenceId( { label, value, focusRef }: { label: string; value?: string; focusRef?: React.Ref<HTMLParagraphElement> } ) {
  const copy = useActionCopy();
  const id = searchReference( value );
  if ( !id ) return null;
  const failed = copy.isFailed( id );
  return (
    <p className="flight-ref" ref={ focusRef } tabIndex={ focusRef ? -1 : undefined }>
      <strong>{ label }:</strong> <code className="flight-ref-id">{ id }</code>
      <Button type="button" variant="secondary" size="sm" glyph={ false } ariaLabel={ `Copy ${ label.toLowerCase() }` } onClick={ () => { void copy( id ); } }>
        { copy.isCopied( id ) ? 'Copied' : failed ? 'Select the ID to copy' : 'Copy' }
      </Button>
      <style jsx>{`
        .flight-ref{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0;font-size:var(--public-meta-size,14px);min-width:0}
        .flight-ref:focus{outline:none}
        .flight-ref-id{font-family:inherit;overflow-wrap:anywhere;word-break:break-all;user-select:all;-webkit-user-select:all}
      `}</style>
    </p>
  );
}
