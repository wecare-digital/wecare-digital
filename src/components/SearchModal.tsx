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
import { SearchResultCopy, SearchResultArrow, searchResultPaint } from './SearchResultPresentation';
import { FieldGlyph } from './ui/FieldFeedback';
import Modal from './ui/Modal';
import Button from './ui/Button';
import {staffExactLookup,staffNextPage,type StaffSearchDomain,type StaffRecordPage} from '../lib/staffRecordSearchContract';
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

type StaffPageState='idle'|'loading'|'partial'|'complete'|'limited'|'unavailable';
type StaffPageStatus={state:StaffPageState;retryable?:boolean};
const staffDomains=['invoice','submission'] as const;
const initialStaffPages:Record<StaffSearchDomain,StaffPageStatus>={invoice:{state:'idle'},submission:{state:'idle'}};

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
  const [staffPages,setStaffPages]=useState(initialStaffPages);
  const staffActions=useRef<Partial<Record<StaffSearchDomain,()=>void>>>({});
  const coverageLimited=staffDomains.some(domain=>['partial','limited','unavailable'].includes(staffPages[domain].state));
  const staffLoading=staffDomains.some(domain=>staffPages[domain].state==='loading');
  const requestEpoch = useRef( 0 );
  const closingRef = useRef( false );
  const changeQuery = ( next: string ) => {
    requestEpoch.current += 1;
    setResults( next.trim() ? [] : DEFAULT_RESULTS );
    setSelectedIndex( 0 );
    setSearching( Boolean( next.trim() ) );
    setRetrieving( false );
    setPartial( false );
    setStaffPages(initialStaffPages);staffActions.current={};
    setQuery( next.slice(0,120) );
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
    setStaffPages(initialStaffPages);staffActions.current={};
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

    const exact=staffExactLookup(trimmed);
    const requestedDomains=exact?[exact.domain]:staffDomains;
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
    setStaffPages(initialStaffPages);staffActions.current={};
    setSelectedIndex( 0 );
    if(trimmed.length<2){setSearching(false);setRetrieving(false);setPartial(false);return;}
    setSearching( true );
    setRetrieving( false );
    setPartial( false );

    let cancelled = false;
    const linkAbort = new AbortController();
    const timer = window.setTimeout( () => {
      setRetrieving( true );
      // Publish each settled source independently. Keep established result order
      // and canonical identities so a slow source cannot change the focused option.
      let pending=exact?requestedDomains.length:3+requestedDomains.length;
      const failed=new Set<string>();
      const current=()=>!cancelled && workspaceSearchIsCurrent( !closingRef.current, epoch, requestEpoch.current );
      function finishInitial(){if(--pending===0){setSearching(false);setRetrieving(false);setPartial(failed.size>0);}}
      function collect<T>(source:string,request:Promise<T>, project:(data:T)=>SearchResult[]) {
        void request.then(data=>{
          if(!current())return;
          const rows=project(data);
          setResults(previous=>mergeWorkspaceMatches(previous,rows.slice(0,8)));
        }).catch(()=>{
          if(current()){failed.add(source);setPartial(true);}
        }).finally(()=>{if(current())finishInitial();});
      }
      if(!exact){
      collect('contacts',api.searchContactsResult( trimmed, 8, linkAbort.signal ).then(r => searchSourceData(r, Array.isArray)), data=>{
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
      collect('orders',api.listOrdersResult( { search: trimmed, limit: 25 }, linkAbort.signal ).then(r => searchSourceData(r, d => Array.isArray(d?.orders))), data=>{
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
      }
      const publishStaffRows=(domain:StaffSearchDomain,data:StaffRecordPage):SearchResult[]=>domain==='invoice'
        ? data.records.map(invoice=>({
          id:`invoice-${invoice.invoiceId}`,type:'invoice' as const,title:invoice.invoiceNumber||invoice.invoiceId,
          subtitle:[invoice.customerName,invoice.paymentStatus,invoice.orderId].filter(Boolean).join(' · '),
          icon:'▤',path:`/workspace/payments?view=ledger&ledger=invoices&search=${encodeURIComponent(invoice.invoiceNumber||invoice.invoiceId)}`,
        }))
        : data.records.map(item=>({
          id:`service-${item.submissionId}`,type:'service' as const,title:item.submissionNumber||item.requestId||item.referenceId||item.submissionId,
          subtitle:[item.subject,item.customerName||item.senderName,item.status].filter(Boolean).join(' · '),
          icon:'◇',path:`/workspace/service?view=requests&search=${encodeURIComponent(item.submissionNumber||item.requestId||item.submissionId)}`,
        }));
      for(const domain of requestedDomains){
        let cursor:string|null=null,busy=false,terminal=false,pages=0;
        const seen=new Set<string>();
        const update=(status:StaffPageStatus)=>{
          if(!current())return;
          if((status.state==='complete'||status.state==='limited'||(status.state==='unavailable'&&!status.retryable))&&document.activeElement?.getAttribute('data-staff-page-action')===domain)inputRef.current?.focus({preventScroll:true});
          setStaffPages(previous=>({...previous,[domain]:status}));
        };
        const load=async(initial=false)=>{
          if(!current()||busy||terminal)return;
          busy=true;update({state:'loading'});
          try{
            const result=await api.searchStaffRecordPage(domain,exact?.query??trimmed,{limit:8,signal:linkAbort.signal,...(cursor?{cursor}:{}),...(exact?{exact:exact.field}:{})});
            if(!current())return;
            if(!result.ok){failed.add(domain);setPartial(true);terminal=!result.failure.retryable;update({state:'unavailable',retryable:!terminal});return;}
            const data=result.data;
            const next=staffNextPage(data,seen,++pages);
            const rows=publishStaffRows(domain,data);
            setResults(previous=>mergeWorkspaceMatches(previous,rows.slice(0,8)));
            cursor=next.cursor;if(cursor)seen.add(cursor);
            terminal=next.state!=='partial';
            if(next.state==='unavailable')failed.add(domain);else failed.delete(domain);
            setPartial(failed.size>0);update({state:next.state});
          }catch{
            if(current()){failed.add(domain);setPartial(true);update({state:'unavailable',retryable:true});}
          }finally{busy=false;if(current()&&initial)finishInitial();}
        };
        staffActions.current[domain]=()=>{void load();};
        void load(true);
      }
      if(!exact)collect('links',fetch( '/api/links', {signal: linkAbort.signal} ).then(async response => {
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
      staffActions.current={};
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

        { ( searching || partial || results.length === 0 ) && <p className="search-status" data-public-search-result-status="" role="status">{ ( searching || partial ) && <FieldGlyph state={ searching ? 'checking' : 'unavailable' } /> }{ searching ? 'Searching workspace…' : partial ? ( results.length ? 'Some search sources are unavailable.' : 'Search incomplete. Some sources are unavailable.' ) : query.trim().length<2 ? 'Enter at least two characters to search records' : coverageLimited ? 'No matches in this search page. More records may exist.' : 'No results found in searched records' }</p> }
        <div className="search-results" data-public-search-results="" id={ listId } role="listbox" aria-label="Search results" aria-busy={ retrieving || staffLoading } hidden={ results.length === 0 }>
          { results.map( ( result, index ) => (
              <div
                key={ `${result.type}:${result.type === "contact" ? result.id.replace(/^contact-(?:local-)?/, "") : result.id}` }
                id={ resultId( index ) }
                role="option"
                aria-selected={ index === selectedIndex }
                className={ `search-result-item ${index === selectedIndex ? 'selected' : ''}` }
                data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}
                onClick={ () => activate( result ) }
                onMouseEnter={ () => setSelectedIndex( index ) }
              >
                
                <SearchResultCopy>
                  <span className="search-result-title" data-public-search-result-title=""><SearchMatchText text={ result.title } query={ query } /></span>
                  <span className="search-result-subtitle" data-public-search-result-detail="">{ result.type.charAt(0).toUpperCase()+result.type.slice(1) }{result.subtitle?' · '+result.subtitle:''}</span>
                </SearchResultCopy>
                <SearchResultArrow />
              </div>
            ) ) }
        </div>

        { query.trim() && !searching && <p className="search-coverage" data-public-search-result-status="">Showing {results.length} {results.length === 1 ? 'match' : 'matches'}. {coverageLimited?'Some sources have incomplete coverage.':'Other records may exist.'} <span className="search-key-hint">Exact lookup: invoiceId:…, submissionNumber:…</span></p> }
        {query.trim().length>=2&&!searching&&staffDomains.some(domain=>staffPages[domain].state!=='idle')&&<div className="search-page-actions" aria-label="Record search coverage">
          {staffDomains.map(domain=>{
            const status=staffPages[domain];if(status.state==='idle')return null;
            const label=domain==='invoice'?'Invoices':'Requests';
            const actionable=status.state==='partial'||(status.state==='unavailable'&&status.retryable);
            return <div key={domain} className="search-page-source">
              <span data-public-search-result-status="" role="status">{label}: {status.state==='loading'?'Searching':status.state==='partial'?'More pages':status.state==='limited'?'Page budget reached':status.state==='unavailable'?'Unavailable or incomplete':'Search complete'}</span>
              {actionable||status.state==='loading'?<Button data-staff-page-action={domain} size="sm" variant="secondary" glyph={false} loading={status.state==='loading'} onClick={()=>staffActions.current[domain]?.()}>{status.state==='unavailable'?'Retry '+label.toLowerCase():'Search more '+label.toLowerCase()}</Button>:null}
            </div>;
          })}
        </div>}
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
        .search-modal .search-key-hint{display:block;font-size:var(--public-meta-size)}
        .search-modal .search-page-actions{display:grid;gap:var(--space-1);padding:var(--space-2);max-block-size:32%;overflow:auto}
        .search-modal .search-page-source{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--space-2);min-inline-size:0}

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
