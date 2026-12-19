import React from 'react';
import IconButton from './ui/IconButton';

interface SearchClearButtonProps {
  query: string;
  onClear: () => void;
  placement?: 'before-mic' | 'end' | 'inline';
}

/** An explicit, keyboard-accessible clear control alongside the shared voice mic.
 * Native search cancellation varies across browsers; keep this target consistent.
 */
export default function SearchClearButton( { query, onClear, placement = 'before-mic' }: SearchClearButtonProps ) {
  if ( !query ) return null;
  return (
    <>
      <IconButton data-wcs="components-searchclearbutton" variant="ghost" size="sm" className={ `public-search-clear is-${placement}` } ariaLabel="Clear search" title="Clear search"
        onPointerDown={ event => { if ( event.button === 0 ) event.preventDefault(); } }
        onClick={ event => {
          const input = event.currentTarget.parentElement?.querySelector<HTMLInputElement>( 'input' );
          onClear();
          input?.focus( { preventScroll: true } );
        } }>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </IconButton>
      <style jsx>{`
        .public-search-clear{
          position:absolute;inset-inline-end:44px;top:50%;transform:translateY(-50%);z-index:2;
          display:grid;place-items:center;width:44px;height:44px;padding:0;
          border:0;border-radius:var(--public-hover-radius);background:transparent;color:var(--public-brand-green,#1a1a1a);
          cursor:pointer;
        } :global([data-wcs="components-searchclearbutton"].public-search-clear){
          position:absolute;inset-inline-end:44px;top:50%;transform:translateY(-50%);z-index:2;
          display:grid;place-items:center;width:44px;height:44px;padding:0;
          border:0;border-radius:var(--public-hover-radius);background:transparent;color:var(--public-brand-green,#1a1a1a);
          cursor:pointer;
        }
        .public-search-clear.is-end{inset-inline-end:0} :global([data-wcs="components-searchclearbutton"].public-search-clear.is-end){inset-inline-end:0}
        .public-search-clear.is-inline{position:static;transform:none;flex:0 0 44px} :global([data-wcs="components-searchclearbutton"].public-search-clear.is-inline){position:static;transform:none;flex:0 0 44px}
        @media (hover:hover) and (pointer:fine){.public-search-clear:hover{background:var(--public-hover-surface);color:var(--public-brand-green)} :global([data-wcs="components-searchclearbutton"].public-search-clear:hover){background:var(--public-hover-surface);color:var(--public-brand-green)}}
        .public-search-clear svg{width:18px;height:18px;display:block} :global([data-wcs="components-searchclearbutton"].public-search-clear) svg{width:18px;height:18px;display:block}
        .public-search-clear:focus-visible{outline:2px solid var(--public-text,#1a1a1a);outline-offset:-3px} :global([data-wcs="components-searchclearbutton"].public-search-clear:focus-visible){outline:2px solid var(--public-text,#1a1a1a);outline-offset:-3px}
      `}</style>
    </>
  );
}
