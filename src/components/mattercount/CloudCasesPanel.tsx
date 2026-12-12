/** Explicit opt-in customer cloud actions. Anonymous calculator/case operations stay offline. */
import React from 'react';
import Button from '../ui/Button';
import ActionLink from '../ui/ActionLink';
import ContextualFeedback from '../ui/ContextualFeedback';
import Select from '../ui/Select';
import GlTable from '../greenLedger/GlTable';
import { getSession, restoreSession } from '../../lib/customerAuth';
import { parseCaseFile, caseFileName, fileSha256 } from '../../lib/mattercount/caseModel';
import type { CaseFile, EvidenceRow } from '../../lib/mattercount/caseModel';

type Snapshot = {caseId:string;snapshotId:string;title:string;savedAt:string;sha256:string;verification:string};
type Reply = {status:number;error?:string;drafts?:Snapshot[];after?:string|null;draft?:unknown;scan?:string;pdf?:string;fileName?:string;caseId?:string;snapshotId?:string;title?:string;savedAt?:string;sha256?:string;verification?:string};
type Notice = {ok:boolean;title:string;detail?:string};
type Props = {
  savedCase: CaseFile | null;
  caseId: string | null;
  dirty: boolean;
  onSaved: (caseId:string,file:CaseFile) => void;
  onOpened: (file:CaseFile,caseId:string) => boolean;
  onDisconnect: () => void;
};
const ENDPOINT = (process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api').replace(/\/$/,'') + '/mattercount/v1';
const MAX_PDF=1_000_000;
const ERRORS:Record<string,string>={
  UNAUTHORIZED:'Your session has ended. Sign in and connect again.',
  CASE_TOO_LARGE:'This case is too large for cloud storage (2 MB). Keep the local JSON file.',
  CASE_CALCULATION_LIMIT:'This case exceeds the cloud calculation limit. Keep the local file or start a smaller case.',
  INPUT_HASH_MISMATCH:'The saved inputs do not match the original input hash. Open the calculator and export again.',
  INVALID_ASSESSMENT:'The server could not calculate this assessment. Check the inputs and export again.',
  SNAPSHOT_CONFLICT:'This snapshot already has different content. Open it or save a new local version.',
  PDF_MUST_MATCH_EVIDENCE:'The PDF must match the checksum and size of the saved evidence row.',
  EVIDENCE_REFERENCE_REQUIRED:'Choose a PDF with a checksum in the latest saved case version.',
  EVIDENCE_NOT_CLEAN:'The PDF is not available for download until malware scanning reports it clean.',
  NOT_FOUND:'The saved item is not available.',
  SERVICE_UNAVAILABLE:'Cloud storage is temporarily unavailable. Your local file is unchanged.',
};
function asSnapshot(r:Reply):Snapshot {
  if(!r.caseId||!r.snapshotId||!r.savedAt||!r.sha256||!r.verification) throw Error('Cloud response could not be read.');
  return {caseId:r.caseId,snapshotId:r.snapshotId,title:r.title||'Saved case',savedAt:r.savedAt,sha256:r.sha256,verification:r.verification};
}
function download(name:string,blob:Blob) {
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download=name;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function toBase64(bytes:ArrayBuffer) {
  const a=new Uint8Array(bytes); let value='';
  for(let offset=0;offset<a.length;offset+=16384) value+=String.fromCharCode(...a.subarray(offset,offset+16384));
  return btoa(value);
}
function errorMessage(e:unknown) {return e instanceof Error?e.message:'Cloud request failed.';}

export default function CloudCasesPanel({savedCase,caseId,dirty,onSaved,onOpened,onDisconnect}:Props) {
  const [connected,setConnected]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState<Notice|null>(null);
  const [rows,setRows]=React.useState<Snapshot[]>([]);
  const [after,setAfter]=React.useState<string|null>(null);
  const [selected,setSelected]=React.useState<Snapshot|null>(null);
  const [selectedFile,setSelectedFile]=React.useState<CaseFile|null>(null);
  const [rowId,setRowId]=React.useState('');
  const [scan,setScan]=React.useState('');
  const [pdf,setPdf]=React.useState<File|null>(null);
  const token=React.useRef('');
  const lock=React.useRef(false);
  const epoch=React.useRef(0);
  const pending=React.useRef<{caseId:string;snapshotId:string;serialized:string}|null>(null);
  const disconnect=React.useCallback(()=>{
    epoch.current+=1; token.current=''; pending.current=null; lock.current=false;
    setConnected(false); setBusy(false); setRows([]);setAfter(null);setSelected(null);setSelectedFile(null);setRowId('');setScan('');setPdf(null);
    setNotice({ok:false,title:'Cloud session disconnected.',detail:'Sign in and connect to access private cases.'});
    onDisconnect();
  },[onDisconnect]);
  React.useEffect(()=>{
    const check=()=>{if(token.current && getSession()?.accessToken!==token.current) disconnect();};
    window.addEventListener('storage',check);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
    return ()=>{window.removeEventListener('storage',check);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
  },[disconnect]);

  const call=async (payload:Record<string,unknown>,access=token.current):Promise<Reply>=>{
    if(!access || getSession()?.accessToken!==access) {disconnect();throw Error(ERRORS.UNAUTHORIZED);}
    const serial=epoch.current;
    const response=await fetch(ENDPOINT,{method:'POST',cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});
    if(serial!==epoch.current) throw Error(ERRORS.UNAUTHORIZED);
    if(getSession()?.accessToken!==access) {disconnect();throw Error(ERRORS.UNAUTHORIZED);}
    if(response.status===401||response.status===403){disconnect();throw Error(ERRORS.UNAUTHORIZED);}
    const data=await response.json() as Reply;
    if(serial!==epoch.current) throw Error(ERRORS.UNAUTHORIZED);
    if(getSession()?.accessToken!==access){disconnect();throw Error(ERRORS.UNAUTHORIZED);}
    if(!response.ok||data.status>=400) throw Error(ERRORS[data.error||'']||'Cloud request failed. Your local file is unchanged.');
    return data;
  };
  const run=async (task:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setNotice(null);const serial=epoch.current;
    try{await task();}catch(e){if(serial===epoch.current)setNotice({ok:false,title:'Cloud action not completed.',detail:errorMessage(e)});}
    finally{if(serial===epoch.current){lock.current=false;setBusy(false);}}
  };
  const loadPage=async (cursor:string|null,access=token.current)=>{
    const result=await call({operation:'listDrafts',after:cursor},access);
    setRows(old=>(cursor?[...old,...(result.drafts||[])]:result.drafts||[]).sort((a,b)=>b.savedAt.localeCompare(a.savedAt)));
    setAfter(result.after||null);
  };
  const connect=()=>void run(async()=>{
    const serial=epoch.current;
    const session=await restoreSession();
    if(serial!==epoch.current)return;
    if(!session){setNotice({ok:false,title:'Sign in to use private cloud storage.',detail:'The free calculator and local files remain available without sign-in.'});return;}
    token.current=session.accessToken; setConnected(true);
    await loadPage(null,session.accessToken);
    setNotice({ok:true,title:'Private cloud cases connected.'});
  });
  const save=()=>void run(async()=>{
    if(!savedCase||dirty)throw Error('Save the current version locally before saving a private snapshot.');
    const serialized=JSON.stringify(savedCase);
    if(new TextEncoder().encode(serialized).length>2_000_000)throw Error(ERRORS.CASE_TOO_LARGE);
    const existing=pending.current;
    const target=caseId||(existing?.serialized===serialized?existing.caseId:crypto.randomUUID());
    const retry=existing?.serialized===serialized && existing.caseId===target?existing:{caseId:target,snapshotId:crypto.randomUUID(),serialized};
    pending.current=retry;
    const reply=asSnapshot(await call({operation:'saveDraft',caseId:retry.caseId,snapshotId:retry.snapshotId,draft:savedCase}));
    pending.current=null; onSaved(reply.caseId,savedCase);
    const stored=await call({operation:'getDraft',caseId:reply.caseId,snapshotId:reply.snapshotId});
    const parsed=parseCaseFile(JSON.stringify(stored.draft));
    if(!parsed.ok)throw Error(parsed.message);
    setSelected(reply);setSelectedFile(parsed.file);setRowId('');setScan('');setPdf(null);
    await loadPage(null);
    setNotice({ok:true,title:'Private snapshot saved.',detail:'The server recomputed the estimate. Evidence and confirmations are still your own statements.'});
  });
  const open=(row:Snapshot)=>void run(async()=>{
    if(dirty)throw Error('Save your current local changes before opening another case.');
    const data=await call({operation:'getDraft',caseId:row.caseId,snapshotId:row.snapshotId});
    const parsed=parseCaseFile(JSON.stringify(data.draft));
    if(!parsed.ok)throw Error(parsed.message);
    if(!onOpened(parsed.file,row.caseId))throw Error('This case could not be opened in the calculator.');
    setSelected(asSnapshot(data));setSelectedFile(parsed.file);setRowId('');setScan('');setPdf(null);
    setNotice({ok:true,title:'Cloud snapshot opened.',detail:'The local calculator recomputes the saved inputs on open.'});
  });
  const evidenceRows=selectedFile?.versions.at(-1)?.evidence.filter(r=>/^[0-9a-f]{64}$/.test(r.sha256)&&r.sizeBytes>0&&r.sizeBytes<=MAX_PDF)||[];
  const evidenceRow:EvidenceRow|undefined=evidenceRows.find(r=>r.id===rowId);
  const evidenceAction=(operation:'uploadEvidence'|'evidenceStatus'|'downloadEvidence')=>void run(async()=>{
    if(!selected||!evidenceRow)throw Error('Select a saved evidence reference.');
    const access=token.current;
    const serial=epoch.current;
    const payload:Record<string,unknown>={operation,caseId:selected.caseId,snapshotId:selected.snapshotId,rowId:evidenceRow.id};
    if(operation==='uploadEvidence'){
      if(!pdf||pdf.size!==evidenceRow.sizeBytes||pdf.size>MAX_PDF||await fileSha256(pdf)!==evidenceRow.sha256)throw Error(ERRORS.PDF_MUST_MATCH_EVIDENCE);
      payload.pdf=toBase64(await pdf.arrayBuffer());
    }
    if(serial!==epoch.current) return;
    const reply=await call(payload,access);setScan(reply.scan||'');
    if(operation==='uploadEvidence'){setPdf(null);setNotice({ok:true,title:'PDF uploaded for malware scanning.',detail:'Check scan status before downloading. The uploaded bytes match the case evidence reference.'});}
    if(operation==='downloadEvidence'){
      if(reply.scan!=='CLEAN'||!reply.pdf)throw Error(ERRORS.EVIDENCE_NOT_CLEAN);
      const bytes=Uint8Array.from(atob(reply.pdf),c=>c.charCodeAt(0));
      download(reply.fileName||'mattercount-evidence.pdf',new Blob([bytes],{type:'application/pdf'}));
    }
  });

  return <fieldset className="gl-fieldset gl-no-print">
    <legend>Private cloud cases</legend>
    <p className="gl-hint">Optional. Keep using free local case files without signing in. Cloud snapshots store your case privately and recompute its energy figures on the server. They are estimates, not independently reviewed reports.</p>
    {notice&&<ContextualFeedback kind={notice.ok?'saved':'retry'} type={notice.ok?'success':'error'} title={notice.title} subtitle={notice.detail}/>}
    {!connected?<div className="gl-actions">
      <ActionLink variant="secondary" href="/auth/" target="_blank">Sign in in a new tab</ActionLink>
      <Button variant="primary" loading={busy} onClick={connect}>Connect to my cases</Button>
    </div>:<>
      <div className="gl-actions">
        <Button variant="primary" loading={busy} disabled={!savedCase||dirty} onClick={save}>Save private snapshot</Button>
        <Button variant="secondary" disabled={busy} onClick={()=>void run(()=>loadPage(null))}>Refresh saved cases</Button>
        <Button variant="ghost" disabled={dirty} onClick={disconnect}>Disconnect cloud</Button>
      </div>
      <p className="gl-hint">Cloud-opened cases are cleared from this tab when the session changes or you disconnect. Save local changes before leaving.</p>
      {(!savedCase||dirty)&&<p className="gl-hint">Save a local case version first, then save its private snapshot.</p>}
      {rows.length>0?<GlTable<Snapshot> label="Private snapshots" data={rows} columns={[
        {header:'Case',rowHeader:true,render:r=>r.title},
        {header:'Saved',render:r=>r.savedAt.slice(0,16).replace('T',' ')+' UTC'},
        {header:'Calculation',render:r=>r.verification==='SERVER_RECOMPUTED'?'Server recomputed':'Unverified draft'},
        {header:'Action',render:r=><Button variant="secondary" size="sm" disabled={busy||dirty} onClick={()=>open(r)}>Open</Button>},
      ]}/>:<p className="gl-hint">No private snapshots on this page.</p>}
      {after&&<Button variant="secondary" disabled={busy} onClick={()=>void run(()=>loadPage(after))}>Load more snapshots</Button>}
      {selected&&selectedFile&&<section aria-label="Selected private snapshot">
        <h3>{selected.title}</h3>
        <p className="gl-hint">Selected immutable snapshot. PDFs attach to evidence in its latest version. Add the document&apos;s checksum in the local case before saving this snapshot.</p>
        <div className="gl-actions"><Button variant="secondary" disabled={busy} onClick={()=>{if(getSession()?.accessToken!==token.current){disconnect();return;}download(caseFileName(selectedFile.title),new Blob([JSON.stringify(selectedFile,null,2)+'\n'],{type:'application/json'}));}}>Download private case JSON</Button></div>
        {selected.verification==='SERVER_RECOMPUTED'&&evidenceRows.length>0?<div className="gl-grid">
          <Select menuClassName="public-checkout-select" label="Saved PDF evidence reference" value={rowId} options={[{value:'',label:'Choose reference'},...evidenceRows.map(r=>({value:r.id,label:r.fileName}))]} disabled={busy} onChange={v=>{setRowId(v);setPdf(null);setScan('');}}/>
          <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-cloud-pdf">Matching PDF (up to 1 MB)</label>
            <input id="mc-cloud-pdf" className="gl-file" data-public-file-field="" type="file" accept=".pdf,application/pdf" disabled={!rowId||busy} onChange={e=>{setPdf(e.target.files?.[0]||null);e.target.value='';}}/></div>
            {pdf&&<p className="gl-hint">{pdf.name}</p>}
          </div>
          <div className="gl-actions">
            <Button variant="primary" disabled={!pdf||!rowId||busy} onClick={()=>evidenceAction('uploadEvidence')}>Upload matching PDF</Button>
            <Button variant="secondary" disabled={!rowId||busy} onClick={()=>evidenceAction('evidenceStatus')}>Check scan status</Button>
            <Button variant="secondary" disabled={scan!=='CLEAN'||busy} onClick={()=>evidenceAction('downloadEvidence')}>Download clean PDF</Button>
          </div>
          {scan&&<p className="gl-hint" role="status">PDF status: {scan==='CLEAN'?'Clean scan':scan==='PENDING'?'Scan pending':scan==='BLOCKED'?'Blocked by scan': 'Not uploaded'}</p>}
        </div>:<p className="gl-hint">To upload a PDF, add a matching file checksum to the latest local case version and save a new private snapshot. Limit: 1 MB per PDF.</p>}
      </section>}
    </>}
  </fieldset>;
}
