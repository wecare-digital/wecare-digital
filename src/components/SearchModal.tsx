/**
 * Global Search Modal Component
 * Universal workspace search across operational records and navigation
 */

import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import { useRouter } from 'next/router';
import { getAllNavItems } from '../config/navigation';
import * as api from '../api/client';
import { lockScroll, unlockScroll } from '../lib/scrollLock';
import SearchClearButton from './SearchClearButton';
import { PublicSearchLabel } from './PublicSearchControls';
import { PublicLimeArrow } from './PublicSearchDropdown';
import { FieldGlyph } from './ui/FieldFeedback';
import { workspaceResultIndex, workspaceSearchIsCurrent } from '../lib/workspaceControlContracts';

interface SearchResult {
  id: string;
  type: 'contact' | 'message' | 'page' | 'action' | 'order' | 'invoice' | 'service' | 'link';
  title: string;
  subtitle?: string;
  icon: string;
  path?: string;
  action?: () => void;
}

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  contacts?: { id: string; name: string; phone: string }[];
  messages?: { id: string; content: string; contactId: string }[];
}

/**
 * Derived from navigation.ts, NOT a second hand-written list.
 *
 * This used to be 14 hardcoded entries and it had drifted badly: 8 of the 14 were
 * WhatsApp sub-pages, and Ctrl+K could not find [retired public path]/inbox, [retired public path]/sms, [retired public path]/rcs,
 * [retired public path]/ses, [retired public path]/settings, [retired public path]/security or any of the SEO pages - 88 real
 * destinations exist and it knew about 14. A palette that cannot find the unified
 * inbox is worse than no palette, because the user stops trying it.
 *
 * Deriving it means the palette cannot fall behind the sidebar again: adding a
 * route to navigation.ts adds it here. `parent` becomes the subtitle, which is
 * what disambiguates the several pages called "Inbox", "Logs" and "Campaign".
 */
const NAVIGATION_ITEMS: SearchResult[] = getAllNavItems().map( ( item, index ) => ( {
  id: `nav-${index}-${item.path}`,
  type: 'page' as const,
  title: item.label,
  subtitle: item.parent,
  icon: '⊞',
  path: item.path,
} ) );

/** The handful worth offering before anything is typed. */
// FEAT-003: '/workspace/access/security' left this list — Sign-in & MFA relocated into the gear
// panel and is no longer a URL, so it is reached through the gear rather than the palette. The
// Channel Settings hub takes its slot as the sixth default.
const DEFAULT_PATHS = [ '/workspace', '/workspace/communications', '/workspace/customers', '/workspace/commerce',
  '/workspace/payments', '/workspace/service' ];
const DEFAULT_RESULTS: SearchResult[] = DEFAULT_PATHS
  .map( ( p ) => NAVIGATION_ITEMS.find( ( i ) => i.path === p ) )
  .filter( ( i ): i is SearchResult => !!i );

/**
 * Stable empty defaults, and they are load-bearing rather than tidiness.
 *
 * These were inline `contacts = []` / `messages = []` default parameters, which
 * construct a NEW array on every render. Both appear in the search effect's
 * dependency list, so the deps compared unequal every render: type one character,
 * the effect runs, calls setResults with a fresh array, that re-renders, the
 * defaults are new arrays again, the effect runs again - an unbounded render loop
 * the moment anyone typed in the palette.
 *
 * It stayed hidden because the effect returns early while the query is empty, so
 * merely OPENING the palette is fine; only typing trips it. Found by a test that
 * typed into it, which hung.
 */
const NO_CONTACTS: NonNullable<SearchModalProps[ 'contacts' ]> = [];
const NO_MESSAGES: NonNullable<SearchModalProps[ 'messages' ]> = [];

