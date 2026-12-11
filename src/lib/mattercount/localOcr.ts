// Load OCR only when explicitly requested. All worker and model assets stay on this origin.
type WorkerHandle={recognize:(image:HTMLCanvasElement)=>Promise<{data:{text:string}}>;terminate:()=>Promise<unknown>};
type OcrApi={createWorker:(lang:string,oem:number,options:Record<string,unknown>)=>Promise<WorkerHandle>};
const base='/vendor/mattercount-ocr/7.0.0/';
let apiLoad:Promise<OcrApi>|null=null;
function loadApi(){
 if(apiLoad)return apiLoad;
 apiLoad=new Promise<OcrApi>((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=base+'tesseract.min.js';script.async=true;
  script.onload=()=>{const api=(window as Window&{Tesseract?:OcrApi}).Tesseract;if(api?.createWorker)resolve(api);else reject(Error('OCR engine unavailable.'));};
  script.onerror=()=>reject(Error('OCR assets unavailable.'));
  document.head.appendChild(script);
 }).catch(e=>{apiLoad=null;throw e;});
 return apiLoad;
}
export const OCR_LANGUAGES=['eng','eng+hin','eng+ben'] as const;
export type OcrLanguage=typeof OCR_LANGUAGES[number];
export function createLocalOcr(language:OcrLanguage='eng'){
 if(!OCR_LANGUAGES.includes(language))throw Error('Unsupported OCR language.');
 let closed=false,worker:WorkerHandle|null=null,initialising:Promise<WorkerHandle>|null=null;
 const close=()=>{closed=true;const w=worker;worker=null;if(w)void w.terminate().catch(()=>{});};
 const get=()=>initialising??(initialising=(async()=>{
  const api=await loadApi();if(closed)throw Error('OCR cancelled.');
  const path=new URL(base,window.location.origin).href;
  // Tesseract's first language has recognition priority. Bengali-first preserves native digits;
  // English remains loaded for Latin-script units (kWh, kg, etc.).
  const primary=language==='eng+ben'?'ben+eng':language;
  const w=await api.createWorker(primary,1,{workerPath:path+'worker.min.js',corePath:path+'core/tesseract-core-lstm.wasm.js',langPath:path+'lang',workerBlobURL:false,cacheMethod:'none',legacyCore:false,legacyLang:false,gzip:true,errorHandler:()=>{}});
  if(closed){void w.terminate().catch(()=>{});throw Error('OCR cancelled.');}
  worker=w;return w;
 })());
 return {close,recognize:async(canvas:HTMLCanvasElement)=>{
  if(closed)throw Error('OCR cancelled.');
  const w=await get();if(closed)throw Error('OCR cancelled.');
  const out=await w.recognize(canvas);if(closed)throw Error('OCR cancelled.');
  return out.data.text;
 }};
}
