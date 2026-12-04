import React from 'react';
import Link from 'next/link';
import { PublicProgressIndicator } from './PublicProgress';

/** URL pagination: the page selector is native HTML disclosure with crawlable links, including no-JS navigation. */
export function pageWindow ( page: number, totalPages: number ): ( number | null )[] {
  if ( totalPages <= 7 ) return Array.from( { length: totalPages }, ( _, i ) => i + 1 );
  const around = [ page - 1, page, page + 1 ].filter( n => n > 1 && n < totalPages );
  const shown = [ 1, ...around, totalPages ];
  const out: ( number | null )[] = [];
  for ( let i = 0; i < shown.length; i++ ) {
    if ( i > 0 && shown[ i ] - shown[ i - 1 ] > 1 ) out.push( null );
    out.push( shown[ i ] );
  }
  return out;
}

interface PagerProps {
  page: number; totalPages: number; hrefFor: ( page: number ) => string; ariaLabel: string; prevLabel?: string; nextLabel?: string;
}

const Pager: React.FC<PagerProps> = ( { page, totalPages, hrefFor, ariaLabel, prevLabel = 'Newer', nextLabel = 'Older' } ) => {
  const progress = totalPages <= 1 ? 100 : page / totalPages * 100;
  return <nav className="pager" aria-label={ ariaLabel }>
    <PublicProgressIndicator value={ progress } label="Position through the pages" valueText={ 'Page ' + page + ' of ' + totalPages } />
    <div className="pager-row">
      <span data-wc-no-translate="true">Page { page } of { totalPages }</span>
      { totalPages > 1 && <details className="pager-picker">
        <summary>Choose page</summary>
        <div className="pager-options" data-public-picker-panel="">
          { Array.from( { length: totalPages }, ( _, i ) => i + 1 ).map( n =>
            <Link key={ n } href={ hrefFor( n ) } prefetch={ false } className="pager-option" data-public-picker-option=""
              aria-current={ n === page ? 'page' : undefined }
              rel={ n === page - 1 ? 'prev' : n === page + 1 ? 'next' : undefined }
              aria-label={ n === page - 1 ? prevLabel + ' page ' + n : n === page + 1 ? nextLabel + ' page ' + n : 'Page ' + n }>Page { n }</Link>
          ) }
        </div>
      </details> }
    </div>
    <style jsx>{`
      .pager{display:flex;flex-direction:column;gap:10px;margin:48px 0 0;padding:24px 0 0;border-top:1px solid var(--public-hairline);min-width:0}
      .pager-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;color:var(--public-muted);font-size:var(--public-supporting-size)}
      .pager-picker{position:relative;max-width:100%;color:var(--public-brand-green)}
      .pager-picker summary{display:list-item;min-height:44px;box-sizing:border-box;align-content:center;padding:8px 12px;background:var(--public-control-surface);border:0;border-radius:var(--public-picker-radius);cursor:pointer;font-weight:600}
      .pager-options{position:absolute;inset-inline-end:0;top:calc(100% + 4px);z-index:5;background:var(--public-bg);border-radius:var(--public-picker-radius);padding:5px;width:min(220px,75vw);max-height:280px;overflow:auto;box-shadow:var(--public-picker-panel-shadow)}
      .pager-options :global(.pager-option){display:flex;min-height:var(--public-picker-option-height);align-items:center;padding:10px 8px;border-radius:var(--public-picker-option-radius);color:var(--public-brand-green);text-decoration:none}
      .pager-options :global(.pager-option[aria-current=page]){background:var(--public-brand-lime);font-weight:650}
      .pager-picker summary:focus-visible,.pager-options :global(.pager-option:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}
    `}</style>
  </nav>;
};
export default Pager;