const SearchModal: React.FC<SearchModalProps> = ( {
  isOpen, onClose, contacts = NO_CONTACTS, messages = NO_MESSAGES,
} ) => {
  const router = useRouter();
  const [ query, setQuery ] = useState( '' );
  const [ results, setResults ] = useState<SearchResult[]>( DEFAULT_RESULTS );
  const [ selectedIndex, setSelectedIndex ] = useState( 0 );
  const inputRef = useRef<HTMLInputElement>( null );
  const modalRef = useRef<HTMLDivElement>( null );
  const searchId = useId();
  const listId = searchId + '-results';
  const resultId = ( index: number ) => listId + '-' + index;
  const [ searching, setSearching ] = useState( false );
  const [ partial, setPartial ] = useState( false );
  const requestEpoch = useRef( 0 );
  const closingRef = useRef( false );
  const changeQuery = ( next: string ) => {
    requestEpoch.current += 1;
    setResults( next.trim() ? [] : DEFAULT_RESULTS );
    setSelectedIndex( 0 );
    setSearching( Boolean( next.trim() ) );
    setPartial( false );
    setQuery( next );
  };
  const dismiss = useCallback( () => {
    closingRef.current = true;
    requestEpoch.current += 1;
    onClose();
  }, [ onClose ] );

  // Focus input and lock the document while the palette is open. The lock is shared
  // with the reusable Modal so iOS/Android WebViews do not scroll the page behind it.
  useEffect( () => {
    if ( !isOpen ) return undefined;
    closingRef.current = false;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockScroll();
    setSearching( false );
    setPartial( false );
    setQuery( '' );
    setSelectedIndex( 0 );
    setResults( DEFAULT_RESULTS );
    const timer = window.setTimeout( () => inputRef.current?.focus(), 100 );
    return () => {
      window.clearTimeout( timer );
      closingRef.current = true;
      requestEpoch.current += 1;
      unlockScroll();
      if ( previous?.isConnected ) previous.focus( { preventScroll: true } );
    };
  }, [ isOpen ] );

  // Universal record search. Navigation matches are immediate; operational records are
  // loaded after a short debounce so Ctrl+K does not turn every keystroke into six API calls.
  useEffect( () => {
    if ( !isOpen || closingRef.current ) return;
    const epoch = requestEpoch.current;
    const trimmed = query.trim();
    if ( !trimmed )
    {
      setResults( DEFAULT_RESULTS );
      setSelectedIndex( 0 );
      setSearching( false );
      setPartial( false );
      return;
    }

    const q = trimmed.toLowerCase();
    const navigation = NAVIGATION_ITEMS.filter( item =>
      item.title.toLowerCase().includes( q ) || item.subtitle?.toLowerCase().includes( q )
    );
    const local: SearchResult[] = [ ...navigation ];

    contacts.forEach( contact => {
      if ( contact.name?.toLowerCase().includes( q ) || contact.phone?.includes( trimmed ) )
      {
        local.push( {
          id: `contact-local-${contact.id}`, type: 'contact',
          title: contact.name || contact.phone, subtitle: contact.phone, icon: '◎',
          path: `/workspace/customers?contact=${encodeURIComponent( contact.id )}`,
        } );
      }
    } );
    messages.slice( 0, 100 ).forEach( msg => {
      if ( msg.content?.toLowerCase().includes( q ) )
      {
        local.push( {
          id: `msg-${msg.id}`, type: 'message',
          title: msg.content.substring( 0, 50 ) + ( msg.content.length > 50 ? '…' : '' ),
          subtitle: 'Message', icon: '◇',
          path: `/workspace/communications?view=inbox&contact=${encodeURIComponent( msg.contactId )}`,
        } );
      }
    } );
    setResults( local.slice( 0, 10 ) );
    setSelectedIndex( 0 );
    setSearching( true );
    setPartial( false );

    let cancelled = false;
    const timer = window.setTimeout( () => {
      void ( async () => {
        const [ contactResult, orderResult, invoiceResult, serviceResult, linkResult ] = await Promise.allSettled( [
          api.searchContacts( trimmed, 8 ),
          api.listOrders( { search: trimmed, limit: 25 } ),
          api.listInvoicesEngine( { limit: 500 } ),
          api.listFlowSubmissions( { limit: 250 } ),
          fetch( '/api/links' ).then( response => { if ( !response.ok ) throw new Error( 'Link search unavailable' ); return response.json(); } ),
        ] );
        if ( cancelled || !workspaceSearchIsCurrent( !closingRef.current, epoch, requestEpoch.current ) ) return;

        const records: SearchResult[] = [];

        if ( contactResult.status === 'fulfilled' )
        {
          contactResult.value.forEach( contact => records.push( {
            id: `contact-${contact.contactId}`, type: 'contact',
            title: contact.name || contact.phone || contact.customerUuid || 'Customer',
            subtitle: [ contact.customerUuid, contact.phone, contact.email ].filter( Boolean ).join( ' · ' ),
            icon: '◎',
            path: `/workspace/customers?contact=${encodeURIComponent( contact.contactId )}`,
          } ) );
        }

        if ( orderResult.status === 'fulfilled' )
        {
          ( orderResult.value.orders || [] ).slice( 0, 8 ).forEach( order => records.push( {
            id: `order-${order.orderId}`, type: 'order',
            title: order.orderNumber || order.shortId || order.orderId,
            subtitle: [ order.customerName, order.customerPhone, order.paymentStatus, order.source ].filter( Boolean ).join( ' · ' ),
            icon: '□',
            path: `/workspace/commerce?view=orders&search=${encodeURIComponent( order.orderNumber || order.orderId )}`,
          } ) );
        }

        if ( invoiceResult.status === 'fulfilled' )
        {
          invoiceResult.value.invoices.filter( invoice =>
            [ invoice.invoiceNumber, invoice.invoiceId, invoice.orderId, invoice.customerName,
              invoice.customerPhone, invoice.customerEmail, invoice.paymentId, invoice.referenceId ]
              .some( value => String( value || '' ).toLowerCase().includes( q ) )
          ).slice( 0, 8 ).forEach( invoice => records.push( {
            id: `invoice-${invoice.invoiceId}`, type: 'invoice',
            title: invoice.invoiceNumber || invoice.invoiceId,
            subtitle: [ invoice.customerName, invoice.paymentStatus, invoice.orderId ].filter( Boolean ).join( ' · ' ),
            icon: '▤',
            path: `/workspace/payments?view=ledger&ledger=invoices&search=${encodeURIComponent( invoice.invoiceNumber || invoice.invoiceId )}`,
          } ) );
        }

        if ( serviceResult.status === 'fulfilled' )
        {
          serviceResult.value.filter( item =>
            [ item.submissionNumber, item.requestId, item.referenceId, item.orderId, item.orderNumber,
              item.invoiceId, item.customerUuid, item.senderName, item.customerName, item.phone, item.subject ]
              .some( value => String( value || '' ).toLowerCase().includes( q ) )
          ).slice( 0, 8 ).forEach( item => records.push( {
            id: `service-${item.submissionId}`, type: 'service',
            title: item.submissionNumber || item.requestId || item.referenceId || item.submissionId,
            subtitle: [ item.subject, item.customerName || item.senderName, item.status ].filter( Boolean ).join( ' · ' ),
            icon: '◇',
            path: `/workspace/service?view=requests&search=${encodeURIComponent( item.submissionNumber || item.requestId || item.submissionId )}`,
          } ) );
        }

        if ( linkResult.status === 'fulfilled' )
        {
          const links = Array.isArray( linkResult.value?.links ) ? linkResult.value.links : [];
          links.filter( ( link: any ) =>
            [ link.shortCode, link.shortUrl, link.originalUrl, link.title ]
              .some( value => String( value || '' ).toLowerCase().includes( q ) )
          ).slice( 0, 8 ).forEach( ( link: any ) => records.push( {
            id: `link-${link.shortCode}`, type: 'link',
            title: `/r/${link.shortCode}`,
            subtitle: link.title || link.originalUrl,
            icon: '↗',
            path: '/workspace/communications?view=manage&section=links',
          } ) );
        }

        const seen = new Set<string>();
        const merged = [ ...navigation, ...records, ...local ].filter( item => {
          const key = `${item.type}:${item.id}`;
          if ( seen.has( key ) ) return false;
          seen.add( key );
          return true;
        } );
        setResults( merged.slice( 0, 12 ) );
        setSelectedIndex( 0 );
        setSearching( false );
        setPartial( [ contactResult, orderResult, invoiceResult, serviceResult, linkResult ].some( item => item.status === 'rejected' ) );
      } )();
    }, 250 );

    return () => {
      cancelled = true;
      window.clearTimeout( timer );
    };
  }, [ isOpen, query, contacts, messages ] );

  const activate = useCallback( ( result: SearchResult ) => {
    if ( closingRef.current ) return;
    if ( result.path ) {
      void router.push( result.path );
      dismiss();
    } else if ( result.action ) {
      result.action();
      dismiss();
    }
  }, [ router, dismiss ] );

  const handleKeyDown = ( event: React.KeyboardEvent<HTMLInputElement> ) => {
    if ( event.nativeEvent.isComposing ) return;
    const next = workspaceResultIndex( event.key, selectedIndex, results.length );
    if ( next !== null ) {
      event.preventDefault();
      setSelectedIndex( next );
    } else if ( event.key === 'Enter' ) {
      event.preventDefault();
      if ( results[ selectedIndex ] ) activate( results[ selectedIndex ] );
    }
  };

  useEffect( () => {
    if ( isOpen && selectedIndex >= 0 && results[ selectedIndex ] ) {
      modalRef.current?.querySelectorAll<HTMLElement>( '[role="option"]' )[ selectedIndex ]?.scrollIntoView?.( { block: 'nearest' } );
    }
  }, [ isOpen, selectedIndex, results ] );

  const handleDialogKey = ( event: React.KeyboardEvent<HTMLDivElement> ) => {
    if ( event.nativeEvent.isComposing ) return;
    if ( event.key === 'Escape' ) { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
    if ( event.key !== 'Tab' ) return;
    const stops = Array.from( modalRef.current?.querySelectorAll<HTMLElement>( 'input:not([disabled]),button:not([disabled])' ) || [] );
    const first = stops[ 0 ], last = stops[ stops.length - 1 ];
    if ( event.shiftKey && document.activeElement === first ) { event.preventDefault(); last?.focus(); }
    else if ( !event.shiftKey && document.activeElement === last ) { event.preventDefault(); first?.focus(); }
  };

  if ( !isOpen ) return null;

  return (
    <div className="search-overlay" onClick={ dismiss }>
      <div ref={ modalRef } className="search-modal" role="dialog" aria-modal="true" aria-label="Search workspace"
        onKeyDown={ handleDialogKey } onClick={ e => e.stopPropagation() }>
        <div className="search-input-wrapper">
          <PublicSearchLabel>Search workspace</PublicSearchLabel>

          {/* Universal search is backed by the operational APIs below; the optional
              contacts/messages props are only an immediate local fast-path. */}
          <input
            ref={ inputRef }
            type="text"
            value={ query }
            onChange={ e => changeQuery( e.target.value ) }
            autoComplete="off" spellCheck={ false }
            onKeyDown={ handleKeyDown }
            role="combobox"
            aria-expanded={ results.length > 0 }
            aria-autocomplete="list"
            aria-controls={ listId }
            aria-activedescendant={ results[ selectedIndex ] ? resultId( selectedIndex ) : undefined }
            aria-label="Search workspace records and pages"
          />
          <SearchClearButton query={ query } placement="inline" onClear={ () => changeQuery( '' ) } />
          <button type="button" className="search-close" data-wc-action="quiet" data-wc-action-arrow="" data-wc-action-glyph-kind="close" data-wc-action-size="sm" aria-label="Close search" onClick={ dismiss }>Close</button>
        </div>

        { ( searching || partial || results.length === 0 ) && <p className="search-status" role="status">{ ( searching || partial ) && <FieldGlyph state={ searching ? 'checking' : 'unavailable' } /> }{ searching ? 'Searching workspace…' : partial ? ( results.length ? 'Some search sources are unavailable.' : 'Search incomplete. Some sources are unavailable.' ) : 'No results found' }</p> }
        <div className="search-results" id={ listId } role="listbox" aria-label="Search results" aria-busy={ searching } hidden={ results.length === 0 }>
          { results.map( ( result, index ) => (
              <div
                key={ `${result.type}:${result.id}:${index}` }
                id={ resultId( index ) }
                role="option"
                aria-selected={ index === selectedIndex }
                className={ `search-result-item ${index === selectedIndex ? 'selected' : ''}` }
                onClick={ () => activate( result ) }
                onMouseEnter={ () => setSelectedIndex( index ) }
              >
                
                <div className="search-result-info">
                  <div className="search-result-title">{ result.title }</div>
                  { result.subtitle && (
                    <div className="search-result-subtitle">{ result.subtitle }</div>
                  ) }
                </div>
                <div className="search-result-type">{ result.type }</div><PublicLimeArrow direction="right" />
              </div>
            ) ) }
        </div>

        <div className="search-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Select</span>
          <span>ESC Close</span>
        </div>
      </div>

      {/*
        Global on purpose. The modal's descendants are all in this component, but the
        production screenshot showed the entire palette as normal document flow because
        only three minor selectors were still defined. This restores the actual modal shell,
        result rows and responsive containment in one prefixed block.
      */}
      <style jsx global>{ `
        .search-overlay{
          position:fixed;
          inset:0;
          z-index:1600;
          display:flex;
          align-items:flex-start;
          justify-content:center;
          padding:clamp(76px,10vh,120px) 20px 24px;
          background:rgba(26,26,26,.18);

          overflow:auto;
        }

        .search-overlay .search-modal{
          width:min(720px,100%);
          max-height:min(720px,calc(100vh - 120px));
          max-height:min(720px,calc(100dvh - 120px));
          display:flex;
          flex-direction:column;
          overflow:hidden;
          border:1px solid var(--border);
          border-radius:var(--public-card-radius,16px);
          background:#fff;
        }

        .search-overlay .search-input-wrapper{
          min-height:66px;
          padding:11px 14px 11px 18px;
          display:grid;
          grid-template-columns:minmax(0,1fr) auto auto;
          align-items:center;
          gap:12px;
          margin:8px;
          border:2px solid transparent;
          border-radius:var(--public-search-field-radius);
          background:var(--public-search-field-surface);
        }
        .search-overlay .search-input-wrapper > [data-public-field-label-row]{grid-column:1/-1}
        .search-overlay .search-input-wrapper:focus-within > [data-public-field-label-row] > [data-public-field-label]{background:var(--public-brand-lime)}
        .search-overlay .search-input-wrapper:focus-within{
          background:var(--public-search-active-surface);
          border-color:var(--public-brand-lime);
        }

        .search-overlay .search-close{grid-column:3;min-height:44px;min-width:44px;padding:8px;border:0;border-radius:var(--public-control-radius);background:transparent;color:var(--public-brand-green);font:inherit;font-weight:600;cursor:pointer}
        .search-overlay .search-close:hover{background:var(--public-hover-surface)}
        .search-overlay .search-close:focus-visible{outline:2px solid var(--public-brand-green)!important;outline-offset:-2px}
        .search-overlay .search-input-wrapper input{font-family:var(--font-sans);font-weight:var(--public-body-weight);letter-spacing:var(--public-body-tracking)}
        .search-overlay .search-input-wrapper input:focus-visible{outline:0 none!important;box-shadow:inset 0 -2px 0 var(--public-brand-green)!important}
        .search-overlay .search-status{margin:0;padding:10px 18px;font-size:var(--text-sm);color:var(--public-muted);overflow-wrap:anywhere}

        .search-overlay .search-input-wrapper input{
          width:100%;
          min-width:0;
          min-height:44px;
          margin:0;
          padding:8px 4px;
          border:0;
          border-radius:var(--public-search-field-radius);
          background:transparent;
          color:var(--text);
          box-shadow:none;
          outline:0;
          font:inherit;
          font-size:var(--text-lg);
          line-height:1.35;
        }

        .search-overlay .search-input-wrapper input:hover,
        .search-overlay .search-input-wrapper input:focus{
          border:0;
          box-shadow:none;
          outline:0;
        }

        .search-overlay .search-input-wrapper input::placeholder{
          color:var(--public-muted);
          opacity:1;
        }



        .search-overlay .search-results[hidden]{display:none}
        .search-overlay .search-results{
          flex:1;
          min-height:0;
          overflow-y:auto;
          overscroll-behavior:contain;
          padding:8px;
          background:#fff;
        }

        .search-overlay .search-result-item{
          min-height:62px;
          padding:10px 12px;
          display:grid;
          grid-template-columns:minmax(0,1fr) minmax(0,30%) 30px;
          align-items:center;
          gap:12px;
          border:1px solid transparent;
          border-radius:12px;
          cursor:pointer;
          color:var(--text);
        }

        .search-overlay .search-result-item:hover,
        .search-overlay .search-result-item.selected{
          background:var(--public-brand-lime);
          border-color:transparent;
        }

        .search-overlay .search-result-icon{
          width:40px;
          height:40px;
          display:flex;
          align-items:center;
          justify-content:center;
          border-radius:10px;
          background:var(--bg-secondary);
          color:var(--accent);
          font-size:18px;
          font-weight:750;
        }

        .search-overlay .search-result-info{
          min-width:0;
          display:flex;
          flex-direction:column;
          gap:3px;
        }

        .search-overlay .search-result-title{
          min-width:0;
          overflow:hidden;
          text-overflow:ellipsis;
          white-space:normal;
          overflow-wrap:anywhere;
          color:var(--text);
          font-size:var(--public-menu-row-size);
          font-weight:600;
          line-height:1.3;
        }

        .search-overlay .search-result-subtitle{
          min-width:0;
          overflow:hidden;
          text-overflow:ellipsis;
          white-space:normal;
          overflow-wrap:anywhere;
          color:var(--text-muted);
          font-size:var(--public-menu-description-size);
          line-height:1.4;
        }

        .search-overlay .search-result-type{
          font-size:10px;
          font-weight:750;
          letter-spacing:.06em;
          color:var(--text-muted);
          text-transform:uppercase;
          padding:4px 7px;
          background:var(--bg-secondary);
          border-radius:7px;
          white-space:nowrap;
        }

        .search-overlay .search-empty{
          min-height:180px;
          padding:32px;
          display:flex;
          align-items:center;
          justify-content:center;
          color:var(--text-muted);
          text-align:center;
          font-size:var(--text-sm);
        }

        .search-overlay .search-footer{
          display:flex;
          flex-wrap:wrap;
          gap:14px;
          padding:11px 18px;
          background:var(--bg-secondary);
          border-top:1px solid var(--border);
          font-size:var(--text-xs);
          color:var(--text-muted);
        }

        @media(max-width:640px){
          .search-overlay{
            align-items:flex-start;
            padding:
              calc(66px + env(safe-area-inset-top,0px))
              max(10px,env(safe-area-inset-right,0px))
              calc(84px + env(safe-area-inset-bottom,0px))
              max(10px,env(safe-area-inset-left,0px));
            background:rgba(26,26,26,.12);
          }
          .search-overlay .search-modal{
            max-height:calc(100vh - 160px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));
            max-height:calc(100dvh - 160px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));
            border-radius:16px;
          }
          .search-overlay .search-input-wrapper{
            grid-template-columns:minmax(0,1fr) auto auto;
            min-height:60px;
            padding:9px 10px 9px 14px;
          }
          .search-overlay .search-input-wrapper input{
            font-size:var(--public-menu-search-size)!important;
          }
          .search-overlay .search-result-item{
            min-height:68px;
            grid-template-columns:minmax(0,1fr) 30px;
          }
          .search-overlay .search-result-type{
            grid-column:1;
            grid-row:2;
            justify-self:start;
            margin-top:2px;
          }
          .search-overlay .search-footer{
            display:none;
          }
        }

        .search-overlay .search-result-type{white-space:normal;overflow-wrap:anywhere;background:transparent;text-align:end}
        .search-overlay .search-status{display:flex;align-items:center;gap:8px}
        .search-overlay .search-input-wrapper{border-radius:13px;row-gap:0;padding-block-start:0}
        .search-overlay .search-input-wrapper .public-search-clear{border:0;border-radius:50%;background:var(--public-brand-lime);background-clip:content-box;padding:6px}
        .search-overlay .search-input-wrapper .public-search-clear svg{width:18px;height:18px}
        @media(max-width:640px){.search-overlay .search-result-item > .public-lime-arrow{grid-column:2;grid-row:1/3}}
        @media(forced-colors:none){.search-overlay .search-input-wrapper input:focus-visible{box-shadow:none!important;background-image:linear-gradient(var(--public-forest-ink),var(--public-forest-ink));background-size:24px 2px;background-position:4px calc(100% - 3px);background-repeat:no-repeat}.search-overlay :is(.search-close,.public-search-clear):focus-visible{outline:0!important;background-image:linear-gradient(var(--public-forest-ink),var(--public-forest-ink));background-size:16px 2px;background-position:center calc(100% - 4px);background-repeat:no-repeat}}
        @media(max-width:340px){
          .search-overlay .search-input-wrapper{gap:4px;padding-inline:8px}
          .search-overlay .search-close{font-size:12px}
        }

        @media(prefers-reduced-motion:reduce){
          .search-overlay{
            scroll-behavior:auto;
          }
        }

        @media(forced-colors:active){
          .search-overlay .search-modal,
          .search-overlay .search-input-wrapper,
          .search-overlay .search-result-item{
            border-color:CanvasText;
          }
          .search-overlay .search-result-item.selected{outline:2px solid Highlight;outline-offset:-2px}
          .search-overlay .search-close:focus-visible,.search-overlay .search-input-wrapper input:focus-visible{outline:2px solid Highlight!important;outline-offset:-2px;box-shadow:none!important}
        }
      `}</style>
    </div>
  );
};

export default SearchModal;
