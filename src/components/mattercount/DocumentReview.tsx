import React from 'react';
import {documentDraft} from '../../lib/mattercount/estimateHandoff';
import type {EstimateForm} from '../../lib/mattercount/factorEstimate';
import {useMatterCountConfirm} from './useMatterCountConfirm';
import type {PDFDocumentLoadingTask} from 'pdfjs-dist';
import {createLocalOcr} from '../../lib/mattercount/localOcr';
import type {OcrLanguage} from '../../lib/mattercount/localOcr';
import Select from '../ui/Select';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import GlTable from '../greenLedger/GlTable';
import {fileSha256} from '../../lib/mattercount/caseModel';
import {documentCandidates,DOCUMENT_MAX_BYTES,DOCUMENT_MAX_PAGES,DOCUMENT_MAX_TEXT} from '../../lib/mattercount/documentCandidates';
import type {QuantityCandidate} from '../../lib/mattercount/documentCandidates';
import {labelledFields,activityHint} from '../../lib/mattercount/invoiceFields';
import type {DocumentField} from '../../lib/mattercount/invoiceFields';

export default function DocumentReview({onEstimateActivity}:{onEstimateActivity?:(f:EstimateForm)=>void}={}){
 const [confirm,dialog]=useMatterCountConfirm();
 const [busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState(''),[file,setFile]=React.useState<{name:string;hash:string;pages:number}|null>(null),[rows,setRows]=React.useState<QuantityCandidate[]>([]),[fields,setFields]=React.useState<DocumentField[]>([]);
 const [scan,setScan]=React.useState(false),[language,setLanguage]=React.useState<OcrLanguage>('eng');
 const epoch=React.useRef(0),task=React.useRef<PDFDocumentLoadingTask|null>(null),ocr=React.useRef<ReturnType<typeof createLocalOcr>|null>(null);
 const clear=()=>{epoch.current++;ocr.current?.close();ocr.current=null;const t=task.current;task.current=null;if(t)void t.destroy().catch(()=>{});setBusy(false);setFile(null);setRows([]);setFields([]);setNotice('');};
 React.useEffect(()=>()=>{epoch.current++;ocr.current?.close();if(task.current)void task.current.destroy().catch(()=>{});},[]);
 const read=async(e:React.ChangeEvent<HTMLInputElement>)=>{
  const f=e.target.files?.[0];e.target.value='';if(!f)return;clear();const ticket=epoch.current,scanRequested=scan,scanLanguage=language;
  if(f.size<5||f.size>DOCUMENT_MAX_BYTES){setNotice('Choose a PDF up to 1 MB.');return;}
  setBusy(true);setNotice('Reading text in this browser…');
  const timer=window.setTimeout(()=>{if(ticket===epoch.current){clear();setNotice('The document took too long to read. Try a smaller text PDF or enter the activity manually.');}},scanRequested?120000:15000);
  try{
   const bytes=new Uint8Array(await f.arrayBuffer());if(ticket!==epoch.current)return;
   if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('The file is not a PDF.');
   const hash=await fileSha256(f),pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');if(ticket!==epoch.current)return;
   const assets='/vendor/pdfjs/'+pdf.version+'/';pdf.GlobalWorkerOptions.workerSrc=assets+'pdf.worker.min.mjs';
   const loading=pdf.getDocument({data:bytes,disableRange:true,disableStream:true,enableXfa:false,disableWorkerRendering:true,cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',wasmUrl:assets+'wasm/'});
   task.current=loading;const doc=await loading.promise;if(ticket!==epoch.current)return;
   const pages:string[]=[];let remaining=DOCUMENT_MAX_TEXT,scanned=0,scanFailed=false;
   for(let n=1;n<=Math.min(doc.numPages,DOCUMENT_MAX_PAGES)&&remaining>0;n++){
    const page=await doc.getPage(n);if(ticket!==epoch.current)return;const content=await page.getTextContent();if(ticket!==epoch.current)return;
    const parts:string[]=[];for(const item of content.items){if('str' in item){const s=item.str.slice(0,remaining);parts.push(s);remaining-=s.length+1;if(remaining<=0)break;}}
    let extracted=parts.join(' ');
    if(scanRequested&&n<=2&&remaining>0&&documentCandidates([extracted]).length===0){
     try{
      setNotice('Recognising quantities on page '+n+' locally...');
      const size=page.getViewport({scale:1}),scale=Math.min(2.5,2200/Math.max(size.width,size.height),Math.sqrt(3000000/(size.width*size.height)));
      if(!Number.isFinite(scale)||scale<=0)throw Error('Invalid page size.');
      const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(viewport.width));canvas.height=Math.max(1,Math.floor(viewport.height));
      try{
       await page.render({canvas,viewport,annotationMode:0}).promise;if(ticket!==epoch.current)return;
       ocr.current??=createLocalOcr(scanLanguage);
       const recognised=await ocr.current.recognize(canvas);if(ticket!==epoch.current)return;
       const sample=recognised.slice(0,remaining);remaining-=sample.length;extracted+=' '+sample;scanned++;
      }finally{canvas.width=1;canvas.height=1;}
     }catch{if(ticket!==epoch.current)return;scanFailed=true;ocr.current?.close();ocr.current=null;}
    }
    pages.push(extracted);page.cleanup();
   }
   if(ticket!==epoch.current)return;
   const candidates=documentCandidates(pages);setRows(candidates);setFields(labelledFields(pages));setFile({name:f.name.slice(0,200),hash,pages:pages.length});
   setNotice((candidates.length?'Review the original PDF before manually using a candidate. No field was filled or confirmed.':'No supported quantity text found. Enter the activity manually.')+(scanned?' Local OCR attempted on '+scanned+' page(s).':'')+(scanFailed?' Local OCR could not complete; text candidates, if any, are retained.':''));
  }catch{if(ticket===epoch.current)setNotice('The PDF could not be read. Password-protected, damaged or scanned files may require manual entry.');}
  finally{window.clearTimeout(timer);if(ticket===epoch.current){ocr.current?.close();ocr.current=null;const t=task.current;task.current=null;if(t)void t.destroy().catch(()=>{});setBusy(false);}}
 };
 return <section className="gl-section gl-no-print" aria-label="Local document quantity review">{dialog}<h2>Review quantities in a PDF</h2><p className="gl-hint">Choose your own trusted PDF (up to 1 MB). Only the first ten pages and a bounded text sample are read in this browser. Optional English, Hindi or Bengali OCR attempts the first two pages without supported quantities. Numbers written using Devanagari or Bengali digits are accepted for supported units. No document bytes are uploaded here. These are raw text candidates, not verified meter readings, consumption or emissions. Private storage and malware scanning are separate.</p>
 <div className="gl-field"><label><Checkbox checked={scan} disabled={busy} onChange={e=>setScan(e.target.checked)}/> Recognise scanned text (first two pages, may take longer)</label></div>
 {scan&&<div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-doc-language">Recognition languages</label><Select id="mc-doc-language" ariaLabel="Recognition languages" className="gl-input" menuClassName="public-checkout-select" disabled={busy} value={language} options={[{value:'eng',label:'English'},{value:'eng+hin',label:'English and Hindi'},{value:'eng+ben',label:'English and Bengali'}]} onChange={v=>setLanguage(v as OcrLanguage)}/></div></div>}
 <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-doc-review">Choose an electricity, fuel, water or supplier document</label><input id="mc-doc-review" className="gl-file" type="file" accept="application/pdf,.pdf" data-public-file-field="" disabled={busy} onChange={e=>void read(e)}/></div></div>
 <Button variant="secondary" onClick={clear}>Clear document review</Button>{notice&&<p role="status">{notice}</p>}
 {file&&<><p className="gl-hint">{file.name} · {file.pages} page(s) read · SHA-256: <span style={{overflowWrap:'anywhere'}}>{file.hash}</span></p>{fields.length>0&&<GlTable label="Labelled invoice fields" data={fields} columns={[{header:'Page',rowHeader:true,render:f=>String(f.page)},{header:'Field',render:f=>f.kind.replace(/_/g,' ')},{header:'Candidate',render:f=>f.value},{header:'Original text',render:f=>f.passage}]}/>}<GlTable label="Raw document quantity candidates" columns={[{header:'Page',rowHeader:true,render:r=>String(r.page)},{header:'Raw quantity',render:r=>r.raw+' '+r.unit},{header:'Text near quantity',render:r=>r.passage},{header:'Possible activity',render:r=>activityHint(r)||'Check source'},...(onEstimateActivity?[{header:'Action',render:(r:QuantityCandidate)=><Button variant="secondary" onClick={async()=>{const ticket=epoch.current;try{const next=documentDraft(r,file.hash,fields);if(await confirm('Use this quantity and any unique labelled billing dates/reference as an activity draft? Compare all copied fields with the original and complete the missing details in Estimates.')&&ticket===epoch.current)onEstimateActivity(next);}catch(e){setNotice(e instanceof Error?e.message:'Enter this quantity manually.');}}}>Estimate quantity</Button>}]:[])]} data={rows}/></>}
 </section>;
}
