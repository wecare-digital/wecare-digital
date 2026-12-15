import React from 'react';
import { PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';

/** V15 uses the Shop palette in displayed order; no timer or new colours. */
export function searchResultPaint(index:number):React.CSSProperties {
  const count=PUBLIC_SHELF_CARD_PALETTE.length;
  const palette=PUBLIC_SHELF_CARD_PALETTE[((index%count)+count)%count];
  return {'--search-result-fill':palette.fill,'--search-result-accent':palette.accent,
    '--search-result-delay':Math.min(Math.max(index,0),4)*30+'ms'} as React.CSSProperties;
}
/** Callers retain the native link, option or button and its access semantics. */
export function SearchResultCopy({children}:{children:React.ReactNode}) {
  return <span data-public-search-result-copy="">{children}</span>;
}
export function SearchResultArrow({className,selected=false}:{className?:string;selected?:boolean}) {
  return <span className={className} data-public-search-result-arrow="" data-result-check={selected?'true':undefined} aria-hidden="true">
    <svg viewBox="0 0 24 24" focusable="false"><path d={selected?'m6 12 4 4 8-9':'M5 12h14m-6-6 6 6-6 6'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </span>;
}
