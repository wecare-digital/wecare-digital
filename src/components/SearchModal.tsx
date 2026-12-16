/**
 * Global Search Modal Component
 * Universal workspace search across operational records and navigation
 */

import React, { useState, useEffect, useCallback, useRef, useId, useMemo } from 'react';
import { useRouter } from 'next/router';
import { getAllNavItems } from '../config/navigation';
import * as api from '../api/client';
import SearchClearButton from './SearchClearButton';
import SearchMatchText from './SearchMatchText';
import { PublicSearchLabel } from './PublicSearchControls';
import { SearchResultCopy, SearchResultArrow, searchResultPaint } from './SearchResultPresentation';
import { FieldGlyph } from './ui/FieldFeedback';
import Modal from './ui/Modal';
import Button from './ui/Button';
import { workspaceResultIndex, mergeWorkspaceMatches } from '../lib/workspaceControlContracts';
import { useSearchCoordinator } from '../hooks/useSearchCoordinator';
import { SearchSourceError, selectionIndex, type SearchSource } from '../lib/searchCoordinator';
import { staffQuickSearchPage, type StaffContinuation } from '../lib/staffQuickSearch';
import { recordKey, recordPath } from '../lib/recordIdentity';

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
 * Stable empty defaults, and they are load-bearing rather than tidiness: inline `= []`
 * defaults build a new array every render and made the search effect loop while typing.
 */
// Preserve source refusals instead of translating them to a successful empty search.
function searchSourceData<T>(result: api.ApiResult<T>, valid: (data: T) => boolean): T {
  if (!result.ok) throw new SearchSourceError(result.failure.kind, result.failure.retryable !== false);
  if (!valid(result.data)) throw new SearchSourceError('unavailable');
  return result.data;
}
const REMOTE_LIMIT = 8;
const staffPath = ( type: 'order' | 'invoice' | 'service', id: string, hint?: string ) => recordPath( type, id, 'staff', hint ) || undefined;
/**
 * Remote sources. Module-level so the shared coordinator owns their lifecycle: each can fail,
 * be refused, retry and continue independently, and each request is one bounded page.
 */
