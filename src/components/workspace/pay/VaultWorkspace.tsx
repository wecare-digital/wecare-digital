import NextImage from 'next/image';
import { scheduleRequest } from '../../../lib/scheduleRequest';
import React from 'react';
import Link from 'next/link';
import * as api from '../../../api/client';
import {startVaultUpload,VaultUploadRefused} from '../../../api/vault';
import {collectInvoice} from '../../../api/collect';
import {latestInvoiceImage} from '../../../lib/collect';
import {addressComplete,addressFieldsFromContact,formatAddress} from '../../../lib/address-format';
import {fetchServicePrices,rupeesFromPaise,type ServicePriceBreakdown} from '../../../lib/servicePricing';
import {vaultDeliveryReview,vaultDeliveryReviewPrompt} from '../../../lib/vault-delivery-review';
import {canRequestVaultPayment,lastRequestSummary,localPendingValue,parseLocalPending,serverAnsweredSince,vaultPaymentBlock,vaultPaymentBlockMessage} from '../../../lib/vault-payment';
import {vaultPaymentStatusMessage} from '../../../lib/vault-payment-status';
import {useConfirm} from '../../../contexts/ConfirmContext';
import PaymentCustomerPicker from './PaymentCustomerPicker';
import PaymentFramework from './PaymentFramework';
import VaultDeliveryTiming from './VaultDeliveryTiming';
import Table from '../../ui/Table';
import VaultPdfPreview from './VaultPdfPreview';
import s from './VaultWorkspace.module.css';
import Checkbox from '../../ui/Checkbox';
import Button from '../../ui/Button';

