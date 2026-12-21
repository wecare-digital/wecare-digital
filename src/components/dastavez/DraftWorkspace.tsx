import Link from 'next/link';
import React,{useRef,useState,useEffect} from 'react';
import DraftPrint from './DraftPrint';
import SonnetReview from './SonnetReview';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import Select from '../ui/Select';
import {analyseSource,fileKind,type ReviewSource} from './documentReview';

const roles=['Reference','Case document','Agreement','Notice','Evidence','Other'].map(value=>({value,label:value}));
const clauses=[
 ['Confidentiality','Identify the protected information, permitted disclosures and duration.'],
 ['Payment terms','Specify the amount, due date, invoicing method and disputed amounts.'],
 ['Termination','Confirm notice requirements, grounds and outstanding obligations.'],
 ['Dispute resolution','Confirm the agreed process, venue and applicable law.'],
];
const group:React.CSSProperties={display:'flex',flexWrap:'wrap',gap:10,marginBlock:14};
const modes=['Generate draft','Summarise documents','Draft a response'];

export default function DraftWorkspace(){
  const [sending,lock]=useState(false);
  const [sources,save]=useState<ReviewSource[]>([]),[mode,task]=useState(0),[picked,choose]=useState<string[]>([]);
  const [message,say]=useState(''),[busy,wait]=useState(false),[review,accept]=useState(false);
  const [facts,edit]=useState(''),[result,write]=useState(''),[info,setInfo]=useState(['','','']);
  const input=useRef<HTMLInputElement>(null),job=useRef<AbortController|null>(null);
  useEffect(()=>()=>job.current?.abort(),[]);
  const active=sources.filter(s=>s.included);
  const ready=active.length>0&&active.every(s=>s.notes?.length)&&new Set(active.map(s=>s.digest)).size===active.length&&active.reduce((count,s)=>count+(s.pages||0),0)<=50;
  const reset=()=>{accept(false);write('');say('');};
  function change(rows:ReviewSource[]){reset();save(rows);}
  function add(files:File[]){
    const rows=[...sources];let warning='';
    for(const file of files){
      if(rows.length>=5){warning='Remove a document before adding more than five.';break;}
      if(!fileKind(file)){warning='Choose a readable PDF up to 10 MB or UTF-8 text up to 500 KB.';continue;}

      rows.push({file,role:'Reference',included:true});
    }
    change(rows);say(warning);
  }
  async function analyse(){
    if(busy||!active.length)return;
    const controller=new AbortController();job.current=controller;wait(true);reset();
    const seen=new Set<string>();let total=0;
    const next=[...sources];
    try{
      for(const [i,s] of sources.entries()){
        if(!s.included)continue;
        try{
          const data=s.notes&&s.digest&&s.pages&&s.textPages?{textPages:s.textPages,notes:s.notes,digest:s.digest,pages:s.pages}:await analyseSource(s.file,50-total,controller.signal);
          if(controller.signal.aborted)return;
          if(seen.has(data.digest)){next[i]={...s,notes:undefined,error:'Duplicate content. Remove or deselect one copy.'};continue;}
          if(total+data.pages>50)throw Error('limit');
          seen.add(data.digest);total+=data.pages;
          next[i]={...s,...data,error:undefined};
        }catch{
          if(controller.signal.aborted)return;
          next[i]={...s,notes:undefined,error:'Check the format and 50-page limit. Use readable text without passwords or scans.'};
        }
      }
      save(next);
    }finally{if(!controller.signal.aborted)wait(false);}
  }
  const notes=active.map((s,i)=>'Document '+(i+1)+' · '+s.role+'\n'+s.notes?.map(n=>'['+(i+1)+', p. '+n.page+'] '+n.text).join('\n')).join('\n\n');
  function prepare(){
    if(active.length&&(!ready||!review))return say('Analyse and review every selected document first.');
    if(mode===1&&!ready)return say('Select a readable source before summarising.');
    if(mode===2&&!active.some(s=>s.role==='Notice'))return say('Select the notice and set its role to Notice.');
    if(mode!==1&&(!facts.trim()||info.some(x=>!x.trim())))return say('Complete the document details and your instructions.');
    if(mode===1){write('Selected source excerpts\n'+notes);say('');return;}
    const [kind,jurisdiction,purpose]=info.map(value=>value.trim());
    const response=mode===2;
    const sections=[
      ['Document details','Document type: '+kind+'\nJurisdiction: '+jurisdiction+'\nPurpose: '+purpose],
      response?['Notice and parties','From: [INSERT]\nTo: [INSERT]\nNotice date and reference: [INSERT]']:
        ['Parties and date','Parties and their roles: [INSERT]\nDocument date: [INSERT]'],
      [response?'Response to the notice':'Background and instructions',facts.trim()],
      [response?'Requested action':'Scope and obligations',response?
        'Action requested: [INSERT]\nResponse deadline, if applicable: [INSERT]':
        'Agreed scope: [INSERT]\nResponsibilities and deadlines: [INSERT]'],
      ...picked.map(name=>[name,'[INSERT] '+clauses.find(c=>c[0]===name)![1]]),
      ['Review and signature','Name and capacity: [INSERT]\nSignature: [INSERT]\nDate: [INSERT]'],
    ];
    const outline=sections.map(([heading,body],i)=>(i+1)+'. '+heading+'\n'+body).join('\n\n');
    write(outline+(active.length?'\n\nSource notes to verify\n'+notes:''));
    say('');
  }
  return <section style={{width:'100%',maxWidth:760,lineHeight:1.6,paddingBlock:18,overflowWrap:'anywhere'}} data-wc-no-translate="true" className="ph-no-capture ph-mask" translate="no">
    <fieldset disabled={sending} style={{border:0,padding:0,margin:0,minWidth:0}}>
    <h2>Prepare a document</h2>
    <div style={group}>{modes.map((label,i)=><Button key={label} size="sm" disabled={busy} variant={mode===i?'primary':'secondary'} aria-pressed={mode===i} onClick={()=>{reset();task(i);}}>{label}</Button>)}</div>
    <h3>Add documents</h3>
    <p>For optional Claude summaries and clauses, <Link href="/auth/?return=%2F&menu=%2Fdastavez%2Flegal%2Fdrafting%2F">sign in</Link> before adding files. Analyse your documents and review the excerpts to unlock the pilot.</p>
    <p>Use fictional examples only. Do not enter confidential information. This tool reads files in your browser. Select up to five text PDFs (10 MB each) or UTF-8 TXT files (500 KB each), 50 pages total. Scans and locked PDFs are unsupported.</p>
    <input ref={input} type="file" hidden multiple accept=".pdf,.txt" aria-label="Choose documents" disabled={busy} onChange={e=>{add(Array.from(e.target.files||[]));e.target.value='';}}/>
    <div style={group}><Button disabled={busy} onClick={()=>input.current?.click()}>Add documents</Button>
      <Button disabled={busy||sources.length>=5} variant="ghost" onClick={()=>add([new File(['Sample agreement. The provider must deliver the report by 15 March. Payment is due within 30 days of the invoice.'], 'Example agreement.txt',{type:'text/plain',lastModified:1})])}>Try sample document</Button></div>
    {sources.map((s,i)=><div key={i} style={{paddingBlock:12,borderBlockStart:'1px solid #d7e4db'}}>
      <label><Checkbox disabled={busy} checked={s.included} onChange={()=>change(sources.map(x=>x===s?{...x,included:!x.included}:x))}/> {s.file.name} · {Math.ceil(s.file.size/1024)} KB</label>
      <div style={group}><Select ariaLabel={'Document role '+(i+1)} options={roles} disabled={busy} value={s.role} onChange={role=>change(sources.map(x=>x===s?{...x,role}:x))}/>
        <Button size="sm" disabled={busy} variant="ghost" onClick={()=>change(sources.filter(x=>x!==s))}>Remove</Button></div>
      <p>{!s.included?'Excluded':s.error||(s.notes?'Ready for review':'Awaiting analysis')}</p>
    </div>)}
    {!!active.length&&<><p>₹0 · Local text extraction only. No AI call or upload.</p>
    {busy?<Button onClick={()=>{job.current?.abort();wait(false);}}>Cancel analysis</Button>:<Button variant="primary" disabled={ready} onClick={analyse}>Analyse documents</Button>}</>}
    {ready&&<section style={{marginBlock:22}}><h3>Review the summary before drafting</h3>
      <p>Selected excerpts may omit important terms. Check dates, parties and amounts against the originals. The excerpts are unverified.</p>
      {active.map((s,i)=><article key={i}><h4>{i+1}. {s.file.name} · {s.role}</h4>{s.notes?.map((n,j)=><p key={j}><strong>Page {n.page}</strong> · {n.text}</p>)}</article>)}
      <label><Checkbox checked={review} onChange={()=>{accept(!review);write('');say('');}}/> I reviewed the selected sources</label></section>}
    {mode!==1&&<>
      {['Document type','Jurisdiction','Purpose'].map((label,i)=><div key={label} style={{marginBlock:12}} className="public-outlined-field" data-public-integrated-field="">
        <label htmlFor={'draft-'+i}>{label}</label><input data-public-form-field="" autoComplete="off" id={'draft-'+i} maxLength={120} value={info[i]} onChange={e=>{setInfo(info.map((v,j)=>i===j?e.target.value:v));write('');}}/></div>)}
      <div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="my-facts">Your facts and corrections</label><textarea id="my-facts" rows={4} maxLength={4000} data-public-form-field="" value={facts} onChange={e=>{edit(e.target.value);write('');}}/></div>
      <h3 style={{marginTop:20}}>Optional clauses</h3>
      {clauses.map(([name])=><label key={name} style={{display:'block',paddingBlock:8}}><Checkbox checked={picked.includes(name)} onChange={()=>{choose(picked.includes(name)?picked.filter(x=>x!==name):[...picked,name]);write('');}}/> {name}</label>)}
    </>}
    {ready&&review&&<SonnetReview key={active.map(s=>s.digest+s.role).join(':')}
      source={active.flatMap((s,i)=>s.textPages?.map((page,j)=>'[Document '+(i+1)+', page '+(j+1)+'] '+page)||[]).join('\n\n')}
      choices={picked} summaryOnly={mode===1} write={write} lock={lock}/>}
    <h3>Local drafting</h3>
    <p>Prepare a new outline or extractive summary in this browser. This replaces your working copy. No legal advice or automated legal assessment.</p>
    {message&&<p role="alert">{message}</p>}
    <div style={group}><Button variant="primary" disabled={busy|| (!!active.length&&(!ready||!review))} onClick={prepare}>{['Prepare outline','Combine summaries','Prepare response'][mode]}</Button>
      <Button variant="ghost" disabled={busy} onClick={()=>{change([]);edit('');choose([]);setInfo(['','','']);task(0);}}>Clear all</Button></div>
    {result&&<div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="working-copy">Working copy</label><textarea id="working-copy" data-public-form-field="" rows={14} value={result} onChange={e=>write(e.target.value)}/></div>}
    {result&&<DraftPrint text={result} title={mode===1?'Document summary':info[0]||'Working draft'}/>}
    </fieldset>
  </section>;
}
