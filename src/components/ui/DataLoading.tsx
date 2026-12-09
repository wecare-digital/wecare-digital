import React from 'react';
import { FieldGlyph } from './FieldFeedback';

/** Keep the accessible loading text with the shared progress glyph. */
export default function DataLoading({label = 'Loading…', className}: {label?: string; className?: string}) {
  return <div className={className} data-wc-data-loading="" role="status" aria-atomic="true">
    <FieldGlyph state="checking" /><span>{label}</span>
  </div>;
}