const SEARCH_SOURCES: SearchSource<SearchResult, StaffContinuation>[] = [
  { id: 'contacts', label: 'Customers', run: async ( { query, signal } ) => {
    const data = searchSourceData( await api.searchContactsResult( query, REMOTE_LIMIT, signal ), Array.isArray );
    return { rows: data.slice( 0, REMOTE_LIMIT ).map( contact => ( {
      id: `contact-${contact.contactId}`, type: 'contact' as const,
      title: contact.name || contact.phone || contact.customerUuid || 'Customer',
      subtitle: [ contact.customerUuid, contact.phone, contact.email ].filter( Boolean ).join( ' · ' ),
      icon: '◎', path: recordPath( 'contact', contact.contactId, 'staff' ) || undefined,
    } ) ), coverage: data.length >= REMOTE_LIMIT ? 'partial' as const : 'complete' as const, continuation: null };
  } },
  { id: 'orders', label: 'Orders', run: async ( { query, signal } ) => {
    const data = searchSourceData( await api.listOrdersResult( { search: query, limit: 25 }, signal ), d => Array.isArray( d?.orders ) );
    const orders = data.orders || [];
    return { rows: orders.slice( 0, REMOTE_LIMIT ).map( order => ( {
      id: `order-${order.orderId}`, type: 'order' as const,
      title: order.orderNumber || order.shortId || order.orderId,
      subtitle: [ order.customerName, order.customerPhone, order.paymentStatus, order.source ].filter( Boolean ).join( ' · ' ),
      icon: '□', path: staffPath( 'order', order.orderId, order.orderNumber || order.orderId ),
    } ) ), coverage: orders.length > REMOTE_LIMIT ? 'partial' as const : 'complete' as const, continuation: null };
  } },
  { id: 'invoices', label: 'Invoices', run: async ( { query, continuation, signal } ) => {
    const page = await staffQuickSearchPage( async ( domain, q, options ) => api.searchStaffRecordPage( domain, q, options ), 'invoice', query, continuation, signal, REMOTE_LIMIT );
    return { ...page, rows: page.rows.map( invoice => ( {
      id: `invoice-${invoice.invoiceId}`, type: 'invoice' as const, title: invoice.invoiceNumber || invoice.invoiceId,
      subtitle: [ invoice.customerName, invoice.paymentStatus, invoice.orderId ].filter( Boolean ).join( ' · ' ),
      icon: '▤', path: staffPath( 'invoice', invoice.invoiceId, invoice.invoiceNumber || invoice.invoiceId ),
    } ) ) };
  } },
  { id: 'submissions', label: 'Service requests', run: async ( { query, continuation, signal } ) => {
    const page = await staffQuickSearchPage( async ( domain, q, options ) => api.searchStaffRecordPage( domain, q, options ), 'submission', query, continuation, signal, REMOTE_LIMIT );
    return { ...page, rows: page.rows.map( item => ( {
      id: `service-${item.submissionId}`, type: 'service' as const,
      title: item.submissionNumber || item.requestId || item.referenceId || item.submissionId,
      subtitle: [ item.subject, item.customerName || item.senderName, item.status ].filter( Boolean ).join( ' · ' ),
      icon: '◇', path: staffPath( 'service', item.submissionId, item.submissionNumber || item.requestId || item.submissionId ),
    } ) ) };
  } },
  { id: 'links', label: 'Links', run: async ( { query, signal } ) => {
    const response = await fetch( '/api/links', { signal } );
    if ( !response.ok ) throw new SearchSourceError( response.status === 403 ? 'forbidden' : response.status === 401 ? 'unauthenticated' : 'unavailable' );
    const data = await response.json();
    if ( !Array.isArray( data?.links ) ) throw new SearchSourceError( 'unavailable' );
    const q = query.toLowerCase();
    const matches = data.links.filter( ( link: any ) =>
      [ link.shortCode, link.shortUrl, link.originalUrl, link.title ].some( value => String( value || '' ).toLowerCase().includes( q ) ) );
    return { rows: matches.slice( 0, REMOTE_LIMIT ).map( ( link: any ) => ( {
      id: `link-${link.shortCode}`, type: 'link' as const, title: `/r/${link.shortCode}`, subtitle: link.title || link.originalUrl,
      icon: '↗', path: recordPath( 'link', link.shortCode, 'staff' ) || undefined,
    } ) ), coverage: matches.length > REMOTE_LIMIT ? 'partial' as const : 'complete' as const, continuation: null };
  } },
];
const resultKey = ( result: SearchResult ) => recordKey( result.type, result.id );
const NO_CONTACTS: NonNullable<SearchModalProps[ 'contacts' ]> = [];
const NO_MESSAGES: NonNullable<SearchModalProps[ 'messages' ]> = [];
const SearchModal: React.FC<SearchModalProps> = ( {
  isOpen, onClose, contacts = NO_CONTACTS, messages = NO_MESSAGES,
} ) => {
  const router = useRouter();
  const [ query, setQuery ] = useState( '' );
  // Selection follows the record key, so results arriving late never move the highlighted row.
  const [ selectedKey, setSelectedKey ] = useState<string | null>( null );
  const [ debouncing, setDebouncing ] = useState( false );
  const inputRef = useRef<HTMLInputElement>( null );
  const modalRef = useRef<HTMLDivElement>( null );
  const searchId = useId();
  const listId = searchId + '-results';
  const resultId = ( index: number ) => listId + '-' + index;
  const closingRef = useRef( false );
  const { coordinator, snapshot } = useSearchCoordinator<SearchResult, StaffContinuation>( SEARCH_SOURCES, resultKey );
  const trimmed = query.trim();
  const active = trimmed.length >= 2;
  const [ localLimit, setLocalLimit ] = useState( 40 );
  const changeQuery = ( next: string ) => {
    const bounded = next.slice( 0, 120 );
    setQuery( bounded );
    if ( bounded.trim() === trimmed ) return;
    setLocalLimit( 40 );
    coordinator.cancel();
    setSelectedKey( null );
    setDebouncing( bounded.trim().length >= 2 );
  };
  const dismiss = useCallback( () => {
    closingRef.current = true;
    coordinator.cancel();
    onClose();
  }, [ onClose, coordinator ] );
  // The Modal focuses the input (initialFocus). Scroll lock, Escape, Tab trapping and focus
  // return are owned by the shared Modal.
  useEffect( () => {
    if ( !isOpen ) return undefined;
    closingRef.current = false;
    setDebouncing( false );
    setLocalLimit( 40 );
    setQuery( '' );
    setSelectedKey( null );
    return () => {
      closingRef.current = true;
      coordinator.cancel();
    };
  }, [ isOpen, coordinator ] );
  // Navigation and the optional contacts/messages props answer immediately, in render.
  const local = useMemo( () => {
    if ( !trimmed ) return DEFAULT_RESULTS;
    const q = trimmed.toLowerCase();
    const rows: SearchResult[] = NAVIGATION_ITEMS.filter( item =>
      item.title.toLowerCase().includes( q ) || item.subtitle?.toLowerCase().includes( q ) );
    contacts.forEach( contact => {
      if ( contact.name?.toLowerCase().includes( q ) || contact.phone?.includes( trimmed ) ) {
        rows.push( {
          id: `contact-local-${contact.id}`, type: 'contact', title: contact.name || contact.phone, subtitle: contact.phone, icon: '◎',
          path: recordPath( 'contact', contact.id, 'staff' ) || undefined,
        } );
      }
    } );
    messages.slice( 0, 100 ).forEach( msg => {
      if ( msg.content?.toLowerCase().includes( q ) ) {
        rows.push( {
          id: `msg-${msg.id}`, type: 'message', title: msg.content.substring( 0, 50 ) + ( msg.content.length > 50 ? '…' : '' ),
          subtitle: 'Message', icon: '◇', path: recordPath( 'message', msg.contactId, 'staff' ) || undefined,
        } );
      }
    } );
    return rows;
  }, [ trimmed, contacts, messages ] );
  // Remote sources start after a short debounce so Ctrl+K does not fire five API calls per keystroke.
  useEffect( () => {
    if ( !isOpen || closingRef.current || !active ) { setDebouncing( false ); return undefined; }
    const timer = window.setTimeout( () => { setDebouncing( false ); coordinator.start( trimmed ); }, 250 );
    return () => window.clearTimeout( timer );
  }, [ isOpen, active, trimmed, coordinator ] );
  const results = useMemo( () => mergeWorkspaceMatches( local.slice( 0, active ? localLimit : 20 ), active ? snapshot.rows : [] ), [ local, localLimit, snapshot.rows, active ] );
  const keys = useMemo( () => results.map( resultKey ), [ results ] );
  const selectedIndex = selectionIndex( keys, selectedKey, 0 );
  const searching = active && ( debouncing || snapshot.searching );
  const retrieving = active && snapshot.searching;
  const problemSources = snapshot.sources.filter( source => source.status === 'failed' || source.status === 'restricted' );
  // Bounded coverage is a successful read, not a source failure. Keep its continuation neutral.
  const partial = active && !searching && problemSources.length > 0;
  const coverageLimited = snapshot.sources.some( source => source.coverage === 'partial' && source.status === 'ready' );
  const canSearchMore = active && !searching && snapshot.continuableSourceIds.length > 0;
  // One always-mounted live region, so a screen reader announces searching, partial coverage,
  // empty and result-count changes. Partial or failed coverage never reads as "No results".
  const statusVisible = searching || partial || results.length === 0;
  const statusState = searching ? 'loading' : partial ? ( results.length ? 'partial' : 'unavailable' ) : coverageLimited ? 'partial' : 'empty';
  const statusText = searching ? 'Searching workspace…'
    : partial ? ( results.length ? 'Some search sources are unavailable.' : 'Search incomplete. Some sources are unavailable.' )
    : results.length === 0 ? ( !active ? 'Enter at least two characters to search records' : coverageLimited ? 'No matches in this search page. More records may exist.' : 'No results found in searched records' )
    : active ? `${ results.length } quick ${ results.length === 1 ? 'match' : 'matches' }` : '';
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
      setSelectedKey( next >= 0 ? keys[ next ] : null );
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
    <Modal isOpen={ isOpen } onClose={ dismiss } title="Search workspace" size="lg" initialFocus={ inputRef }>
      <div ref={ modalRef } className="search-modal">
        <div className="search-input-wrapper" data-public-search-field="standard">
          <PublicSearchLabel>Search workspace</PublicSearchLabel>
          {/* Universal search is backed by the operational APIs below; the optional
              contacts/messages props are only an immediate local fast-path. */}
          <input
            ref={ inputRef }
            type="search"
            maxLength={120}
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
        <p className={ statusVisible ? 'search-status' : 'search-status search-status-live' } { ...( statusVisible ? { 'data-public-search-result-status': '', 'data-data-state': statusState } : {} ) } role="status" aria-live="polite" aria-atomic="true">{ statusVisible && ( searching || partial ) && <FieldGlyph state={ searching ? 'checking' : 'unavailable' } /> }{ statusText }</p>
        { partial && problemSources.length > 0 && <ul className="search-source-issues" aria-label="Unavailable search sources">
          { problemSources.map( source => <li key={ source.id } data-data-state={ source.state }>
            <span>{ source.label }{ source.status === 'restricted' ? ': access restricted.' : ' unavailable.' }</span>
            { source.status === 'failed' && source.failure?.retryable && <Button variant="secondary" size="sm" onClick={ () => { inputRef.current?.focus(); coordinator.retry( source.id ); } }>Retry { source.label.toLowerCase() }</Button> }
          </li> ) }
        </ul> }
        <div className="search-results" data-public-search-results="" id={ listId } role="listbox" aria-label="Search results" aria-busy={ retrieving } hidden={ results.length === 0 }>
          { results.map( ( result, index ) => (
              <div
                key={ keys[ index ] }
                id={ resultId( index ) }
                role="option"
                aria-selected={ index === selectedIndex }
                className={ `search-result-item ${index === selectedIndex ? 'selected' : ''}` }
                data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}
                onClick={ () => activate( result ) }
                onMouseEnter={ () => setSelectedKey( keys[ index ] ) }
              >
                <SearchResultCopy>
                  <span className="search-result-title" data-public-search-result-title=""><SearchMatchText text={ result.title } query={ query } /></span>
                  <span className="search-result-subtitle" data-public-search-result-detail="">{ result.type.charAt(0).toUpperCase()+result.type.slice(1) }{result.subtitle?' · '+result.subtitle:''}</span>
                </SearchResultCopy>
                <SearchResultArrow />
              </div>
            ) ) }
        </div>
        { active && !searching && <p className="search-coverage" data-public-search-result-status="">Showing {results.length} quick {results.length === 1 ? 'match' : 'matches'}. Up to eight per remote source per page; {canSearchMore?'more records remain to be searched.':'other records may exist.'}{ local.length > localLimit && <Button variant="secondary" size="sm" onClick={ () => { inputRef.current?.focus(); setLocalLimit( limit => limit + 40 ); } }>Show more local matches</Button> }{ canSearchMore && <> <Button variant="secondary" size="sm" onClick={ () => { inputRef.current?.focus(); coordinator.more(); } }>Search more records</Button></> }</p> }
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



        .search-modal .search-status-live{position:absolute;inline-size:1px;block-size:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
        .search-modal .search-results[hidden]{display:none}
        .search-modal .search-results{
          flex:1;
          min-height:0;
          overflow-y:auto;
          overscroll-behavior:contain;
          padding:var(--space-2);
          background:var(--public-search-result-surface);
        }

        .search-modal .search-result-item{cursor:pointer;color:var(--public-brand-green)}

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

        .search-modal .search-status{display:flex;align-items:center;gap:8px}
        .search-modal .search-coverage{margin:0;padding:var(--space-2);overflow-wrap:anywhere}
        .search-modal .search-source-issues{list-style:none;margin:0;padding:0 var(--space-2) var(--space-2);display:flex;flex-direction:column;gap:var(--space-1)}
        .search-modal .search-source-issues li{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);overflow-wrap:anywhere}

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
