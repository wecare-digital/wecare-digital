import React,{useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {customerSearchAccess} from '../../lib/customerSearchAccess';
import {searchReference} from '../../lib/searchReference';
import ReferenceId from '../flight/ReferenceId';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';

const api=process.env.NEXT_PUBLIC_API_BASE||'https://wecare.digital/api';
const signIn='/auth/?return=%2F&menu=%2Fdastavez%2Flegal%2Fdrafting%2F';

function readable(value:string){
  return value.replace(/^---+\s*$/gm,'').replace(/^#{1,6} +/gm,'')
    .replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\*(\(Document [^\n]*?\))\*/g,'$1')
    .replace(/\n{3,}/g,'\n\n').trim();
}
type Props={lock:(busy:boolean)=>void;source:string;choices:string[];summaryOnly:boolean;write:(value:string)=>void};
export default function SonnetReview({source,choices,summaryOnly,write,lock}:Props){
  const [summary,setSummary]=useState(''),[reviewed,review]=useState(false);
  const [consent,agree]=useState(''),[busy,setBusy]=useState(false),[status,say]=useState('');
  const [login,setLogin]=useState(false),[done,finish]=useState(''),[reference,setReference]=useState('');
  const current=useRef(true),pending=useRef(false);
  useEffect(()=>{current.current=true;return ()=>{current.current=false;};},[]);
  const text=summary||source,action=summary?'clauses':'summary';
  const bytes=new TextEncoder().encode(text).length,limit=summary?3100:7000;
  const selection=summary?choices.join(', '):'summary';
  const enabled=bytes<=limit&&(!summary||(reviewed&&!!choices.length));
  const showSummary=()=>write('Attachment summary\n'+readable(summary));
  async function request(){
    if(!enabled||pending.current||consent!==selection||done)return;
    pending.current=true;lock(true);setBusy(true);agree('');say('');setLogin(false);
    try{
      const access=await customerSearchAccess();
      if(!current.current)return;
      if(access.kind==='auth'){setLogin(true);return;}
      if(access.kind==='failed')return say('We could not check your sign-in. No text was sent. Try again.');
      const response=await fetch(api+'/dastavez/legal/ai',{
        method:'POST',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{Authorization:'Bearer '+access.accessToken,'Content-Type':'application/json'},
        body:JSON.stringify({action,text,choices:summary?choices:[],requestId:crypto.randomUUID(),consent:'us-sonnet-4-6-v1'}),
      });
      if(!current.current)return;
      if(response.status===401){setLogin(true);return;}
      if(response.status===409)return say('The daily limit is reached, the summary has expired or this request was already used. No new call was made.');
      if(!response.ok)throw Error();
      const result=await response.json();
      if(!current.current)return;
      if(!result.text||!result.usage)throw Error();
      setReference(searchReference(result.reference)||'');
      if(summary){
        const copy='Attachment summary\n'+readable(summary)+'\n\nProposed clauses\n'+readable(result.text);
        finish(copy);
        write(copy);
      }else setSummary(result.text);
      const cost=(result.usage.input*3.3+result.usage.output*16.5)/1e6;
      say('Estimated model cost to WECARE.DIGITAL for this request US$'+cost.toFixed(5)+'. You pay ₹0.');
    }catch{say('No complete result received. This attempt may count towards your limit. No automatic retry.');}
    finally{pending.current=false;lock(false);setBusy(false);}
  }
  return <section style={{marginBlock:24,borderBlockStart:'1px solid #adcaba',paddingBlock:12}}>
    <h3>Claude Sonnet 4.6 · Optional</h3>
    <p>Sign in and complete your profile before using this pilot. You pay ₹0. WECARE.DIGITAL covers up to two requests per customer and 100 overall each UTC day. An unsuccessful attempt can count.</p>
    {!summary?<details><summary>Review the exact text to send</summary>
      <p style={{whiteSpace:'pre-wrap',maxHeight:280,overflow:'auto'}}>{source}</p></details>:
      <><h4>Attachment summary</h4><p style={{whiteSpace:'pre-wrap'}}>{readable(summary)}</p><details><summary>Exact summary for the clause request</summary><p style={{whiteSpace:'pre-wrap'}}>{summary}</p></details>
        {!done&&<><label><Checkbox disabled={busy} checked={reviewed} onChange={()=>{review(!reviewed);agree('');}}/> I checked this summary against the documents</label>
        <div><Button disabled={!reviewed||busy} variant="secondary" onClick={showSummary}>Use summary as working copy</Button></div></>}</>}
    {!done&&(!summary||!summaryOnly)&&<>
      {summary&&<p>{selection?'Send this summary and the selected clauses · '+selection:'Select optional clauses above to continue.'}</p>}
      {bytes>limit?<p role="alert">This text is {bytes} bytes. The limit is {limit}. Use a shorter source or continue locally. No text was sent for this step.</p>:
        <><p>Amazon Bedrock processes the displayed text in the US. Original files stay here. Estimated model cost to WECARE.DIGITAL is US${summary?'0.025':'0.038'} at the planned token budget. This replaces your working copy when applied.</p>
        <label><Checkbox disabled={!enabled||busy} checked={!!selection&&consent===selection} onChange={()=>agree(consent===selection?'':selection)}/> {summary?'I agree to send this summary and clause choices for drafting':'I agree to send the selected document text for a summary'}</label>
        <div style={{marginBlock:12}}><Button disabled={!enabled||busy||consent!==selection} onClick={request}>{busy?'Processing…':summary?'Generate clauses':'Summarise with Claude'}</Button></div></>}
    </>}
    {done&&<><p>Review the proposed clauses in the working copy below. Restore replaces any edits with the original result.</p>
      <Button variant="secondary" onClick={()=>write(done)}>Restore generated copy</Button></>}
    {login&&<p role="alert"><Link href={signIn}>Sign in to continue</Link>. Leaving clears your files and working copy.</p>}
    <ReferenceId label="Review ID" value={reference}/>
    <p role="status">{status}</p>
  </section>;
}
