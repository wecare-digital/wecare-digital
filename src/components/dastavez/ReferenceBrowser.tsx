import React,{useState} from 'react';
import Button from '../ui/Button';
import data from '../../../amplify/functions/shared/lambda_utils/legal_reference.json';

const cases=[
  {title:'Justice K.S. Puttaswamy (Retd.) v Union of India',cite:'W.P.(C) 494/2012',date:'24 Aug 2017',topic:'Privacy',
    facts:'A challenge to biometric identification raised a constitutional question.',issue:'Does the Constitution protect privacy?',
    holding:'The nine-judge bench recognised privacy as a fundamental right.',reason:'Dignity and individual choice connect the protections of Article 21 and other rights in Part III.'},
  {title:'In re Justice C.S. Karnan',cite:'2017 INSC 455',date:'9 May 2017',topic:'Contempt',
    facts:'A judge issued orders concerning allegations he had made against other judges.',issue:'Did this conduct obstruct the administration of justice?',
    holding:'The Court found him guilty of contempt.',reason:'Using judicial powers in his own dispute compromised impartiality and public confidence in the courts.'},
];
const source='https://www.sci.gov.in/landmark-judgment-summaries/?judgment_year=2017';
const group:React.CSSProperties={display:'flex',gap:8,flexWrap:'wrap',marginBlock:14};
const item:React.CSSProperties={borderBlockStart:'1px solid #ccdace',paddingBlock:16};
const terms=data.terms.map(t=>({...t,category:t.citation.startsWith('Code')?'Civil procedure':'Criminal procedure'})).sort((a,b)=>a.term.localeCompare(b.term));
const names:Record<string,string>={IPC:'Indian Penal Code',BNS:'Bharatiya Nyaya Sanhita',CrPC:'Code of Criminal Procedure',BNSS:'Bharatiya Nagarik Suraksha Sanhita','Evidence Act':'Indian Evidence Act',BSA:'Bharatiya Sakshya Adhiniyam'};
const pairs=data.mappings.map(m=>({...m,left:m.old+' '+m.previous,right:m.new+' '+m.current}));
const acts=pairs.flatMap(m=>[m.old,m.new]);
type Values=Record<string,string>;
function matches(q:string,...words:string[]){
  const s=words.join(' ').toLowerCase();
  return q.trim().toLowerCase().split(/\s+/).every(w=>s.includes(w));
}
export function CaseCards({query,repository}:{query:string;repository:boolean}){
  const rows=cases.filter(c=>matches(query,'Supreme Court of India',...Object.values(c)));
  return <><p role="status">{rows.length} of {cases.length} decisions · Selected case notes</p>
  {rows.map(c=><article key={c.cite} style={item}>
    <small>Supreme Court of India · {c.date} · {c.topic}</small>
    <h3>{c.title}</h3><strong>{c.cite}</strong><p>{c.holding}</p>
    <details open={repository}><summary style={{cursor:'pointer'}}>Read case note</summary>
    <p><strong>Facts</strong> · {c.facts}</p><p><strong>Issue</strong> · {c.issue}</p><p><strong>Reasoning</strong> · {c.reason}</p>
    <a href={source} target="_blank" rel="noreferrer">Supreme Court summaries and judgments ↗</a></details>
  </article>)}</>;
}
export default function ReferenceBrowser({slug,choose}:{slug:string;choose?:(v:Values)=>void}){
  const [q,search]=useState(''),[filter,pick]=useState(''),[tab,switchTo]=useState(''),[letter,jump]=useState(''),[reverse,flip]=useState(false);
  const dictionary=slug==='legal-dictionary',law=slug==='case-law';
  if(!dictionary&&!law&&slug!=='sections')return null;
  const tabs=law?['Judgment Finder','Case Repository']:dictionary?[]:['Bare Acts','Section Mapping'];
  const mapping=tab==='Section Mapping';
  const options=dictionary?['Civil procedure','Criminal procedure']:law?['Privacy','Contempt']:mapping?[]:acts;
  const reset=()=>{search('');pick('');jump('');};
  const label=dictionary?'Term or phrase':law?'Court, topic, party or citation':'Act, section number or topic';
  const entries=terms.filter(t=>(!letter||t.term.startsWith(letter))&&(!filter||t.category===filter)&&matches(q,t.term,t.alias,t.meaning,t.citation));
  const provisions=pairs.flatMap(m=>[false,true].map(back=>({m,back,act:back?m.new:m.old,section:back?m.current:m.previous})))
    .filter(({m,back,act,section})=>(mapping?back===reverse:!filter||act===filter)&&matches(q,act,names[act],section,m.topic,mapping?[m.left,m.right,names[m.old],names[m.new]].join(' '):''));
  return <div id="reference" style={{marginBlockEnd:36,borderBottom:'1px solid #ccdace',paddingBottom:20}}>
    {!!tabs.length&&<div style={group}>{tabs.map(t=><Button key={t} size="sm" aria-pressed={(tab||tabs[0])===t} variant={(tab||tabs[0])===t?'primary':'secondary'} onClick={()=>{switchTo(t);reset();}}>{t}</Button>)}</div>}
    <div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="library">{label}</label>
      <input id="library" type="search" autoComplete="off" data-public-form-field="" value={q} onChange={e=>search(e.target.value)}/></div>
    {dictionary&&<div style={{...group,gap:2}}>{Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').map(l=><Button key={l} size="sm" variant={letter===l?'primary':'ghost'} disabled={!terms.some(t=>t.term.startsWith(l))} aria-pressed={letter===l} onClick={()=>jump(letter===l?'':l)}>{l}</Button>)}</div>}
    <div style={group}>{options.map(o=><Button key={o} size="sm" variant={filter===o?'primary':'secondary'} aria-pressed={filter===o} onClick={()=>pick(filter===o?'':o)}>{o}</Button>)}
    {mapping&&<Button size="sm" onClick={()=>flip(!reverse)}>{reverse?'Switch to old → new':'Switch to new → old'}</Button>}
    {(filter||letter||q)&&<Button size="sm" variant="ghost" onClick={reset}>Reset filters</Button>}</div>
    {law?<CaseCards key={tab} query={q+' '+filter} repository={tab==='Case Repository'}/>:dictionary?<><p role="status">{entries.length} of {terms.length} terms · Review edition</p>
    {entries.map(t=><article key={t.term} style={item}><small>{t.category}</small><h3>{t.term}</h3><p>{t.meaning}</p><p><strong>Example</strong> · {t.example}</p><p>{t.citation}</p>
      <Button size="sm" onClick={()=>choose?.({term:t.term,detail:'Include an example'})}>Review term</Button></article>)}</>:<>
      <p role="status">{provisions.length} {mapping?'comparisons':'provision summaries'} · India · Review edition {data.edition}</p>
      <p>Selected topics only. Check the applicable text, amendments and commencement dates before use.</p>
      {provisions.map(({m,back,act,section})=><article style={item} key={act}>
        <small>{names[act]}</small><h3>{act} {section}{mapping?' → '+(back?m.left:m.right):''}</h3>
        <p>{m.topic}</p>{mapping&&<p><strong>{m.old==='IPC'?'Partial correspondence':'Related provision'}</strong> · {m.note}</p>}
        <div style={group}><Button size="sm" onClick={()=>choose?.({act,section,mode:mapping?'Compare sections':'Read an Act'})}>Review section</Button>
        <a target="_blank" rel="noreferrer" href={m.source}>NCRB comparison ↗</a></div></article>)}</>}
  </div>;
}
