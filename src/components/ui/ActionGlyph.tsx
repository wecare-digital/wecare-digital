import React from 'react';
import { FieldGlyph } from './FieldFeedback';

/** V6 action disc reuses the approved V4 feedback glyph for progress.
 * Decorative: native button text or aria-label names the action. */
export default function ActionGlyph( { children, busy = false }: { children?: React.ReactNode; busy?: boolean } ): React.ReactElement {
  if ( busy ) return <FieldGlyph state="checking" />;
  return <span data-wc-action-glyph="" aria-hidden="true">{ children || <svg data-wc-direction-arrow="" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M5 12h14m-6-6 6 6-6 6" /></svg> }</span>;
}