type Preview={src:string;label:string;type:string;onReady?:()=>void};
const money=(value:number)=>'₹'+rupeesFromPaise(value);
const when=(value?:string|number|null)=>{if(!value)return 'Not recorded';const n=Number(value);const d=Number.isFinite(n)&&n>0?new Date(n>1e12?n:n*1000):new Date(value);return Number.isNaN(d.getTime())?'Not recorded':d.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});};
const UPLOAD_KEY='wecare.vault.upload.v1';
// No send limit (owner decision): the flag only covers a request still awaiting its answer.
const sendKey=(id:string)=>'wecare.vault.payment.v2.'+id;
const accessKey=(id:string)=>'wecare.vault.access.v1.'+id;
// Staff-facing label for a file's access state. EXPIRED means the file WAS paid and its 24-hour
// window has closed — show "PAID · Expired" so a paid file is never read as unpaid.
const accessLabel=(state?:string|null)=>state==='EXPIRED'?'PAID · Expired':(state||'Unverified');
function Breakdown({quote}:{quote:ServicePriceBreakdown}){return <dl className={s.money}>{[
  ['Request · Vault',quote.itemSubtotalPaise],['Supply GST (18%)',quote.supplyGstPaise],['Delight',-quote.delightPaise],['Express · always applied',quote.expressPaise],['Convenience fee',quote.convenienceFeePaise],['GST on convenience fee (18%)',quote.convenienceGstPaise],['Customer pays',quote.totalPayablePaise],
].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{Number(value)<0?'−'+money(-Number(value)):money(Number(value))}</dd></div>)}</dl>;}
export default function VaultWorkspace(){
 const [tab,setTab]=React.useState<'Create'|'Control'|'Log'>('Create');
 const [preview,setPreview]=React.useState<Preview|null>(null),[revision,setRevision]=React.useState(0),[previewError,setPreviewError]=React.useState('');
 const onPreview=React.useCallback((value:Preview|null)=>{setPreviewError('');setPreview(value);},[]);
 const changed=React.useCallback(()=>setRevision(n=>n+1),[]);
 return <div className={s.root}><header className={s.header}><div><span className={s.eyebrow}>WORKSPACE</span><h1>Vault</h1><p>Upload a private file, review its payment and track paid access.</p></div><Link href="/ws/operations/collect/">Collect · custom invoices ↗</Link></header>
 <nav className={s.nav} aria-label="Vault tabs">{(['Create','Control','Log'] as const).map(name=><Button variant="secondary" glyph={ false } key={name} aria-current={tab===name?'page':undefined} onClick={()=>{setTab(name);setPreview(null);}}>{name}</Button>)}</nav>
 <div className={s.layout}><div className={s.main}><div hidden={tab!=='Create'}><VaultCreate visible={tab==='Create'} revision={revision} onPreview={onPreview} onChanged={changed}/></div>{tab==='Control'&&<VaultControl/>}{tab==='Log'&&<VaultLog revision={revision} onPreview={onPreview} onChanged={changed}/>}</div>
 <aside className={s.aside} aria-label="Vault file and invoice preview"><h2>{preview?.type==='invoice'?'Saved invoice preview':'File & payment preview'}</h2>{preview?<><p>{preview.label}</p>{preview.type==='application/pdf'?<VaultPdfPreview key={preview.src} src={preview.src} onRendered={preview.onReady}/>:<NextImage unoptimized width={640} height={480} style={{ width: 'auto', height: 'auto' }} loading="eager" src={preview.src} alt={preview.label} onLoad={preview.onReady} onError={()=>setPreviewError('Image preview could not load. Refresh the selected file or saved invoice to obtain a fresh link. Payment review waits for a successful file preview.')}/>}{previewError&&<p role="alert">{previewError}</p>}<div className={s.actions}><a href={preview.src} target="_blank" rel="noopener noreferrer">Open full preview ↗</a></div><p>Private links expire. Use Preview again to obtain a fresh link to the saved version.</p></>:<p>Choose a local file or a verified saved file to inspect it here. In Log, open the saved invoice after payment. No invoice image is invented before it exists.</p>}</aside></div></div>;
}
function VaultCreate({visible,revision,onPreview,onChanged}:{visible:boolean;revision:number;onPreview:(p:Preview|null)=>void;onChanged:()=>void}){
 const confirm=useConfirm();const [customer,setCustomer]=React.useState<api.Contact|null>(null),[local,setLocal]=React.useState<File|null>(null),[files,setFiles]=React.useState<api.SecureFile[]>([]),[selected,setSelected]=React.useState<api.SecureFile|null>(null);
 const [quote,setQuote]=React.useState<ServicePriceBreakdown|null>(null),[notice,setNotice]=React.useState(''),[busy,setBusy]=React.useState(false),[refresh,setRefresh]=React.useState(0),[pending,setPending]=React.useState(''),[uploadBlocked,setUploadBlocked]=React.useState(false),[payBlocked,setPayBlocked]=React.useState(false),[pendingSince,setPendingSince]=React.useState<number|null>(null),[lastRequest,setLastRequest]=React.useState('');
 const [paymentFileId,setPaymentFileId]=React.useState<string|null>(null);
 const selectedFile=React.useRef<api.SecureFile|null>(null);
 const uploaded=React.useRef<{fileId:string;phone:string}|null>(null);
 const [savedUpload,setSavedUpload]=React.useState<{name:string;fileId:string}|null>(null),[filesLoading,setFilesLoading]=React.useState(false);
 const flight=React.useRef(false),ownerSequence=React.useRef(0),previewSequence=React.useRef(0);
 const [filePreviewReady,setFilePreviewReady]=React.useState(false);
 const loadQuote=React.useCallback(async()=>{setQuote(null);const value=(await fetchServicePrices()).vault;if(!value?.available||!value.breakdown||value.breakdown.expressPaise!==4900)throw Error('The current Vault quote with ₹49 Express is unavailable. Nothing can be sent.');setQuote(value.breakdown);return value.breakdown;},[]);
 // Reconcile this browser's in-flight marker with what the SERVER recorded (the attempt answer on
 // the file row) and the WhatsApp delivery evidence, before deciding whether the marker still
 // blocks. Never clears the marker on a guess and never sends anything.
 const reconcileLocalPending=React.useCallback(async(file:api.SecureFile,request:number)=>{
   const since=parseLocalPending(sessionStorage.getItem(sendKey(file.fileId)));
   setPendingSince(since);setPayBlocked(since!==null);setLastRequest(lastRequestSummary(file));
   let nativePay:api.VaultMessageDeliveryEvidence|null=null;
   try{const log=await api.readVaultMessageDeliveryLog(file.fileId);if(log.ok)nativePay=log.data.evidence.nativePay||null;}catch{/* evidence is advisory */}
   if(request!==previewSequence.current)return;
   setLastRequest(lastRequestSummary(file,nativePay));
   if(since!==null&&serverAnsweredSince(file,since)){
     // The server answered the request this browser started: the marker is no longer needed.
     sessionStorage.removeItem(sendKey(file.fileId));setPendingSince(null);setPayBlocked(false);
   }
 },[]);
 const chooseFile=React.useCallback(async(file:api.SecureFile)=>{if(flight.current)return;setPaymentFileId(current=>current===file.fileId?current:null);setLocal(null);selectedFile.current=file;setSelected(file);setFilePreviewReady(false);const request=++previewSequence.current;void reconcileLocalPending(file,request);onPreview(null);const seq=ownerSequence.current;try{const url=await api.getVaultStaffDownloadUrl(file.fileId);if(seq!==ownerSequence.current||request!==previewSequence.current)return;if(!url)throw Error();onPreview({src:url,label:file.originalFilename+' · verified private file',type:file.contentType,onReady:()=>{if(seq===ownerSequence.current&&request===previewSequence.current)setFilePreviewReady(true);}});
   // Readiness is the authorized private link being obtained, NOT the inline preview painting.
   // The staff preview is a convenience and the backend re-verifies owner/storage/price/template
   // on send; gating the send button on the PDF canvas rendering left a verified file unsendable
   // whenever the in-browser pdf.js render was flaky. The onReady callback above still fires for
   // the painted case; this makes the obtained link sufficient on its own.
   if(seq===ownerSequence.current&&request===previewSequence.current)setFilePreviewReady(true);}catch{if(seq===ownerSequence.current)setNotice('Private file preview unavailable. Refresh the saved file before sending.');}},[onPreview,reconcileLocalPending]);
 React.useEffect(()=>scheduleRequest( () => {void loadQuote().catch(e=>setNotice(e.message));try{const p=JSON.parse(sessionStorage.getItem(UPLOAD_KEY)||'null');if(p){setUploadBlocked(true);setPending(p.fileId||'');setNotice('An earlier upload needs checking in Log. Confirm its known file ID below; do not start a duplicate upload.');}}catch{setUploadBlocked(true);setNotice('The previous upload state could not be read. Inspect Log before another upload.');}} ),[loadQuote]);
 React.useEffect(()=>scheduleRequest( () => { const ownerSequenceRef = ownerSequence;const seq=++ownerSequenceRef.current;setFiles([]);selectedFile.current=null;setSelected(null);setLocal(null);setPayBlocked(false);setPendingSince(null);setLastRequest('');setFilePreviewReady(false);previewSequence.current++;onPreview(null);setFilesLoading(!!customer);if(!customer)return;void api.listSecureFiles(customer.phone).then(r=>{if(seq!==ownerSequenceRef.current)return;if(!r.ok)throw Error(r.failure.message);setFiles(r.data.files);const recent=uploaded.current?.phone===customer.phone?r.data.files.find(file=>file.fileId===uploaded.current?.fileId):null;if(recent){uploaded.current=null;void chooseFile(recent);}if(r.data.truncated)setNotice('Listing is partial. Refine the customer or inspect Log.');}).catch(()=>{if(seq===ownerSequenceRef.current)setNotice('Saved files could not be loaded. Reload before taking action.');}).finally(()=>{if(seq===ownerSequenceRef.current)setFilesLoading(false);});return()=>{ownerSequenceRef.current++;};} ),[customer,revision,refresh,onPreview,chooseFile]);
 React.useEffect(()=>scheduleRequest( () => {if(!visible){previewSequence.current++;setFilePreviewReady(false);return;}if(local){const url=URL.createObjectURL(local);onPreview({src:url,label:local.name+' · local preview · not uploaded',type:local.type});return()=>{URL.revokeObjectURL(url);};}if(selectedFile.current){void chooseFile(selectedFile.current);}else onPreview(null);} ),[local,visible,onPreview,chooseFile]);
 // Refresh only the accepted request's file. No send or entitlement mutation occurs here.
 React.useEffect(()=>{
   if(!visible||!customer||!paymentFileId)return;
   let active=true,timer:ReturnType<typeof setTimeout>|undefined,reads=0;
   const check=async()=>{
     if(!active)return;
     if(flight.current){timer=setTimeout(()=>void check(),5000);return;}
     try{
       const result=await api.listSecureFiles(customer.phone);
       if(!active)return;
       if(result.ok){
         const current=result.data.files.find(file=>file.fileId===paymentFileId);
         setFiles(result.data.files);
         if(current){
           setSelected(previous=>previous?.fileId===current.fileId?current:previous);
         }
       }
     }catch{/* A failed status read never changes payment or retry eligibility. */}
     if(active&&++reads<120)timer=setTimeout(()=>void check(),5000);
   };
   void check();
   return()=>{active=false;if(timer)clearTimeout(timer);};
 },[visible,customer,paymentFileId,revision,refresh]);
 const paymentNotice=paymentFileId?vaultPaymentStatusMessage(files.find(file=>file.fileId===paymentFileId)):'';
 const visibleNotice=notice||paymentNotice;
 const chooseCustomer=(value:api.Contact|null)=>{if(!flight.current){setPaymentFileId(null);setNotice('');setCustomer(value);setSavedUpload(null);uploaded.current=null;}};

 const recoverUpload=async()=>{if(!pending||flight.current)return;flight.current=true;setBusy(true);try{const result=await api.confirmVaultFileUpload(pending);if(!result.ok||result.data.status!=='active')throw Error('The uploaded bytes are not verified. Inspect this file in Log; no payment is enabled.');sessionStorage.removeItem(UPLOAD_KEY);setPending('');setUploadBlocked(false);setNotice('Existing upload verified. Select its saved customer and file.');setRefresh(n=>n+1);onChanged();}catch(e){setNotice(e instanceof Error?e.message:'Upload confirmation unavailable.');}finally{flight.current=false;setBusy(false);}};
 const upload=async()=>{if(flight.current||!customer||!local||uploadBlocked)return;const owner=customer,file=local;const seq=ownerSequence.current;flight.current=true;setBusy(true);try{
   if(!await confirm({title:'Upload this private file?',message:`${file.name} · ${file.size.toLocaleString('en-IN')} bytes. Owner: ${owner.name} · ${owner.phone}. Upload verifies storage; it does not send a message or request payment.`,confirmText:'Upload & verify'}))return;
   sessionStorage.setItem(UPLOAD_KEY,JSON.stringify({fileId:null}));setUploadBlocked(true);
   const ticket=await startVaultUpload({name:owner.name,mobile:owner.phone,originalFilename:file.name,contentType:file.type,sizeBytes:file.size});setPending(ticket.fileId);sessionStorage.setItem(UPLOAD_KEY,JSON.stringify({fileId:ticket.fileId}));
   const sent=await api.uploadVaultFileBytes(ticket.uploadUrl,file,ticket.contentType);if(!sent)throw Error('Upload response is uncertain. Confirm the known file below before starting another upload.');
   const checked=await api.confirmVaultFileUpload(ticket.fileId);if(!checked.ok||checked.data.status!=='active')throw Error('File verification is pending. Use Confirm existing upload below.');
   sessionStorage.removeItem(UPLOAD_KEY);setPending('');setUploadBlocked(false);setNotice('Private file saved in Vault and verified. Review the selected file before requesting payment.');if(seq===ownerSequence.current){uploaded.current={fileId:ticket.fileId,phone:owner.phone};setSavedUpload({name:file.name,fileId:ticket.fileId});setLocal(null);setRefresh(n=>n+1);}onChanged();
 }catch(e){if(e instanceof VaultUploadRefused){sessionStorage.removeItem(UPLOAD_KEY);setPending('');setUploadBlocked(false);}setNotice(e instanceof Error?e.message:'Upload outcome is uncertain. Inspect Log before trying again.');}finally{flight.current=false;setBusy(false);}};
 const payment=async()=>{if(flight.current||!selected||!customer||!quote||payBlocked)return;const file=selected,owner=customer;flight.current=true;setBusy(true);try{
   const fresh=await loadQuote();if(fresh.totalPayablePaise!==quote.totalPayablePaise){setNotice('The quote changed. Review the new amount before sending.');return;}
   const review=vaultDeliveryReview(owner);if(!review.ok)throw Error(review.message);
   const current=await api.listSecureFiles(owner.phone);const verified=current.ok?current.data.files.find(row=>row.fileId===file.fileId):null;if(!canRequestVaultPayment(verified))throw Error(vaultPaymentBlockMessage(vaultPaymentBlock(verified))||'This exact file is no longer eligible for a new payment request. Refresh and inspect Log.');
   if(!await confirm(vaultDeliveryReviewPrompt({ownerName:owner.name,ownerPhone:owner.phone,fileName:file.originalFilename||file.displayName||'Vault file',totalText:money(fresh.totalPayablePaise),addressText:review.addressText})))return;
   const startedAt=Date.now();sessionStorage.setItem(sendKey(file.fileId),localPendingValue(startedAt));setPendingSince(startedAt);setPayBlocked(true);const r=await api.requestSecureFilePayment(file.fileId,undefined,fresh.totalPayablePaise,review.confirmation);
   // NO_RESPONSE = no server answer reached this browser; keep the marker until Log or the next
   // reconcile shows the server's recorded answer. Any real server answer clears it.
   if(r.outcome!=='NO_RESPONSE'){sessionStorage.removeItem(sendKey(file.fileId));setPendingSince(null);setPayBlocked(false);}if(r.outcome==='VAULT_QUOTE_CHANGED')setQuote(null);
   if(r.ok&&r.outcome==='PAYMENT_REQUEST_SENT'){setPaymentFileId(file.fileId);setNotice('');}else{setPaymentFileId(null);setNotice(`${r.ok?'Server response':'Not confirmed'}: ${r.outcome} · ${r.message} Check Log before another action.`);}setRefresh(n=>n+1);onChanged();
 }catch(e){setNotice(e instanceof Error?e.message:'Payment outcome is uncertain. Inspect Log before another action.');}finally{flight.current=false;setBusy(false);}};
 const previewIssuedInvoice=async()=>{
   const file=selected;if(!file||flight.current)return;flight.current=true;setBusy(true);
   try{
     const evidence=await api.readVaultMessageDeliveryLog(file.fileId);
     if(!evidence.ok||!evidence.data.verifiedInvoice)throw Error('No verified issued invoice is linked to this file yet. Payment has to be captured first.');
     const id=evidence.data.verifiedInvoice.invoiceId,inv=await collectInvoice(id);
     if(selectedFile.current?.fileId!==file.fileId||inv.invoiceId!==id)throw Error('Invoice verification changed. Refresh this file.');
     const asset=latestInvoiceImage(inv);
     if(!asset?.url||!/^https:\/\//.test(asset.url))throw Error('The saved paid invoice image is not available yet.');
     onPreview({src:asset.url,type:'invoice',label:inv.invoiceNumber+' · issued saved image version '+(asset.version||1)});
     setNotice('Verified issued invoice shown in the preview panel. This is the saved paid version.');
   }catch(e){setNotice(e instanceof Error?e.message:'Issued invoice unavailable. Inspect Vault Log for payment evidence.');}
   finally{flight.current=false;setBusy(false);}
 };
 const block=vaultPaymentBlock(selected,payBlocked);
 const payable=block==='';
 const deliveryReady=!!customer&&addressComplete(addressFieldsFromContact(customer))&&Number.isSafeInteger(Number(customer.checkoutAddressUpdatedAt))&&Number(customer.checkoutAddressUpdatedAt)>0;
 const canPay=payable&&filePreviewReady&&deliveryReady;
 return <div className={s.stack}><div style={busy?{pointerEvents:'none',opacity:.7}:undefined}><PaymentCustomerPicker customer={customer} onSelect={chooseCustomer} requireAddress/></div>
 <section className={s.card}><span className={s.eyebrow}>2 · PRIVATE FILE</span><h2>Upload for this customer</h2><p>{customer?`Files are saved privately in Vault for ${customer.name} · ${customer.phone}.`:'Select a customer first, then choose a file to save in their Vault.'} Uploading does not send a message or request payment.</p>{savedUpload&&<div role="status" className={s.summary}><strong>Saved in Vault · upload verified</strong><p>{savedUpload.name} · {customer?.name}</p><p>Find this file below under Saved in Vault, or in Log for this customer.</p><code>{savedUpload.fileId}</code></div>}
 <label data-public-integrated-field=""><span>PDF, JPEG or PNG</span><input data-public-ui="" data-public-file-field="" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={!customer||busy||uploadBlocked} onChange={e=>{const file=e.target.files?.[0]||null;selectedFile.current=null;setSelected(null);if(file&&(!['application/pdf','image/jpeg','image/png'].includes(file.type)||file.size<=0||file.size>(file.type==='application/pdf'?100:5)*1024*1024)){setNotice('Choose a non-empty PDF up to 100 MB, or JPEG/PNG up to 5 MB.');setLocal(null);return;}setLocal(file);}}/></label>
 {local&&<p>{local.name} · {(local.size/1024).toFixed(1)} KB · local preview</p>}<div className={s.actions}><Button variant="primary" size="sm" glyph={ false } className={s.primary} disabled={!customer||!local||busy||uploadBlocked} onClick={()=>void upload()}>{busy?'Checking…':'Upload & verify private file'}</Button><Button variant="secondary" size="sm" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Reload saved files</Button></div>
 {uploadBlocked&&<div className={s.notice}><p>Previous upload requires verification{pending?` · ${pending}`:'. Registration result is unknown; inspect Log before another upload.'}</p>{pending&&<Button variant="secondary" size="sm" disabled={busy} onClick={()=>void recoverUpload()}>Confirm existing upload</Button>}</div>}
 {customer&&<div className={s.files}><h3>Saved in Vault for {customer.name}</h3><p>{filesLoading?'Loading saved files…':`${files.length} saved file${files.length===1?'':'s'} loaded for this customer.`} Select a file here to preview it and review its payment.</p>{!filesLoading&&files.length===0&&<p>No saved files were returned. Choose a file above, then use Upload &amp; verify private file.</p>}{files.map(file=><article className={s.file} data-selected={selected?.fileId===file.fileId} key={file.fileId}><strong>{file.originalFilename||file.displayName}</strong><span className={s.meta}>Saved: {when(file.createdAt)} · File record: {file.status} · Access: {accessLabel(file.accessState)}</span><code>{file.fileId}</code><div className={s.actions}><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void chooseFile(file)}>{selected?.fileId===file.fileId?'Refresh file preview':'Select & preview file'}</Button></div></article>)}</div>}</section>
 <section className={s.card}><span className={s.eyebrow}>3 · REVIEW & SEND</span><h2>Vault payment / invoice preview</h2><p><strong>Before capture: payment quotation only — not an issued GST invoice.</strong> A numbered invoice and saved invoice image are generated only after a verified payment. No invoice exists for a refused payment request.</p>{quote?<Breakdown quote={quote}/>:<p>Live pricing unavailable. Payment is disabled.</p>}<p>Vault is always physical goods. A complete, valid delivery address is mandatory; staff must confirm the current saved address with the customer before sending. Express is always ₹49. The server owns all amounts.</p>{customer&&<div className={s.summary}><strong>Delivery address to confirm</strong><p>{formatAddress(addressFieldsFromContact(customer))||'No saved delivery address'}</p></div>}{selected&&<div className={s.summary}><strong>{selected.originalFilename}</strong><p>{customer?.name} · {customer?.phone} · {accessLabel(selected.accessState)}</p></div>}
 <div className={s.actions}><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void loadQuote().catch(e=>setNotice(e.message))}>Refresh live quote</Button><Button variant="primary" size="sm" glyph={ false } className={s.primary} disabled={busy||!canPay||!quote} onClick={()=>void payment()}>Review & send payment template</Button>{selected&&<Button variant="secondary" size="sm" disabled={busy} onClick={()=>void previewIssuedInvoice()}>Preview issued invoice (if paid)</Button>}</div>{selected&&lastRequest&&<p>{lastRequest}</p>}{selected&&!canPay&&<p>{!payable?vaultPaymentBlockMessage(block,pendingSince):!deliveryReady?'Physical-goods payment requires a complete, saved, current delivery address. Use Edit customer to confirm and save it.':'Waiting for the selected file preview. If it fails, refresh the file preview before reviewing payment.'}</p>}</section>{visibleNotice&&<div role="status" className={s.notice}>{visibleNotice}</div>}</div>;
}
function VaultLog({revision,onPreview,onChanged}:{revision:number;onPreview:(p:Preview|null)=>void;onChanged:()=>void}){
 const confirm=useConfirm();const [rows,setRows]=React.useState<api.SecureFileLog[]>([]),[selected,setSelected]=React.useState<api.SecureFileLog|null>(null),[customer,setCustomer]=React.useState<api.Contact|null>(null),[history,setHistory]=React.useState(false),[refresh,setRefresh]=React.useState(0),[notice,setNotice]=React.useState(''),[busy,setBusy]=React.useState(false),[delivery,setDelivery]=React.useState<api.VaultMessageDeliveryLog|null>(null),[invoice,setInvoice]=React.useState<api.Invoice|null>(null),[order,setOrder]=React.useState<api.Order|null>(null);
 const flight=React.useRef(false),sequence=React.useRef(0);
 React.useEffect(()=>scheduleRequest( () => { const sequenceRef = sequence;let active=true;setRows([]);setSelected(null);setDelivery(null);setInvoice(null);setOrder(null);onPreview(null);void(history?api.listSecureFileLogs(customer?.phone):api.listSecureFiles(customer?.phone)).then(r=>{if(!active)return;if(!r.ok)throw Error(r.failure.message);setRows('logs'in r.data?r.data.logs:r.data.files);setNotice(r.data.truncated?'Partial listing. Select a customer to narrow the results.':'');}).catch(()=>{if(active)setNotice('Vault Log could not be loaded. No payment or delivery is assumed.');});return()=>{active=false;sequenceRef.current++;};} ),[customer,history,refresh,revision,onPreview]);
 const inspect=async(file:api.SecureFileLog)=>{const seq=++sequence.current;setSelected(file);setDelivery(null);setInvoice(null);setOrder(null);onPreview(null);try{const r=await api.readVaultMessageDeliveryLog(file.fileId);if(seq!==sequence.current)return;if(!r.ok)throw Error();setDelivery(r.data);if(r.data.verifiedInvoice){const inv=await collectInvoice(r.data.verifiedInvoice.invoiceId);if(seq!==sequence.current)return;if(inv.invoiceId!==r.data.verifiedInvoice.invoiceId)throw Error();setInvoice(inv);const internal=inv.internalOrderId||(/^[a-f0-9-]{36}$/i.test(inv.orderId||'')?inv.orderId:'');if(internal){const linked=await api.getOrder(internal);if(seq===sequence.current&&linked?.invoiceId===inv.invoiceId&&(!inv.orderNumber||linked.orderNumber===inv.orderNumber))setOrder(linked);}}}catch{if(seq===sequence.current)setNotice('Payment/receipt evidence is unavailable. Refresh this record; no invoice or order link is guessed.');}};
 const filePreview=async()=>{if(!selected)return;const seq=sequence.current;try{const url=await api.getVaultStaffDownloadUrl(selected.fileId);if(seq!==sequence.current)return;if(!url)throw Error();onPreview({src:url,type:selected.contentType,label:selected.originalFilename+' · saved private file'});}catch{setNotice('A fresh private-file link could not be obtained.');}};
 const receipt=async(download=false)=>{if(!invoice||flight.current)return;const id=invoice.invoiceId,seq=sequence.current;flight.current=true;setBusy(true);try{const inv=await collectInvoice(id),asset=latestInvoiceImage(inv);if(!asset?.url||!/^https:\/\//.test(asset.url))throw Error();if(!download){if(seq===sequence.current)onPreview({src:asset.url,type:'invoice',label:inv.invoiceNumber+' · saved image version '+(asset.version||1)});return;}const r=await fetch(asset.url,{cache:'no-store'});if(!r.ok)throw Error();const blob=await r.blob(),bytes=new Uint8Array(await blob.slice(0,8).arrayBuffer());if(bytes.join(',')!=='137,80,78,71,13,10,26,10')throw Error();const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=inv.invoiceNumber.replaceAll('/','-')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setNotice('Saved PNG unavailable. Refresh its private link; the issued image was not regenerated.');}finally{flight.current=false;setBusy(false);}};
 const resend=async()=>{if(!selected||flight.current||history)return;const file=selected;flight.current=true;setBusy(true);try{const live=await api.listSecureFiles(customer?.phone),current=live.ok?live.data.files.find(f=>f.fileId===file.fileId):null;if(!current||!['READY','OPEN'].includes(current.accessState||''))throw Error('Paid access is not currently eligible. No link was sent.');if(current.accessResendRequestId&&current.accessResendState!=='ACCEPTED')throw Error('The previous access send is unresolved. Inspect provider evidence before another request.');
   if(!await confirm({title:'Resend approved Access Vault?',message:`${current.originalFilename}. Saved owner: ${current.ownerName||'Verified owner'} · ${current.ownerPhoneMasked||'number hidden'}. The backend rechecks the saved owner and paid entitlement. This does not create another payment or extend an open window.`,confirmText:'Resend approved access template'}))return;
   let requestId=sessionStorage.getItem(accessKey(file.fileId));if(!requestId){requestId=crypto.randomUUID();sessionStorage.setItem(accessKey(file.fileId),requestId);}const r=await api.sendSecureFileAccess(file.fileId,requestId,current.accessResendRequestId||'');if(r.ok&&r.status===200)sessionStorage.removeItem(accessKey(file.fileId));setNotice(`${r.outcome} · ${r.message} A timeout is not permission to create another send.`);onChanged();
 }catch(e){setNotice(e instanceof Error?e.message:'Access send is unconfirmed. Check provider evidence; do not retry blindly.');}finally{flight.current=false;setBusy(false);}};
 const stages: [keyof api.VaultMessageDeliveryLog['evidence'],string][]=[['nativePay','Review & Pay'],['processing','Payment Processing'],['completed','Payment Completed'],['invoice','Paid invoice image'],['autoAccess','Automatic Access Vault'],['access','Manual access resend']];
 return <div className={s.stack}><PaymentCustomerPicker customer={customer} onSelect={setCustomer}/><section className={s.card}><div className={s.inline}><h2>File, payment & access Log</h2><Button variant="secondary" size="sm" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Refresh Log</Button><label><Checkbox checked={history} disabled={busy} onChange={e=>setHistory(e.target.checked)}/>Include retained history</label></div><p>{rows.length} loaded records. Payment, template delivery and customer access are separate states.</p><div className={s.files}>{rows.map(file=><article key={file.fileId} data-selected={selected?.fileId===file.fileId} className={s.file}><strong>{file.originalFilename||file.displayName}</strong><p>{file.ownerName} · {file.ownerPhoneMasked} · {file.status}</p><code>{file.fileId}</code><p>Access: {accessLabel(file.accessState)} · Downloads: {file.downloadCount} · Created: {when(file.createdAt)}</p><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void inspect(file)}>Inspect file & payment</Button></article>)}</div></section>
 {selected&&<section className={s.card}><h2>{selected.originalFilename||selected.displayName}</h2><p>Payment: {invoice?invoice.paymentStatus:selected.vaultPaymentStatus||'Not verified'} · Access: {selected.accessState||'Not verified'}</p><p>Window ends: {when(selected.accessWindowEndsAt)}. A paid file with missing receipt or delivery evidence must be reconciled; never request payment again.</p><div className={s.actions}><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void filePreview()}>Preview saved private file</Button>{invoice&&<><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void receipt()}>View saved invoice</Button><Button variant="secondary" size="sm" disabled={busy} onClick={()=>void receipt(true)}>Download invoice PNG</Button></>}{order&&<Link className={s.action} href={'/ws/operations/commerce?view=orders&search='+encodeURIComponent(order.orderNumber||'')}>Open order {order.orderNumber} ↗</Link>}{!history&&['READY','OPEN'].includes(selected.accessState||'')&&<Button variant="secondary" size="sm" disabled={busy||!!(selected.accessResendRequestId&&selected.accessResendState!=='ACCEPTED')} onClick={()=>void resend()}>Resend approved access link</Button>}</div>
 {delivery&&<><h3 style={{marginTop:20}}>Verified message evidence</h3><Table<{ key: string; label: string; evidence: any; gap: number | null }> ariaLabel="Verified message evidence" keyField="key" data={stages.map(([key,label],i)=>{const evidence=delivery.evidence[key],previous=i?delivery.evidence[stages[i-1][0]]:null;const gap=evidence?.observedAt&&previous?.observedAt?evidence.observedAt-previous.observedAt:null;return {key,label,evidence,gap};})} columns={[
    {key:'label',header:'Stage'},
    {key:'status',header:'Provider status',render:r=>`${r.evidence?.status||'NOT_TRACKED'}${r.evidence?.source==='SEND_LOG'?' · acceptance evidence':''}`},
    {key:'observedAt',header:'Observed (IST)',render:r=>when(r.evidence?.observedAt)},
    {key:'gap',header:'Observed gap',render:r=>r.gap===null||r.gap<0?'Not measurable':`${r.gap} seconds`},
  ]} /><p>Observed gaps compare recorded event times; they are not configured delays or proof of fulfilment. Missing provider evidence stays unverified.</p><p>Invoice: {invoice?.invoiceNumber||'No verified paid invoice linked'} · Order: {order?.orderNumber||'No verified order link available'}</p></>}</section>}{notice&&<div role="status" className={s.notice}>{notice}</div>}</div>;
}
function VaultControl(){
 const [sender,setSender]=React.useState('Checking live sender…');React.useEffect(()=>{let active=true;void api.getThroughput('1016149501586345').then(v=>{if(active)setSender(v.status?`${v.verifiedName} · ${v.displayPhoneNumber} · ${v.status} · ${v.qualityRating}`:'Live sender unavailable.');}).catch(()=>{if(active)setSender('Live sender unavailable.');});return()=>{active=false;};},[]);
 return <div className={s.stack}><section className={s.card}><h2>Sender, prices & backend controls</h2><p>WECARE.DIGITAL · +91 93309 94400 · phone ID 1016149501586345</p><p>{sender}</p><p>All paid customer items include ₹49 Express once per checkout. Existing issued invoices keep their saved amounts and image.</p><p>Vault payment is classified as physical goods and includes the saved customer delivery address. Outbound transactions use approved templates only. Vault delivers an owner-bound Access Vault URL after verified payment; it has no customer Meta Flow for uploading the staff file.</p><Table<{ action: string; api: string; storage: string }> ariaLabel="Vault backend controls" keyField="action" data={[
 ['Saved customer','GET /contacts · searchContactsResult / listContactsResult','ContactsTable; server verifies canonical customer identity'],
 ['Register private file','POST /secure-files/upload-init · _upload_init','SecureFilesTable; server assigns file ID and owner; private S3 upload ticket'],
 ['Upload & verify','Create-only S3 PUT; POST /secure-files/{id}/confirm · _upload_confirm','Private object; HEAD size/content verification; pending → active'],
 ['Staff preview','GET /secure-files/{id}/staff-download · _admin_staff_download','Fresh private signed link; customer window is not redeemed'],
 ['Live quote','GET /ecommerce/service-prices · service_pricing_native.resolve_all / unified_pricing','ProductsTable GST-exclusive base; fixed Vault Express policy; integer paise'],
 ['Payment request','POST /secure-files/{id}/request-payment · _admin_request_payment → catalog_service_checkout','Exact file + owner + expectedTotalPaise; PaymentAttemptsTable; approved native template'],
 ['Payment completion','Razorpay webhook / service_requests / finalization','PaymentsTable; OrderTable; InvoicesTable; paid file grant and entitlement'],
 ['Paid invoice preview / PNG','GET /invoices/{verifiedInvoiceId} · get_invoice','InvoiceAssetsTable; saved version and fresh signed URL'],
 ['Delivery evidence / invoice link','GET /secure-files/{id}/message-log · _verified_vault_payment_evidence','DownloadGrantsTable exact paid entitlement/grant/reference; InvoicesTable; InvoiceDeliveryLogTable; WhatsAppOutboundTable'],
 ['Access link resend','POST /secure-files/{id}/send-access · _admin_send_access / send_vault_link','SecureFilesTable request identity/CAS; owner + paid entitlement; keyed outbound send; no extra payment'],
 ['Access timing','Settings API removed; value is no longer readable or writable from the workspace','SystemConfigTable · id=vault_delivery_timing_v1; 0–5 seconds; 4-second fallback only when absent'],
 ['Customer download','GET /secure-files/{id}/download · verified customer identity','Exact paid file entitlement and private object; expired/unverified access refused'],
 ].map(([action,api,storage])=>({action,api,storage}))} columns={[{key:'action',header:'Action'},{key:'api',header:'API / function'},{key:'storage',header:'Storage / authority'}]} /><p>Physical tables use the stack-wecare-digital- prefix. Control displays configuration; Log displays observed message evidence. Processing → Completed spacing is 1 second. No fixed payment completion time is promised.</p></section><VaultDeliveryTiming/><PaymentFramework section="vault"/></div>;
}
