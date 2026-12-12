/** Customer opt-in storage for validated local MatterCount JSON exports. No implicit cloud sync. */
import React from 'react';
import {useConfirm} from '../../contexts/ConfirmContext';
import Button from '../ui/Button';
import ActionLink from '../ui/ActionLink';
import ContextualFeedback from '../ui/ContextualFeedback';
import Select from '../ui/Select';
import GlTable from '../greenLedger/GlTable';
import {getSession,restoreSession} from '../../lib/customerAuth';
import {fileSha256} from '../../lib/mattercount/caseModel';
import {rebuildRecord,RECORD_LABELS,MAX_RECORD_BYTES,MAX_RECORD_PDF_BYTES,MAX_RECORD_ATTACHMENTS} from '../../lib/mattercount/recordModel';
import type {RebuiltRecord,RecordAttachment,RecordSnapshot,StoredRecord} from '../../lib/mattercount/recordModel';

const ENDPOINT=(process.env.NEXT_PUBLIC_API_BASE||'https://wecare.digital/api').replace(/\/$/,'')+'/mattercount/v1';
type Reply=Partial<RecordSnapshot>&{status:number;error?:string;records?:RecordSnapshot[];after?:string|null;document?:StoredRecord;scan?:string;pdf?:string;fileName?:string};
type Notice={ok:boolean;title:string;detail?:string};
const errors:Record<string,string>={UNAUTHORIZED:'Your session has ended. Sign in and reconnect.',INVALID_RECORD:'The server could not rebuild this record. Export a fresh JSON file from MatterCount.',INVALID_EVIDENCE:'The PDF reference is invalid.',SNAPSHOT_CONFLICT:'This snapshot has different content. Save a new version.',CASE_TOO_LARGE:'The rebuilt record is too large for cloud storage.',NOT_FOUND:'This private snapshot is unavailable.',PDF_MUST_MATCH_EVIDENCE:'Choose the same PDF bytes used for the saved reference.',EVIDENCE_NOT_CLEAN:'Wait for a clean malware scan before downloading.',SERVICE_UNAVAILABLE:'Private storage is temporarily unavailable.'};
const snapshot=(r:Reply):RecordSnapshot=>{
  if(!r.recordId||!r.snapshotId||!r.kind||!r.title||!r.savedAt||!r.sha256||r.verification!=='SERVER_REBUILT'||typeof r.attachmentCount!=='number')throw Error('Private record response is incomplete.');
  return {recordId:r.recordId,snapshotId:r.snapshotId,kind:r.kind,title:r.title,savedAt:r.savedAt,sha256:r.sha256,verification:r.verification,attachmentCount:r.attachmentCount};
};
function download(name:string,blob:Blob){
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function toBase64(bytes:ArrayBuffer){
  const a=new Uint8Array(bytes);let value='';
  for(let i=0;i<a.length;i+=16384)value+=String.fromCharCode(...a.subarray(i,i+16384));
  return btoa(value);
}
export default function CloudRecordsPanel({pendingRecord,onClearRecord,onOpenRecord,onDisconnect}:{pendingRecord?:RebuiltRecord['record']|null;onClearRecord?:()=>void;onOpenRecord?:(record:RebuiltRecord)=>void;onDisconnect?:()=>void}={}){
  const confirm=useConfirm();
  const [connected,setConnected]=React.useState(false);
  const [busy,setBusy]=React.useState(false);
  const [notice,setNotice]=React.useState<Notice|null>(null);
  const [rows,setRows]=React.useState<RecordSnapshot[]>([]);
  const [after,setAfter]=React.useState<string|null>(null);
  const [local,setLocal]=React.useState<RebuiltRecord|null>(null);
  const [title,setTitle]=React.useState('');
  const [attachments,setAttachments]=React.useState<RecordAttachment[]>([]);
  const [selected,setSelected]=React.useState<RecordSnapshot|null>(null);
  const [stored,setStored]=React.useState<StoredRecord|null>(null);
  const [rowId,setRowId]=React.useState('');
  const [scan,setScan]=React.useState('');
  const [pdf,setPdf]=React.useState<File|null>(null);
  const token=React.useRef('');
  const epoch=React.useRef(0);
  const lock=React.useRef(false);
  const pending=React.useRef<{recordId:string;snapshotId:string;serialized:string}|null>(null);
  const disconnect=React.useCallback(()=>{
    epoch.current++;token.current='';lock.current=false;pending.current=null;
    setConnected(false);setBusy(false);setRows([]);setAfter(null);setLocal(null);setTitle('');setAttachments([]);setSelected(null);setStored(null);setRowId('');setScan('');setPdf(null);
    setNotice({ok:false,title:'Private records disconnected.',detail:'Connect again to access your saved snapshots.'});
    onDisconnect?.();
  },[onDisconnect]);
  React.useEffect(()=>{
    const check=()=>{if(token.current&&getSession()?.accessToken!==token.current)disconnect();};
    window.addEventListener('storage',check);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
    const timer=connected?window.setInterval(check,2000):undefined;
    return ()=>{window.removeEventListener('storage',check);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);if(timer!==undefined)window.clearInterval(timer);};
  },[disconnect,connected]);
  function check(access=token.current){
    if(!access||getSession()?.accessToken!==access){disconnect();throw Error(errors.UNAUTHORIZED);}
  }
  const call=async(payload:Record<string,unknown>,access=token.current):Promise<Reply>=>{
    check(access);const serial=epoch.current;
    const response=await fetch(ENDPOINT,{method:'POST',credentials:'omit',cache:'no-store',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)});
    if(serial!==epoch.current)throw Error(errors.UNAUTHORIZED);
    check(access);
    if(response.status===401||response.status===403){disconnect();throw Error(errors.UNAUTHORIZED);}
    const data=await response.json() as Reply;
    if(serial!==epoch.current)throw Error(errors.UNAUTHORIZED);
    check(access);
    if(!response.ok||data.status>=400)throw Error(errors[data.error||'']||'Private record action failed.');
    return data;
  };
  const run=async(task:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setNotice(null);const serial=epoch.current;
    try{await task();}catch(e){if(serial===epoch.current)setNotice({ok:false,title:'Action not completed.',detail:e instanceof Error?e.message:'Please try again.'});}
    finally{if(serial===epoch.current){lock.current=false;setBusy(false);}}
  };
  const load=async(cursor:string|null,access=token.current)=>{
    const r=await call({operation:'listRecords',after:cursor},access);
    setRows(old=>(cursor?[...old,...(r.records||[])]:r.records||[]).sort((a,b)=>b.savedAt.localeCompare(a.savedAt)));setAfter(r.after||null);
  };
  const connect=()=>void run(async()=>{
    const serial=epoch.current;const session=await restoreSession();if(serial!==epoch.current)return;
    if(!session)throw Error('Sign in first. Your local exports remain available without an account.');
    token.current=session.accessToken;await load(null,session.accessToken);setConnected(true);setNotice({ok:true,title:'Private records connected.'});
  });
  const pickRecord=(file:File|null)=>void run(async()=>{
    if(!file)return;const serial=epoch.current,access=token.current;check(access);
    if(file.size>MAX_RECORD_BYTES)throw Error('Choose a JSON export up to 1 MB.');
    const next=rebuildRecord(JSON.parse(await file.text()));
    if(serial!==epoch.current)return;check(access);setLocal(next);setAttachments([]);setTitle(RECORD_LABELS[next.kind]);
    setNotice({ok:true,title:'Local record validated.',detail:'Review the title and optional PDF references before saving.'});
  });
  const usePending=()=>void run(async()=>{
    const serial=epoch.current,access=token.current;check(access);if(!pendingRecord)return;
    if(local&&!(await confirm('Replace the currently prepared record and its unsaved evidence references?')))return;
    if(serial!==epoch.current)return;check(access);
    const next=rebuildRecord(pendingRecord);setLocal(next);setAttachments([]);setTitle(RECORD_LABELS[next.kind]);pending.current=null;onClearRecord?.();
    setNotice({ok:true,title:'Current report prepared.',detail:'Review the title and references. Saving remains an explicit action.'});
  });
  const openInTool=()=>void run(async()=>{
    const serial=epoch.current,access=token.current;check(access);if(!stored||!onOpenRecord)return;
    if(!(await confirm({
      title:'Open private snapshot',
      message:'Opening this snapshot replaces the entries in its original tool. Disconnecting private records after opening a private snapshot clears the workspace, including unsaved drafts, to protect data carried into other tools.',
      confirmText:'Open snapshot'
    })))return;
    if(serial!==epoch.current)return;check(access);
    const built=rebuildRecord(stored.record);check(access);onOpenRecord(built);
  });
  const pickAttachments=(files:File[])=>void run(async()=>{
    if(!local||!files.length)return;const serial=epoch.current,access=token.current;check(access);
    if(files.length+attachments.length>MAX_RECORD_ATTACHMENTS)throw Error('A snapshot can reference up to five PDFs.');
    const next:RecordAttachment[]=[];
    for(const f of files){
      if(!/\.pdf$/i.test(f.name)||f.name.length>200||/[\\/]/.test(f.name)||f.size<5||f.size>MAX_RECORD_PDF_BYTES)throw Error('Choose PDFs up to 1 MB each.');
      const magic=new Uint8Array(await f.slice(0,5).arrayBuffer());
      if(String.fromCharCode(...magic)!=='%PDF-')throw Error('The selected file is not a PDF.');
      next.push({id:crypto.randomUUID(),fileName:f.name,sha256:await fileSha256(f),sizeBytes:f.size,reference:''});
    }
    if(serial!==epoch.current)return;check(access);setAttachments(old=>[...old,...next]);
    setNotice({ok:true,title:'PDF references prepared.',detail:'Only checksums are prepared here. The file bytes are uploaded separately after saving.'});
  });
  const open=async(row:RecordSnapshot)=>{
    const data=await call({operation:'getRecord',recordId:row.recordId,snapshotId:row.snapshotId});
    const doc=data.document;
    if(!doc||doc.schemaVersion!=='mattercount-private-record/1'||doc.kind!==row.kind||!Array.isArray(doc.attachments))throw Error('Invalid saved record.');
    setSelected(snapshot(data));setStored(doc);setRowId('');setScan('');setPdf(null);
  };
  const save=(version:boolean)=>void run(async()=>{
    if(!local||!title.trim())throw Error('Choose a local JSON export and enter a title.');
    if(version&&(!selected||selected.kind!==local.kind))throw Error('Choose a saved record of the same type.');
    const serialized=JSON.stringify({title:title.trim(),record:local.record,attachments});
    const existing=pending.current;
    const target=version?selected!.recordId:existing?.serialized===serialized?existing.recordId:crypto.randomUUID();
    const retry=existing?.recordId===target&&existing.serialized===serialized?existing:{recordId:target,snapshotId:crypto.randomUUID(),serialized};
    pending.current=retry;
    const saved=snapshot(await call({operation:'saveRecord',recordId:retry.recordId,snapshotId:retry.snapshotId,title:title.trim(),record:local.record,attachments}));
    pending.current=null;await open(saved);await load(null);
    setNotice({ok:true,title:'Private record snapshot saved.',detail:'The server rebuilt the report. Inputs, applicability, evidence references and exclusions remain customer statements.'});
  });
  const row=stored?.attachments.find(a=>a.id===rowId);
  const evidence=(operation:'uploadRecordEvidence'|'recordEvidenceStatus'|'downloadRecordEvidence')=>void run(async()=>{
    if(!row||!selected)throw Error('Choose a saved PDF reference.');
    const access=token.current,serial=epoch.current;check(access);
    const payload:Record<string,unknown>={operation,recordId:selected.recordId,snapshotId:selected.snapshotId,rowId:row.id};
    if(operation==='uploadRecordEvidence'){
      if(!pdf||pdf.size!==row.sizeBytes||await fileSha256(pdf)!==row.sha256)throw Error(errors.PDF_MUST_MATCH_EVIDENCE);
      payload.pdf=toBase64(await pdf.arrayBuffer());
    }
    if(serial!==epoch.current)return;
    const r=await call(payload,access);setScan(r.scan||'');
    if(operation==='uploadRecordEvidence'){setPdf(null);setNotice({ok:true,title:'PDF submitted for malware scanning.'});}
    if(operation==='downloadRecordEvidence'){
      if(r.scan!=='CLEAN'||!r.pdf)throw Error(errors.EVIDENCE_NOT_CLEAN);
      download(r.fileName||'mattercount-evidence.pdf',new Blob([Uint8Array.from(atob(r.pdf),c=>c.charCodeAt(0))],{type:'application/pdf'}));
    }
  });
  return <fieldset className="gl-fieldset gl-no-print">
    <legend>Private inventories and environmental records</legend>
    <p className="gl-hint">Save Scope 1 and 2, Scope 3, water/waste, permits, CBAM, consolidated reports, calculation estimates, environmental programmes, embedded emissions worksheets, industrial workspaces and certificate planning as private immutable snapshots. Prepare a report directly from its tool or import a JSON file. Reopen a snapshot in its original tool or download its JSON. No cloud save happens without your action.</p>
    {notice&&<ContextualFeedback kind={notice.ok?'saved':'retry'} type={notice.ok?'success':'error'} title={notice.title} subtitle={notice.detail}/>}
    {pendingRecord&&<section className="mc-estimate-transfer"><p><strong>A current MatterCount report is ready to prepare.</strong> Connect to your private records, then review and save it.</p><div className="gl-actions"><Button variant="primary" disabled={!connected||busy} onClick={usePending}>Use current report</Button><Button variant="secondary" disabled={busy} onClick={onClearRecord}>Dismiss report</Button></div></section>}
    {!connected?<div className="gl-actions"><ActionLink variant="secondary" href="/auth/" target="_blank">Sign in in a new tab</ActionLink><Button variant="primary" loading={busy} onClick={connect}>Connect to my records</Button></div>:<>
      <div className="gl-actions"><Button variant="secondary" disabled={busy} onClick={()=>void run(()=>load(null))}>Refresh records</Button><Button variant="ghost" onClick={disconnect}>Disconnect records</Button></div>
      <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-record-json" className="gl-label">MatterCount JSON export (up to 1 MB)</label><input id="mc-record-json" type="file" accept=".json,application/json" className="gl-file" data-public-file-field="" disabled={busy} onChange={e=>{const f=e.target.files?.[0]||null;e.target.value='';pickRecord(f);}}/></div></div>
      {local&&<>
        <p className="gl-hint">Ready to save: {RECORD_LABELS[local.kind]}</p>
        <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-record-title" className="gl-label">Record title</label><input id="mc-record-title" type="text" data-public-form-field="" className="gl-input" maxLength={120} value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></div></div>
        <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-record-references" className="gl-label">Optional evidence PDF references (up to five, 1 MB each)</label><input id="mc-record-references" type="file" multiple accept=".pdf,application/pdf" className="gl-file" data-public-file-field="" disabled={busy||attachments.length>=MAX_RECORD_ATTACHMENTS} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';pickAttachments(files);}}/></div></div>
        {attachments.map(a=><div key={a.id} className="gl-field"><p className="gl-hint">{a.fileName} ({a.sizeBytes} bytes)</p><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor={'mc-ref-'+a.id} className="gl-label">Related activity, permit or document location</label><input id={'mc-ref-'+a.id} type="text" data-public-form-field="" className="gl-input" maxLength={300} disabled={busy} value={a.reference} onChange={e=>setAttachments(old=>old.map(x=>x.id===a.id?{...x,reference:e.target.value}:x))}/></div><Button variant="ghost" size="sm" disabled={busy} onClick={()=>setAttachments(old=>old.filter(x=>x.id!==a.id))}>Remove reference</Button></div>)}
        <div className="gl-actions"><Button variant="primary" loading={busy} disabled={!title.trim()} onClick={()=>save(false)}>Save new private record</Button>{selected?.kind===local.kind&&<Button variant="secondary" disabled={busy||!title.trim()} onClick={()=>save(true)}>Save new version of selected record</Button>}</div>
      </>}
      {rows.length?<GlTable<RecordSnapshot> label="Private environmental snapshots" data={rows} columns={[
        {header:'Record',rowHeader:true,render:r=>r.title},{header:'Type',render:r=>RECORD_LABELS[r.kind]},{header:'Saved',render:r=>r.savedAt.slice(0,16).replace('T',' ')+' UTC'},{header:'Action',render:r=><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void run(()=>open(r))}>Open</Button>},
      ]}/>:<p className="gl-hint">No private environmental snapshots on this page.</p>}
      {after&&<Button variant="secondary" disabled={busy} onClick={()=>void run(()=>load(after))}>Load more records</Button>}
      {selected&&stored&&<section aria-label="Selected private environmental snapshot">
        <h3>{selected.title}</h3><p className="gl-hint">Server-rebuilt immutable snapshot. Not independently verified.</p>{onOpenRecord&&<div className="gl-actions"><Button variant="primary" disabled={busy} onClick={openInTool}>Open in original tool</Button></div>}
        <div className="gl-actions"><Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{check();const record=stored.kind==='permits'?rebuildRecord(stored.record).record:stored.record;download('mattercount-'+selected.kind+'.json',new Blob([JSON.stringify(record,null,2)+'\n'],{type:'application/json'}));})}>Download record JSON</Button><Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{check();download('mattercount-'+selected.kind+'-evidence-index.json',new Blob([JSON.stringify({recordId:selected.recordId,snapshotId:selected.snapshotId,attachments:stored.attachments},null,2)+'\n'],{type:'application/json'}));})}>Download evidence index</Button></div>
        {stored.attachments.length>0&&<div className="gl-grid">
          <Select label="Saved evidence reference" menuClassName="public-checkout-select" value={rowId} options={[{value:'',label:'Choose reference'},...stored.attachments.map(a=>({value:a.id,label:a.fileName+(a.reference?' — '+a.reference:'')}))]} disabled={busy} onChange={v=>{setRowId(v);setScan('');setPdf(null);}}/>
          <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-record-pdf" className="gl-label">Matching original PDF</label><input id="mc-record-pdf" type="file" accept=".pdf,application/pdf" className="gl-file" data-public-file-field="" disabled={busy||!row} onChange={e=>{setPdf(e.target.files?.[0]||null);e.target.value='';}}/></div>{pdf&&<p className="gl-hint">{pdf.name}</p>}</div>
          <div className="gl-actions"><Button variant="primary" disabled={busy||!pdf||!row} onClick={()=>evidence('uploadRecordEvidence')}>Upload matching PDF</Button><Button variant="secondary" disabled={busy||!row} onClick={()=>evidence('recordEvidenceStatus')}>Check scan status</Button><Button variant="secondary" disabled={busy||scan!=='CLEAN'} onClick={()=>evidence('downloadRecordEvidence')}>Download clean PDF</Button></div>
          {scan&&<p className="gl-hint" role="status">PDF status: {scan==='CLEAN'?'Clean scan':scan==='PENDING'?'Scan pending':scan==='BLOCKED'?'Blocked by scan':'Not uploaded'}</p>}
        </div>}
      </section>}
    </>}
  </fieldset>;
}
