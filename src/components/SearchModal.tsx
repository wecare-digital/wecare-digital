/**
 * Global Search Modal Component
 * Universal workspace search across operational records and navigation
 */

import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import { useRouter } from 'next/router';
import { getAllNavItems } from '../config/navigation';
import * as api from '../api/client';
import SearchClearButton from './SearchClearButton';
import SearchMatchText from './SearchMatchText';
import { PublicSearchLabel } from './PublicSearchControls';
import { SearchResultCopy, SearchResultArrow } from './SearchResultPresentation';
import { FieldGlyph } from './ui/FieldFeedback';
import Modal from './ui/Modal';
import { workspaceResultIndex, workspaceSearchIsCurrent, mergeWorkspaceMatches } from '../lib/workspaceControlContracts';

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
 * WhatsApp sub-pages, and Ctrl+K could not find /workspace/inbox, /workspace/sms, /workspace/rcs,
 * /workspace/ses, /workspace/settings, /workspace/security or any of the SEO pages - 88 real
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
// Preserve source refusals instead of translating them to a successful empty search.
function searchSourceData<T>(result: api.ApiResult<T>, valid: (data: T) => boolean): T {
  if (!result.ok || !valid(result.data)) throw new Error('Search source unavailable');
  return result.data;
}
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
  // The search status includes debounce; motion must reflect actual retrieval only.
  const [ retrieving, setRetrieving ] = useState( false );
  const [ partial, setPartial ] = useState( false );
  const requestEpoch = useRef( 0 );
  const closingRef = useRef( false );
  const changeQuery = ( next: string ) => {
    requestEpoch.current += 1;
    setResults( next.trim() ? [] : DEFAULT_RESULTS );
    setSelectedIndex( 0 );
    setSearching( Boolean( next.trim() ) );
    setRetrieving( false );
    setPartial( false );
    setQuery( next );
  };
  const dismiss = useCallback( () => {
    closingRef.current = true;
    requestEpoch.current += 1;
    onClose();
  }, [ onClose ] );

  // Focus the input while the palette is open. Scroll lock, Escape, Tab trapping and focus
  // return are owned by the shared Modal.
  useEffect( () => {
    if ( !isOpen ) return undefined;
    closingRef.current = false;
    setSearching( false );
    setRetrieving( false );
    setPartial( false );
    setQuery( '' );
    setSelectedIndex( 0 );
    setResults( DEFAULT_RESULTS );
    const timer = window.setTimeout( () => inputRef.current?.focus(), 100 );
    return () => {
      window.clearTimeout( timer );
      closingRef.current = true;
      requestEpoch.current += 1;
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
      setRetrieving( false );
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
    setResults( mergeWorkspaceMatches([],local).slice(0,20) );
    setSelectedIndex( 0 );
    setSearching( true );
    setRetrieving( false );
    setPartial( false );

    let cancelled = false;
    const linkAbort = new AbortController();
    const timer = window.setTimeout( () => {
      setRetrieving( true );
      // Publish each settled source independently. Keep established result order
      // and canonical identities so a slow source cannot change the focused option.
      let pending=5;
      let failed=false;
      const current=()=>!cancelled && workspaceSearchIsCurrent( !closingRef.current, epoch, requestEpoch.current );
      function collect<T>(request:Promise<T>, project:(data:T)=>SearchResult[]) {
        void request.then(data=>{
          if(!current())return;
          const rows=project(data);
          setResults(previous=>mergeWorkspaceMatches(previous,rows.slice(0,8)));
        }).catch(()=>{
          if(current()){failed=true;setPartial(true);}
        }).finally(()=>{
          if(!current())return;
          if(--pending===0){setSearching(false);setRetrieving(false);setPartial(failed);}
        });
      }
      collect(api.searchContactsResult( trimmed, 8 ).then(r => searchSourceData(r, Array.isArray)), data=>{
        const records: SearchResult[]=[];
        data.forEach( contact => records.push( {
            id: `contact-${contact.contactId}`, type: 'contact',
            title: contact.name || contact.phone || contact.customerUuid || 'Customer',
            subtitle: [ contact.customerUuid, contact.phone, contact.email ].filter( Boolean ).join( ' · ' ),
            icon: '◎',
            path: `/workspace/customers?contact=${encodeURIComponent( contact.contactId )}`,
          } ) );
        return records;
      });
      collect(api.listOrdersResult( { search: trimmed, limit: 25 } ).then(r => searchSourceData(r, d => Array.isArray(d?.orders))), data=>{
        const records: SearchResult[]=[];
        ( data.orders || [] ).slice( 0, 8 ).forEach( order => records.push( {
            id: `order-${order.orderId}`, type: 'order',
            title: order.orderNumber || order.shortId || order.orderId,
            subtitle: [ order.customerName, order.customerPhone, order.paymentStatus, order.source ].filter( Boolean ).join( ' · ' ),
            icon: '□',
            path: `/workspace/commerce?view=orders&search=${encodeURIComponent( order.orderNumber || order.orderId )}`,
          } ) );
        return records;
      });
      collect(api.listInvoicesEngineResult( { limit: 500 } ).then(r => searchSourceData(r, d => Array.isArray(d?.invoices))), data=>{
        const records: SearchResult[]=[];
        data.invoices.filter( invoice =>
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
        return records;
      });
      collect(api.listFlowSubmissionsResult( { limit: 250 } ).then(r => searchSourceData(r, d => Array.isArray(d?.submissions)).submissions), data=>{
        const records: SearchResult[]=[];
        data.filter( item =>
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
        return records;
      });
      collect(fetch( '/api/links', {signal: linkAbort.signal} ).then(async response => {
            if (!response.ok) throw new Error('Link search unavailable');
            const data = await response.json();
            if (!Array.isArray(data?.links)) throw new Error('Link search response unavailable');
            return data;
          }), data=>{
        const records: SearchResult[]=[];
        const links = Array.isArray( data?.links ) ? data.links : [];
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
        return records;
      });

    }, 250 );

    return () => {
      cancelled = true;
      linkAbort.abort();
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

  return (
    <Modal isOpen={ isOpen } onClose={ dismiss } title="Search workspace" size="lg">
      <div ref={ modalRef } className="search-modal">
        <div className="search-input-wrapper" data-public-search-field="standard">
          <PublicSearchLabel>Search workspace</PublicSearchLabel>

          {/* Universal search is backed by the operational APIs below; the optional
              contacts/messages props are only an immediate local fast-path. */}
          <input
            ref={ inputRef }
            type="search"
            data-public-ui=""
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
        </div>

        { ( searching || partial || results.length === 0 ) && <p className="search-status" data-public-search-result-status="" role="status">{ ( searching || partial ) && <FieldGlyph state={ searching ? 'checking' : 'unavailable' } /> }{ searching ? 'Searching workspace…' : partial ? ( results.length ? 'Some search sources are unavailable.' : 'Search incomplete. Some sources are unavailable.' ) : 'No results found in searched records' }</p> }
        <div className="search-results" data-public-search-results="" id={ listId } role="listbox" aria-label="Search results" aria-busy={ retrieving } hidden={ results.length === 0 }>
          { results.map( ( result, index ) => (
              <div
                key={ `${result.type}:${result.type === "contact" ? result.id.replace(/^contact-(?:local-)?/, "") : result.id}` }
                id={ resultId( index ) }
                role="option"
                aria-selected={ index === selectedIndex }
                className={ `search-result-item ${index === selectedIndex ? 'selected' : ''}` }
                data-public-search-result-row="" data-public-search-result-layout="stacked"
                onClick={ () => activate( result ) }
                onMouseEnter={ () => setSelectedIndex( index ) }
              >
                
                <SearchResultCopy>
                  <span className="search-result-title" data-public-search-result-title=""><SearchMatchText text={ result.title } query={ query } /></span>
                  <span className="search-result-type" data-public-search-result-detail="">{ result.type }</span>
                  { result.subtitle && (
                    <span className="search-result-subtitle" data-public-search-result-detail="">{ result.subtitle }</span>
                  ) }
                </SearchResultCopy>
                <SearchResultArrow />
              </div>
            ) ) }
        </div>

        { query.trim() && !searching && <p className="search-coverage" data-public-search-result-status="">Showing {results.length} quick {results.length === 1 ? 'match' : 'matches'}. Up to eight per remote source; other records may exist.</p> }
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
        .search-modal{
          width:100%;
          max-height:min(620px,calc(100vh - 220px));
          max-height:min(620px,calc(100dvh - 220px));
          display:flex;
          flex-direction:column;
          overflow:hidden;
        }

        .search-modal .search-input-wrapper{margin:8px;flex-shrink:0}
        .search-modal .search-status{margin:0;padding:var(--space-3) var(--space-2);overflow-wrap:anywhere}



        .search-modal .search-results[hidden]{display:none}
        .search-modal .search-results{
          flex:1;
          min-height:0;
          overflow-y:auto;
          overscroll-behavior:contain;
          padding:var(--space-2);
          background:var(--public-search-result-surface);
        }

        .search-modal .search-result-item{
          min-height:var(--public-picker-option-height);
          padding:var(--space-4);
          display:grid;
          grid-template-columns:minmax(0,1fr) 24px;
          align-items:center;
          gap:var(--space-3);
          border:1px solid transparent;
          border-block-end-color:var(--public-search-result-divider);
          background:var(--public-search-result-surface);
          border-radius:var(--public-picker-option-radius);
          cursor:pointer;
          color:var(--public-brand-green);
        }

        .search-modal .search-result-item:hover,
        .search-modal .search-result-item.selected{
          background:var(--public-search-result-active-surface);
        }

        .search-modal .search-result-type{
          padding:0;
          text-transform:capitalize;
          white-space:normal;
        }

        .search-modal .search-empty{
          min-height:180px;
          padding:32px;
          display:flex;
          align-items:center;
          justify-content:center;
          color:var(--text-muted);
          text-align:center;
          font-size:var(--text-sm);
        }

        .search-modal .search-footer{
          display:flex;
          flex-wrap:wrap;
          gap:14px;
          padding:11px 18px;
          background:var(--bg-secondary);
          border-top:1px solid var(--border);
          font-size:var(--public-supporting-size);
          color:var(--public-muted);
        }

        @media(max-width:640px){
          .search-modal{
            max-height:calc(100vh - 160px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));
            max-height:calc(100dvh - 160px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));
            border-radius:16px;
          }
          .search-modal .search-footer{
            display:none;
          }
        }

        .search-modal .search-result-type{white-space:normal;overflow-wrap:anywhere;background:transparent;text-align:start}
        .search-modal .search-status{display:flex;align-items:center;gap:8px}
        .search-modal .search-coverage{margin:0;padding:var(--space-2);overflow-wrap:anywhere}

        @media(forced-colors:active){
          .search-modal,
          .search-modal .search-result-item{
            border-color:CanvasText;
          }
          .search-modal .search-result-item.selected{outline:2px solid Highlight;outline-offset:-2px}
          }
      `}</style>
    </Modal>
  );
};

export default SearchModal;
