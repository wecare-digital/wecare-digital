/** Staff search over authorized contact matches and explicitly loaded message pages. */
import React,{useEffect,useRef,useState} from 'react';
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

interface PageProps {signOut?:()=>void;user?:any;embedded?:boolean}
type ReadState='idle'|'loading'|'ready'|'failed';
type Run={query:string;controller:AbortController;busy:boolean;cursor:string|null;seen:Set<string>};

const SearchPage:React.FC<PageProps>=({signOut,user,embedded})=>{
  const [q,setQ]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [contacts,setContacts]=useState<api.Contact[]>([]);
  const [messages,setMessages]=useState<api.Message[]>([]);
  const [contactState,setContactState]=useState<ReadState>('idle');
  const [messageState,setMessageState]=useState<ReadState>('idle');
  const [partial,setPartial]=useState(false);
  const [cursor,setCursor]=useState<string|null>(null);
  const [loaded,setLoaded]=useState(0);
  const active=useRef<Run|null>(null);
  const current=(run:Run)=>active.current===run&&!run.controller.signal.aborted;
  const clearResults=()=>{
    active.current?.controller.abort();active.current=null;
    setContacts([]);setMessages([]);setContactState('idle');setMessageState('idle');setPartial(false);setCursor(null);setLoaded(0);
  };
  const changeQuery=(value:string)=>{clearResults();setQ(value.slice(0,120));};
  const readPage=async(run:Run,after:string|null)=>{
    if(!current(run)||run.busy)return;
    run.busy=true;setMessageState('loading');
    try{
      const result=await api.listInboxMessagePage({channel:'ALL',limit:100,cursor:after??undefined,signal:run.controller.signal});
      if(!current(run))return;
      if(!result.ok){setMessageState('failed');setPartial(true);return;}
      const page=result.data;
      const rows=page.messages.slice(0,100);
      const matches=rows.filter(row=>typeof row.messageId==='string'&&row.messageId&&String(row.content||'').toLowerCase().includes(run.query));
      const repeated=!!page.nextCursor&&run.seen.has(page.nextCursor);
      const next=!repeated&&!page.legacy&&!page.sampled?page.nextCursor:null;
      if(next)run.seen.add(next);
      run.cursor=next;
      setMessages(previous=>{
        const known=new Set(previous.map(row=>row.messageId)),fresh:api.Message[]=[];
        for(const row of matches){if(!known.has(row.messageId)){known.add(row.messageId);fresh.push(row);}}
        return [...previous,...fresh];
      });
      setLoaded(previous=>previous+rows.length);
      setCursor(next);
      // Retain incomplete history evidence from any previously loaded page.
      setPartial(previous=>previous||page.legacy||page.sampled||page.unavailableChannels.length>0||repeated||page.messages.length>100);
      setMessageState('ready');
    }catch{if(current(run)){setMessageState('failed');setPartial(true);}}
    finally{run.busy=false;}
  };
  useEffect(()=>{
    const query=q.trim();
    if(query.length<2)return;
    const run:Run={query:query.toLowerCase(),controller:new AbortController(),busy:false,cursor:null,seen:new Set()};
    active.current=run;
    queueMicrotask(()=>{ if(current(run)){setContactState('loading');setMessageState('loading');} });
    const timer=window.setTimeout(()=>{
      void api.searchContactsResult(query,30,run.controller.signal).then(result=>{
        if(!current(run))return;
        if(result.ok&&Array.isArray(result.data)){setContacts(result.data.slice(0,30));setContactState('ready');}
        else setContactState('failed');
      }).catch(()=>{if(current(run))setContactState('failed');});
      void readPage(run,null);
    },250);
    return ()=>{window.clearTimeout(timer);run.controller.abort();if(active.current===run)active.current=null;};
    // run owns the query snapshot and all asynchronous work for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[q,attempt]);
  const retry=()=>{clearResults();setAttempt(n=>n+1);};
  const searching=q.trim().length>=2;
  const body=<div className="se-wrap">
    <PageHeader title="Search" subtitle="Find messages & contacts across every channel" icon="message"/>
    <div className="se-search" data-public-search-field="standard"><PublicSearchLabel>Search messages and contacts</PublicSearchLabel><input className="se-input" type="search" aria-label="Search messages and contacts" autoFocus maxLength={120} value={q} onChange={e=>changeQuery(e.target.value)}/><PublicSearchAccessories query={q} onClear={()=>changeQuery('')} inline/></div>
    {q.trim().length===1&&<p role="status" data-public-search-result-status="">Enter at least two characters.</p>}
    {searching&&<section data-public-search-results="" aria-label="Matching contacts and messages">
      <div className="se-section" data-public-search-result-status="">Contacts ({contacts.length})</div>
      {contactState==='loading'&&<DataLoading label="Searching contacts…"/>}
      {contactState==='failed'&&<ContextualFeedback kind="retry" title="Contact search unavailable."/>}
      {contactState==='ready'&&!contacts.length&&<p role="status" data-public-search-result-status="">No matches in the returned contacts.</p>}
      {contacts.map((c,index)=><Link key={c.contactId} href={`/workspace/customers?contact=${encodeURIComponent(c.contactId)}`} className="se-row" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}>
        <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={c.name||c.phone||'Contact'} query={q}/></span><span data-public-search-result-detail="">{c.phone||c.email}</span></SearchResultCopy><SearchResultArrow/>
      </Link>)}
      <div className="se-section" data-public-search-result-status="">Messages ({messages.length})</div>
      {messages.map((m,index)=><Link key={m.messageId} href="/workspace/engage/inbox" className="se-row" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}>
        <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={(m.content||'Message').slice(0,100)} query={q}/></span><span data-public-search-result-detail="">{(m.channel||'whatsapp').toLowerCase()}{m.direction?' · '+m.direction.toLowerCase():''}</span></SearchResultCopy><SearchResultArrow/>
      </Link>)}
      {messageState==='loading'&&<DataLoading label="Searching message history…"/>}
      {messageState==='failed'&&<ContextualFeedback kind="retry" title="Message history unavailable."/>}
      {messageState==='ready'&&!messages.length&&<EmptyState icon="search" compact title={partial||cursor?'No matches in loaded history':'No matching messages'}/>}
      {(messageState==='ready'||messageState==='failed')&&<p role="status" data-public-search-result-status="">{loaded} messages examined.{partial?' History coverage is incomplete.':cursor?' More history is available.':''}</p>}
      {cursor&&<Button variant="secondary" loading={messageState==='loading'} onClick={()=>{const run=active.current;if(run&&run.cursor)void readPage(run,run.cursor);}}>Search older messages</Button>}
      {(contactState==='failed'||messageState==='failed')&&<Button variant="secondary" onClick={retry}>Try again</Button>}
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
