import React from 'react';

/** V6 action disc uses the approved track and progress arc.
 * Decorative: native button text or aria-label names the action. */
export default function ActionGlyph( { children, busy = false }: { children?: React.ReactNode; busy?: boolean } ): React.ReactElement {
  if ( busy ) return <span data-wc-action-glyph="" aria-hidden="true"><svg data-wc-action-progress="" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" focusable="false"><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 9 9" /></svg></span>;
  return <span data-wc-action-glyph="" aria-hidden="true">{ children || <svg data-wc-direction-arrow="" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M5 12h14m-6-6 6 6-6 6" /></svg> }</span>;
}
