import React from 'react';

/** Shared discovery copy/arrow. The caller owns links, combobox options and tool
 * buttons, IDs, accessible names, selection and authorization. No extra action. */
export function SearchResultCopy({children}:{children:React.ReactNode}) {
  return <span data-public-search-result-copy="">{children}</span>;
}
export function SearchResultArrow({className}:{className?:string}) {
  return <span className={className} data-public-search-result-arrow="" aria-hidden="true">
    <svg viewBox="0 0 24 24" focusable="false"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </span>;
}
