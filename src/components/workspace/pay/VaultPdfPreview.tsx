import { scheduleRequest } from '../../../lib/scheduleRequest';
import React from 'react';
import type {PDFDocumentProxy,PDFDocumentLoadingTask,RenderTask} from 'pdfjs-dist';
import {nativeVaultPdfRequired,loadNativeVaultPdf} from '../../../lib/vaultPreview';
import Button from '../../ui/Button';

/** Render privately in this browser; never forward a document to a viewer service. */
export default function VaultPdfPreview({src,onRendered}:{src:string;onRendered?:()=>void}){
 const canvas=React.useRef<HTMLCanvasElement>(null);
 const [native,setNative]=React.useState(false),[nativeSource,setNativeSource]=React.useState('');
 const [pdfDoc,setPdfDoc]=React.useState<PDFDocumentProxy|null>(null),[page,setPage]=React.useState(1),[status,setStatus]=React.useState<'loading'|'ready'|'error'>('loading');
 React.useEffect(()=>scheduleRequest( () => {let active=true;let loading:PDFDocumentLoadingTask|undefined;setPdfDoc(null);setPage(1);setStatus('loading');
  const nativeViewer=nativeVaultPdfRequired(navigator.userAgent,typeof Promise.withResolvers==='function');setNative(nativeViewer);setNativeSource('');
  // A hung import/worker/getDocument would otherwise leave the panel on "loading" forever,
  // reading as a silent blank. Bound the wait: on timeout, surface the same actionable error
  // state (refresh the link / open the full file) instead of an indefinite spinner.
  const stall=setTimeout(()=>{if(active)setStatus(prev=>prev==='loading'?'error':prev);},20000);
  if(nativeViewer){const controller=new AbortController();let objectUrl='';void loadNativeVaultPdf(src,controller.signal).then(file=>{if(active){objectUrl=URL.createObjectURL(file);setNativeSource(objectUrl);}}).catch(()=>{if(active)setStatus('error');});return()=>{active=false;clearTimeout(stall);controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};}
  void import('pdfjs-dist/legacy/build/pdf.mjs').then(pdf=>{
   if(!active)return;
   const assets='/vendor/pdfjs/'+pdf.version+'/';
   pdf.GlobalWorkerOptions.workerSrc=assets+'pdf.worker.min.mjs';
   loading=pdf.getDocument({url:src,disableRange:true,disableStream:true,enableXfa:false,disableWorkerRendering:true,cMapUrl:assets+'cmaps/',cMapPacked:true,standardFontDataUrl:assets+'standard_fonts/',wasmUrl:assets+'wasm/'});
   return loading.promise.then(value=>{if(active)setPdfDoc(value);});
  }).catch(()=>{if(active)setStatus('error');});
  return()=>{active=false;clearTimeout(stall);void loading?.destroy();};
 } ),[src]);
 React.useEffect(()=>{if(!pdfDoc||!canvas.current)return;let active=true;let render:RenderTask|undefined;setStatus('loading');const target=canvas.current;target.dataset.rendered='false';
  void pdfDoc.getPage(page).then(value=>{if(!active)return;const original=value.getViewport({scale:1}),width=Math.max(240,target.parentElement?.clientWidth||420),density=Math.min(window.devicePixelRatio||1,2);const scale=Math.min(width/original.width*density,Math.sqrt(3000000/(original.width*original.height)));const viewport=value.getViewport({scale});target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);render=value.render({canvas:target,viewport,annotationMode:0});return render.promise.then(()=>{if(active){target.dataset.rendered='true';setStatus('ready');onRendered?.();}});}).catch(()=>{if(active)setStatus('error');});
  return()=>{active=false;render?.cancel();};
 },[pdfDoc,page,onRendered]);
 if(native)return <div>{!nativeSource&&status==='loading'&&<p role="status">Loading private PDF…</p>}{nativeSource&&<iframe title="Private PDF preview" src={nativeSource} onLoad={()=>{setStatus('ready');onRendered?.();}} onError={()=>setStatus('error')} style={{width:'100%',height:540,border:'1px solid var(--border)'}}/>}{status==='error'&&<p role="alert">Native PDF preview failed. Refresh the private link or open the full file.</p>}<p style={{fontSize:11}}>Using this device’s native PDF viewer. Open the full file below for all pages.</p></div>;
 return <div className="pdf-preview" aria-busy={status==='loading'}>{status==='loading'&&<p role="status">Rendering private PDF…</p>}{status==='error'&&<p role="alert">PDF preview could not be rendered. Refresh the private file link or open the full file below.</p>}<canvas ref={canvas} role="img" aria-label={`PDF page ${page}${pdfDoc?' of '+pdfDoc.numPages:''}`} style={{display:status==='ready'?'block':'none',width:'100%',height:'auto'}}/>{pdfDoc&&pdfDoc.numPages>1&&<div className="pages"><Button data-wcs="components-workspace-pay-vaultpdfpreview" variant="secondary" glyph={ false } disabled={page<=1||status==='loading'} onClick={()=>setPage(n=>n-1)}>Previous page</Button><span>Page {page} of {pdfDoc.numPages}</span><Button data-wcs="components-workspace-pay-vaultpdfpreview" variant="secondary" glyph={ false } disabled={page>=pdfDoc.numPages||status==='loading'} onClick={()=>setPage(n=>n+1)}>Next page</Button></div>}<style jsx>{`.pdf-preview{min-width:0;border:1px solid var(--border);padding:8px;background:#f7f8f6}.pdf-preview p{font-size:12px;line-height:1.6;color:var(--text-muted)}.pages{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:10px;font-size:11px}.pages button{font:inherit;padding:8px;min-height:44px;border:1px solid var(--border);border-radius:7px;background:white;color:var(--text-primary)} .pages :global(button[data-wcs="components-workspace-pay-vaultpdfpreview"]){font:inherit;padding:8px;min-height:44px;border:1px solid var(--border);border-radius:7px;background:white;color:var(--text-primary)}.pages button:disabled{opacity:.5} .pages :global(button[data-wcs="components-workspace-pay-vaultpdfpreview"]:disabled){opacity:.5}`}</style></div>;
}
