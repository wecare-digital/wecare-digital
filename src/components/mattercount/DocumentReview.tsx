import React from 'react';
import {documentDraft} from '../../lib/mattercount/estimateHandoff';
import type {EstimateForm} from '../../lib/mattercount/factorEstimate';
import {useMatterCountConfirm} from './useMatterCountConfirm';
import type {PDFDocumentLoadingTask} from 'pdfjs-dist';
import Button from '../ui/Button';
import GlTable from '../greenLedger/GlTable';
import {fileSha256} from '../../lib/mattercount/caseModel';
import {documentCandidates,DOCUMENT_MAX_BYTES,DOCUMENT_MAX_PAGES,DOCUMENT_MAX_TEXT} from '../../lib/mattercount/documentCandidates';
import type {QuantityCandidate} from '../../lib/mattercount/documentCandidates';

export default function DocumentReview({onEstimateActivity}:{onEstimateActivity?:(f:EstimateForm)=>void}={}){
 const [confirm,dialog]=useMatterCountConfirm();
 const [busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState(''),[file,setFile]=React.useState<{name:string;hash:string;pages:number}|null>(null),[rows,setRows]=React.useState<QuantityCandidate[]>([]);
 const epoch=React.useRef(0),task=React.useRef<PDFDocumentLoadingTask|null>(null);
 const clear=()=>{epoch.current++;const t=task.current;task.current=null;if(t)void t.destroy().catch(()=>{});setBusy(false);setFile(null);setRows([]);setNotice('');};
 React.useEffect(()=>()=>{epoch.current++;if(task.current)void task.current.destroy().catch(()=>{});},[]);
 const read=async(e:React.ChangeEvent<HTMLInputElement>)=>{
  const f=e.target.files?.[0];e.target.value='';if(!f)return;clear();const ticket=epoch.current;
  if(f.size<5||f.size>DOCUMENT_MAX_BYTES){setNotice('Choose a PDF up to 1 MB.');return;}
  setBusy(true);setNotice('Reading text in this browser…');
  const timer=window.setTimeout(()=>{if(ticket===epoch.current){clear();setNotice('The document took too long to read. Try a smaller text PDF or enter the activity manually.');}},15000);
  try{
   const bytes=new Uint8Array(await f.arrayBuffer());if(ticket!==epoch.current)return;
   if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('The file is not a PDF.');
   const hash=await fileSha256(f),pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');if(ticket!==epoch.current)return;
   const assets='/vendor/pdfjs/'+pdf.version+'/';pdf.GlobalWorkerOptions.workerSrc=assets+'pdf.worker.min.mjs';
   const loading=pdf.getDocument({data:bytes,disableRange:true,disableStream:true,enableXfa:false,disableWorkerRendering:true,cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',wasmUrl:assets+'wasm/'});
   task.current=loading;const doc=await loading.promise;if(ticket!==epoch.current)return;
   const pages:string[]=[];let remaining=DOCUMENT_MAX_TEXT;
   for(let n=1;n<=Math.min(doc.numPages,DOCUMENT_MAX_PAGES)&&remaining>0;n++){
    const page=await doc.getPage(n);if(ticket!==epoch.current)return;const content=await page.getTextContent();if(ticket!==epoch.current)return;
    const parts:string[]=[];for(const item of content.items){if('str' in item){const s=item.str.slice(0,remaining);parts.push(s);remaining-=s.length+1;if(remaining<=0)break;}}
    pages.push(parts.join(' '));page.cleanup();
   }
   if(ticket!==epoch.current)return;
   const candidates=documentCandidates(pages);setRows(candidates);setFile({name:f.name.slice(0,200),hash,pages:pages.length});
   setNotice(candidates.length?'Review the original PDF before manually using a candidate. No field was filled or confirmed.':'No supported quantity text found. Scanned pages and images need manual entry; OCR is not provided.');
  }catch{if(ticket===epoch.current)setNotice('The PDF could not be read. Password-protected, damaged or scanned files may require manual entry.');}
  finally{window.clearTimeout(timer);if(ticket===epoch.current){const t=task.current;task.current=null;if(t)void t.destroy().catch(()=>{});setBusy(false);}}
 };
 return <section className="gl-section gl-no-print" aria-label="Local document quantity review">{dialog}<h2>Review quantities in a PDF</h2><p className="gl-hint">Choose your own trusted text PDF (up to 1 MB). Only the first ten pages and a bounded text sample are read in this browser. No document bytes are uploaded here. These are raw text candidates, not verified meter readings, consumption or emissions. Private storage and malware scanning are separate.</p>
 <div className="gl-field"><label className="gl-label" htmlFor="mc-doc-review">Choose an electricity, fuel, water or supplier document</label><input id="mc-doc-review" className="gl-input" type="file" accept="application/pdf,.pdf" data-public-form-field="" disabled={busy} onChange={e=>void read(e)}/></div>
 <Button variant="secondary" onClick={clear}>Clear document review</Button>{notice&&<p role="status">{notice}</p>}
 {file&&<><p className="gl-hint">{file.name} · {file.pages} page(s) read · SHA-256: <span style={{overflowWrap:'anywhere'}}>{file.hash}</span></p><GlTable label="Raw document quantity candidates" columns={[{header:'Page',rowHeader:true,render:r=>String(r.page)},{header:'Raw quantity',render:r=>r.raw+' '+r.unit},{header:'Text near quantity',render:r=>r.passage},...(onEstimateActivity?[{header:'Action',render:(r:QuantityCandidate)=><Button variant="secondary" onClick={async()=>{const ticket=epoch.current;try{const next=documentDraft(r,file.hash);if(await confirm('Use this quantity from the original PDF as an activity draft? Confirm the reading and complete the period, geography and factor in Estimates.')&&ticket===epoch.current)onEstimateActivity(next);}catch(e){setNotice(e instanceof Error?e.message:'Enter this quantity manually.');}}}>Estimate quantity</Button>}]:[])]} data={rows}/></>}
 </section>;
}
