import React from 'react';
import { FieldGlyph } from './FieldFeedback';

/** Keep the accessible loading text with the shared progress glyph. */
export default function DataLoading({label = 'Loading…', className, panel = false}: {label?: string; className?: string; panel?: boolean}) {
  return <div className={className} data-wc-data-loading="" data-data-state="loading" aria-busy="true" data-wc-loading-panel={panel ? '' : undefined} role="status" aria-atomic="true">
    <FieldGlyph state="checking" /><span>{label}</span>
  </div>;
}
