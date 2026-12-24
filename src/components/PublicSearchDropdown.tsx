import React, { useEffect, useId, useRef, useState } from 'react';
import { PublicSearchAccessories, PublicSearchLabel, PublicResultCheck } from './PublicSearchControls';
import SearchMatchText from './SearchMatchText';
import { rankPickerOptions } from '../lib/navigationSearch';
import Button from './ui/Button';

export interface PublicSearchOption {
  key: string;
  label: string;
  unit?: string;
  searchText?: string;
}
export function filterPublicOptions( options: readonly PublicSearchOption[], query: string ) {
  return rankPickerOptions( options, query, option => option.label, option => [ option.unit || '', option.searchText || '' ], option => option.key );
}

export function PublicLimeArrow( { direction = 'down' }: { direction?: 'down' | 'up' | 'left' | 'right' } ) {
  return <span className="public-lime-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d={ direction === 'left' ? 'M19 12H5m7-7-7 7 7 7' : direction === 'right' ? 'M5 12h14m-7-7 7 7-7 7' : direction === 'up' ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6' } /></svg><style jsx>{`
    .public-lime-arrow{display:inline-flex;align-items:center;justify-content:center;width:var(--public-field-accessory-disc,32px);height:var(--public-field-accessory-disc,32px);flex:0 0 var(--public-field-accessory-disc,32px);border-radius:50%;background:var(--public-brand-lime,#d1f470);color:var(--public-brand-green,#1a1a1a)}
    .public-lime-arrow svg{width:18px;height:18px;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;fill:none}
    @media(forced-colors:active){.public-lime-arrow{border:1px solid ButtonText}}
  `}</style></span>;
}

/** Same interaction and visual tokens as the public language widget. No native select or network call. */
export default function PublicSearchDropdown( { label, options, value, onChange, searchPlaceholder, compactCurrency = false, quiet = false, density = 'standard', currencyLayout = 'inline', previewVoice = false }: { label: string; searchPlaceholder?: string; compactCurrency?: boolean; quiet?: boolean; density?: 'standard' | 'compact'; currencyLayout?: 'inline' | 'stacked'; previewVoice?: boolean; options: readonly PublicSearchOption[]; value: string; onChange: ( key: string ) => void } ) {
  const id = useId();
  const root = useRef<HTMLDivElement>( null );
  const trigger = useRef<HTMLButtonElement>( null );
  const input = useRef<HTMLInputElement>( null );
  const list = useRef<HTMLDivElement>( null );
  const [ open, setOpen ] = useState( false );
  const [ query, setQuery ] = useState( '' );
  const [ active, setActive ] = useState( 0 );
  const selected = options.find( item => item.key === value );
  const hits = filterPublicOptions( options, query );
  const index = Math.min( active, Math.max( 0, hits.length - 1 ) );
  const close = ( focus = false ) => { setOpen( false ); setQuery( '' ); if ( focus ) trigger.current?.focus( { preventScroll: true } ); };
  const show = () => { setQuery( '' ); setActive( Math.max( 0, options.findIndex( item => item.key === value ) ) ); setOpen( true ); };
  const choose = ( key: string ) => { onChange( key ); close( true ); };
  useEffect( () => {
    if ( !open ) return;
    input.current?.focus( { preventScroll: true } );
    const outside = ( event: PointerEvent ) => { if ( !root.current?.contains( event.target as Node ) ) setOpen( false ); };
    document.addEventListener( 'pointerdown', outside );
    return () => document.removeEventListener( 'pointerdown', outside );
  }, [ open ] );
  useEffect( () => {
    if ( !open || !list.current ) return;
    const item = list.current.children[ index ] as HTMLElement | undefined;
    if ( item ) {
      const bounds = list.current.getBoundingClientRect();
      const rect = item.getBoundingClientRect();
      if ( rect.top < bounds.top ) list.current.scrollTop -= bounds.top - rect.top;
      else if ( rect.bottom > bounds.bottom ) list.current.scrollTop += rect.bottom - bounds.bottom;
    }
  }, [ open, index, query ] );
  return (
    <div className={ compactCurrency ? 'public-picker is-compact-currency' : 'public-picker' } ref={ root } data-quiet={ quiet ? 'true' : undefined } data-density={ density } data-currency-layout={ currencyLayout } onBlur={ event => { if ( event.relatedTarget && !event.currentTarget.contains( event.relatedTarget as Node ) ) close(); } }>
      {/* The accessible name includes the actual visible value, unit and item count
          (WCAG Label in Name), not a separately assembled string that can drift. */}
      <span id={ id + '-context' } hidden>{ label }</span>
      <Button data-wcs="components-publicsearchdropdown" variant="bare" className="public-picker-trigger" ref={ trigger } title={ compactCurrency ? selected?.label : undefined } aria-labelledby={ id + '-context ' + id + '-value ' + id + '-count' } aria-expanded={ open } aria-haspopup="listbox" aria-controls={ open ? id + '-list' : undefined } disabled={ !options.length }
        onClick={ () => open ? close() : show() } onKeyDown={ event => { if ( event.key === 'ArrowDown' && !open ) { event.preventDefault(); show(); } } }>
        <span id={ id + '-value' } className="public-picker-label">{ compactCurrency && selected ? <><span className="public-picker-currency-code" data-wc-no-translate="true">{ selected.unit || selected.key }</span>{ selected.label !== ( selected.unit || selected.key ) && <>{ ' ' }<span className="public-picker-currency-name">{ selected.label }</span></> }</> : <>{ selected?.label || 'Select' }{ selected?.unit && <small data-wc-no-translate="true"> { selected.unit }</small> }</> }</span>{ ' ' }<span id={ id + '-count' } className="public-picker-count">{ options.length } { options.length === 1 ? 'option' : 'options' }</span><PublicLimeArrow direction={ open ? 'up' : 'down' } />
      </Button>
      { open && <div className="public-picker-panel" data-public-picker-panel="" data-public-form-picker-motion="" onKeyDown={ event => { if ( event.key === 'Escape' ) { event.preventDefault(); event.stopPropagation(); close( true ); } } }>
        <div className="public-picker-search" data-public-picker-search="">
                <PublicSearchLabel>{ searchPlaceholder || 'Search ' + label.toLowerCase() }</PublicSearchLabel>
          <input ref={ input } role="combobox" type="text" aria-label={ 'Search ' + label.toLowerCase() } placeholder={ searchPlaceholder || 'Search ' + label.toLowerCase() } autoComplete="off" spellCheck={ false } aria-expanded="true" aria-autocomplete="list" aria-controls={ id + '-list' } aria-activedescendant={ hits.length ? id + '-option-' + index : undefined } value={ query }
            onChange={ event => { setQuery( event.currentTarget.value ); setActive( 0 ); } }
            onKeyDown={ event => {
              if ( event.nativeEvent.isComposing ) return;
              if ( event.key === 'ArrowDown' || event.key === 'ArrowUp' ) { event.preventDefault(); if ( hits.length ) setActive( ( index + ( event.key === 'ArrowDown' ? 1 : -1 ) + hits.length ) % hits.length ); }
              else if ( event.key === 'Enter' && hits[ index ] ) { event.preventDefault(); choose( hits[ index ].key ); }
            } } />
          <PublicSearchAccessories query={ query } inline previewVoice={ previewVoice } onClear={ () => { setQuery( '' ); setActive( 0 ); } } onTranscript={ value => { setQuery( value.slice( 0, 120 ) ); setActive( 0 ); } } />
        </div>
        <div className="public-picker-list" ref={ list } id={ id + '-list' } role="listbox" aria-label={ label }>
          { hits.map( ( option, i ) => <Button data-wcs="components-publicsearchdropdown" variant="bare" key={ option.key } id={ id + '-option-' + i } role="option" data-public-ui="" data-public-picker-option="" data-active={ i === index ? 'true' : undefined } tabIndex={ -1 } aria-selected={ option.key === value } className={ i === index ? 'is-active' : '' } onMouseDown={ event => event.preventDefault() } onClick={ () => choose( option.key ) } onMouseEnter={ () => setActive( i ) }><span><SearchMatchText text={ option.label } query={ query } /></span><small data-wc-no-translate="true">{ option.unit }</small><PublicResultCheck selected={ option.key === value } /></Button> ) }
        </div>
        { !hits.length && <p className="public-picker-empty">No results</p> }
        <div className="public-picker-footer" role="status" aria-live="polite">{ query.trim() ? hits.length + ' of ' + options.length : options.length } { options.length === 1 ? 'option' : 'options' }</div>
      </div> }
      <style jsx>{`
        .public-picker{position:relative;min-width:0}
        .public-picker-trigger{display:flex;align-items:center;gap:8px;width:100%;min-height:52px;padding:8px 10px 8px 12px;text-align:start;border:0;border-radius:var(--public-picker-radius);background:var(--public-control-surface);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size);font-weight:600;cursor:pointer} :global([data-wcs="components-publicsearchdropdown"].public-picker-trigger){display:flex;align-items:center;gap:8px;width:100%;min-height:52px;padding:8px 10px 8px 12px;text-align:start;border:0;border-radius:var(--public-picker-radius);background:var(--public-control-surface);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size);font-weight:600;cursor:pointer}
        .public-picker[data-density=compact] .public-picker-trigger{min-height:44px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor))} .public-picker[data-density=compact] :global([data-wcs="components-publicsearchdropdown"].public-picker-trigger){min-height:44px;font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        .public-picker[data-quiet=true] .public-picker-count,.public-picker[data-quiet=true] .public-picker-footer{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
        .public-picker-label{flex:1;min-width:0;overflow-wrap:anywhere}.public-picker-label small{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:400;color:var(--public-brand-green,#1a1a1a)}
        .public-picker-count,.public-picker-footer,.public-picker-list small{font-size:var(--public-meta-size,14px);font-weight:400;color:var(--public-brand-green,#1a1a1a);white-space:nowrap}
        /* Currency pairs can be narrow even on desktop. Keep the ISO code intact,
           truncate only the secondary name, and show the full count in the menu.
           The referenced count and full name remain available to assistive technology. */
        .public-picker.is-compact-currency .public-picker-label{display:flex;align-items:baseline;gap:6px;min-width:0;white-space:nowrap;overflow:hidden}
        .public-picker-currency-code{flex:0 0 auto;white-space:nowrap}
        .public-picker-currency-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:var(--public-meta-size,14px);font-weight:400;color:var(--public-brand-green,#1a1a1a)}
        .public-picker.is-compact-currency .public-picker-count{display:none}
        .public-picker.is-compact-currency .public-picker-list button>span{overflow-wrap:break-word;word-break:normal} .public-picker.is-compact-currency .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"])>span{overflow-wrap:break-word;word-break:normal}
        .public-picker[data-currency-layout=stacked] .public-picker-label{display:flex;flex-direction:column;align-items:flex-start;gap:4px;white-space:normal;overflow:visible}
        .public-picker[data-currency-layout=stacked] .public-picker-currency-name{white-space:normal;overflow:visible;text-overflow:clip}
        .public-picker-panel{position:absolute;top:calc(100% + 5px);inset-inline:0;min-width:0;z-index:var(--public-picker-z,40);padding:0}
        .public-picker-search{min-width:0}
        @media (forced-colors:active){.public-picker-search:focus-within{border-bottom-color:Highlight;outline:2px solid Highlight;outline-offset:-2px}}
        .public-picker-search input,.public-picker-search input:focus{flex:1;min-width:0;width:0;min-height:42px;padding:0;border:0;border-radius:var(--public-search-field-radius);outline:0;box-shadow:none;background:transparent;font:inherit;font-size:var(--public-supporting-size,16px);font-weight:600;color:var(--public-brand-green)}
        .public-picker-list{max-height:min(240px,40vh);overflow-y:auto;overscroll-behavior:contain;padding:4px 6px}
        .public-picker-list button{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:var(--public-picker-option-height);padding:10px 8px;border:0;border-radius:var(--public-picker-option-radius);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size,16px);font-weight:600;text-align:start;cursor:pointer} .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"]){display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:var(--public-picker-option-height);padding:10px 8px;border:0;border-radius:var(--public-picker-option-radius);color:var(--public-brand-green);font:inherit;font-size:var(--public-supporting-size,16px);font-weight:600;text-align:start;cursor:pointer}
        .public-picker-list button>span{min-width:0;overflow-wrap:anywhere} .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"])>span{min-width:0;overflow-wrap:anywhere}
        .public-picker-list button.is-active{box-shadow:none} .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"].is-active){box-shadow:none}
        .public-picker-trigger:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:2px} :global([data-wcs="components-publicsearchdropdown"].public-picker-trigger:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:2px}
        .public-picker-footer{padding:9px 6px;border:0}
        .public-picker-empty{padding:12px 6px;margin:0;font-size:max(var(--public-meta-size),var(--public-phone-text-floor))}
        @media(forced-colors:active){.public-picker-search:focus-within{outline:2px solid Highlight}.public-picker-list button[aria-selected=true],.public-picker-list button.is-active{outline:2px solid Highlight;outline-offset:-2px} .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"][aria-selected=true]),.public-picker-list :global(button[data-wcs="components-publicsearchdropdown"].is-active){outline:2px solid Highlight;outline-offset:-2px} .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"][aria-selected=true]), .public-picker-list :global(button[data-wcs="components-publicsearchdropdown"].is-active){outline:2px solid Highlight;outline-offset:-2px}}
      `}</style>
    </div>
  );
}
