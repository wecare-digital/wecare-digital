/** Staff search over authorized contact matches and explicitly loaded message pages. */
import React,{useEffect,useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import PageHeader from '../../../components/PageHeader';
import SEO from '../../../components/SEO';
import * as api from '../../../api/client';
import {PublicSearchAccessories,PublicSearchLabel} from '../../PublicSearchControls';
import {SearchResultCopy,SearchResultArrow,searchResultPaint} from '../../SearchResultPresentation';
import SearchMatchText from '../../SearchMatchText';
import DataLoading from '../../ui/DataLoading';
import EmptyState from '../../ui/EmptyState';
import Button from '../../ui/Button';
import ContextualFeedback from '../../ui/ContextualFeedback';
import {useSearchCoordinator} from '../../../hooks/useSearchCoordinator';
import {SearchSourceError,type SearchSource} from '../../../lib/searchCoordinator';

interface PageProps {signOut?:()=>void;user?:any;embedded?:boolean}
type Row={kind:'contact';contact:Record<string,string>}|{kind:'message';message:api.Message};
type Continuation={cursor:string|null};
const rowKey=(row:Row)=>row.kind==='contact'?'contact:'+row.contact.id:'message:'+row.message.messageId;
const failure=(result:{failure:{kind:string;retryable?:boolean}})=>new SearchSourceError(result.failure.kind,result.failure.retryable!==false);
const SearchPage:React.FC<PageProps>=({signOut,user,embedded})=>{
  const [q,setQ]=useState('');
  const [loaded,setLoaded]=useState(0);
  // History coverage stays incomplete once any page was sampled, legacy or repeated.
  const incompleteSeen=useRef(false);
  const seenCursors=useRef(new Set<string>());
  const sources=useMemo<SearchSource<Row,Continuation>[]>(()=>[
    {id:'contacts',label:'Contacts',maxRows:20,run:async({query,continuation,signal})=>{
      const result=await api.searchStaffRecordPage('contact',query,{limit:20,cursor:continuation?.cursor??undefined,signal});
      if(!result.ok)throw failure(result);
      return {rows:result.data.records.map(contact=>({kind:'contact' as const,contact})),coverage:result.data.coverage,continuation:result.data.nextCursor?{cursor:result.data.nextCursor}:null};
    }},
    {id:'messages',label:'Message history',maxRows:100,run:async({query,continuation,signal})=>{
      if(!continuation){incompleteSeen.current=false;seenCursors.current=new Set();setLoaded(0);}
      const result=await api.listInboxMessagePage({channel:'ALL',limit:100,cursor:continuation?.cursor??undefined,signal});
      if(signal.aborted)throw new SearchSourceError('cancelled',false);
      if(!result.ok)throw failure(result);
      const page=result.data,rows=page.messages.slice(0,100),needle=query.toLowerCase();
      const matches=rows.filter(row=>typeof row.messageId==='string'&&row.messageId&&String(row.content||'').toLowerCase().includes(needle));
      const repeated=!!page.nextCursor&&seenCursors.current.has(page.nextCursor);
      const next=!repeated&&!page.legacy&&!page.sampled?page.nextCursor:null;
      if(next)seenCursors.current.add(next);
      if(page.legacy||page.sampled||page.unavailableChannels.length>0||repeated||page.messages.length>100)incompleteSeen.current=true;
      setLoaded(previous=>previous+rows.length);
      return {rows:matches.map(message=>({kind:'message' as const,message})),coverage:incompleteSeen.current||next?'partial' as const:'complete' as const,continuation:next?{cursor:next}:null};
    }},
  ],[]);
  const {coordinator,snapshot}=useSearchCoordinator<Row,Continuation>(sources,rowKey);
  const query=q.trim();
  const changeQuery=(value:string)=>{const bounded=value.slice(0,120);setQ(bounded);if(bounded.trim()!==query){coordinator.cancel();setLoaded(0);}};
  useEffect(()=>{
    if(query.length<2)return undefined;
    const timer=window.setTimeout(()=>coordinator.start(query),250);
    return ()=>{window.clearTimeout(timer);coordinator.cancel();};
  },[query,coordinator]);
  const [contactSource,messageSource]=snapshot.sources;
  const contacts=contactSource.rows.flatMap(row=>row.kind==='contact'?[row.contact]:[]);
  const messages=messageSource.rows.flatMap(row=>row.kind==='message'?[row.message]:[]);
  // Before the debounce fires a source is idle; the section is already visible, so show it as loading.
  const contactState=contactSource.status==='idle'||contactSource.loadingMore?'loading':contactSource.status,messageState=messageSource.status==='idle'||messageSource.loadingMore?'loading':messageSource.status;
  const partial=messageSource.coverage==='partial'&&!messageSource.canContinue;
  const cursor=messageSource.canContinue;
  const searching=q.trim().length>=2;
  const body=<div className="se-wrap">
    <PageHeader title="Search" subtitle="Find messages & contacts across every channel" icon="message"/>
    <div className="se-search" data-public-search-field="standard"><PublicSearchLabel>Search messages and contacts</PublicSearchLabel><input className="se-input" type="search" aria-label="Search messages and contacts" autoFocus maxLength={120} value={q} onChange={e=>changeQuery(e.target.value)}/><PublicSearchAccessories query={q} onClear={()=>changeQuery('')} inline/></div>
    {q.trim().length===1&&<p role="status" data-public-search-result-status="">Enter at least two characters.</p>}
    {searching&&<section data-public-search-results="" aria-label="Matching contacts and messages">
      <div className="se-section" data-public-search-result-status="">Contacts ({contacts.length})</div>
      {contactState==='loading'&&<DataLoading label="Searching contacts…"/>}
      {contactState==='failed'&&<ContextualFeedback kind="retry" title="Contact search unavailable."/>}
      {contactState==='restricted'&&<ContextualFeedback kind="retry" title="Contact search is restricted for your role."/>}
      {contactState==='ready'&&!contacts.length&&<p role="status" data-public-search-result-status="">No matches in the returned contacts.</p>}
      {contacts.map((c,index)=><Link key={c.id} href={`/ws/operations/customers?contact=${encodeURIComponent(c.id)}`} className="se-row" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}>
        <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={c.name||c.phone||'Contact'} query={q}/></span><span data-public-search-result-detail="">{c.phone||c.email}</span></SearchResultCopy><SearchResultArrow/>
      </Link>)}
      {contactSource.canContinue&&<Button variant="secondary" loading={contactSource.loadingMore} onClick={()=>coordinator.more('contacts')}>Search more contacts</Button>}
      <div className="se-section" data-public-search-result-status="">Messages ({messages.length})</div>
      {messages.map((m,index)=><Link key={m.messageId} href="/ws/operations/engage-inbox" className="se-row" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}>
        <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={(m.content||'Message').slice(0,100)} query={q}/></span><span data-public-search-result-detail="">{(m.channel||'whatsapp').toLowerCase()}{m.direction?' · '+m.direction.toLowerCase():''}</span></SearchResultCopy><SearchResultArrow/>
      </Link>)}
      {messageState==='loading'&&<DataLoading label="Searching message history…"/>}
      {messageState==='failed'&&<ContextualFeedback kind="retry" title="Message history unavailable."/>}
      {messageState==='restricted'&&<ContextualFeedback kind="retry" title="Message history is restricted for your role."/>}
      {messageState==='ready'&&!messages.length&&<EmptyState icon="search" compact title={partial||cursor?'No matches in loaded history':'No matching messages'}/>}
      {(messageState==='ready'||messageState==='failed'||messageState==='restricted')&&<p role="status" data-public-search-result-status="">{loaded} messages examined.{partial?' History coverage is incomplete.':cursor?' More history is available.':''}</p>}
      {cursor&&<Button variant="secondary" loading={messageState==='loading'} onClick={()=>coordinator.more('messages')}>Search older messages</Button>}
      {contactState==='failed'&&contactSource.failure?.retryable&&<Button variant="secondary" onClick={()=>coordinator.retry('contacts')}>Retry contacts</Button>}
      {messageState==='failed'&&messageSource.failure?.retryable&&<Button variant="secondary" onClick={()=>coordinator.retry('messages')}>Retry message history</Button>}
      {contactState==='ready'&&<p data-public-search-result-status="">Up to 30 contact matches.</p>}
    </section>}
    <style jsx>{`
      .se-wrap{padding:20px;max-width:800px;margin:0 auto}
      .se-search{margin:12px 0}
      .se-search>input.se-input{flex:1;min-width:0;width:0;margin:0!important;border:0!important;background:transparent!important;box-shadow:none!important}
      .se-section{font-size:var(--public-supporting-size);font-weight:600;margin:18px 0 6px;color:var(--public-muted)}
      .se-row{color:var(--public-brand-green)}
    `}</style>
  </div>;
  return embedded?body:<Layout user={user} onSignOut={signOut}><SEO title="Search | WECARE.DIGITAL" description="Cross-channel search" noindex={true}/>{body}</Layout>;
};
export default SearchPage;
