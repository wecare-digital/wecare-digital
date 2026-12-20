export type Excerpt={page:number;text:string};
export type ReviewSource={file:File;role:string;included:boolean;notes?:Excerpt[];digest?:string;textPages?:string[];pages?:number;error?:string};
export const MAX_BYTES=10_000_000;
export function fileKind(file:File){
  if(!file.size||file.size>MAX_BYTES||/[\u202a-\u202e\u2066-\u2069]/u.test(file.name))return null;
  if(/\.pdf$/i.test(file.name)&&(!file.type||file.type==='application/pdf'))return 'pdf';
  if(file.size<=500000&&/\.txt$/i.test(file.name)&&(!file.type||file.type==='text/plain'))return 'txt';
  return null;
}

// Choose source sentences on the device. Never run commands or follow links in a document.
function selectExcerpts(pages:string[]){
  const candidates:Excerpt[]=[];
  for(const [index,text] of pages.entries()){
    const lines=text.split(/(?<=[.!?।])\s+|[\r\n]+/u).map(x=>x.trim()).filter(x=>x.length>2);
    if(!lines.length)throw Error('unreadable');
    const key=lines.filter(x=>/\d|shall|must|deadline|notice|payment|obligation|due|expiry|terminat|confidential/i.test(x));
    const chosen=lines.length<=6?lines:Array.from(new Set([lines[0],...key,lines[lines.length-1]])).slice(0,3);
    for(const sentence of chosen)candidates.push({page:index+1,text:sentence.length>360?sentence.slice(0,357)+'…':sentence});
  }
  if(candidates.length<=6)return candidates;
  return [candidates[0],candidates[1],...Array.from([.25,.5,.75],f=>candidates[Math.ceil(f*(candidates.length-1))]),candidates[candidates.length-1]].filter((v,i,a)=>a.indexOf(v)===i);
}

export async function analyseSource(file:File,limit:number,signal:AbortSignal){
  const kind=fileKind(file);
  if(!kind||limit<1)throw Error('limit');
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const pages:string[]=[];
  if(kind==='txt'){
    if(bytes.length>500000||bytes.includes(0))throw Error('text');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(!text.trim()||text.startsWith('%PDF-'))throw Error('text');
    pages.push(text);
  }else{
    if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('pdf');
    const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');
    signal.throwIfAborted();
    pdf.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/'+pdf.version+'/pdf.worker.min.mjs';
    const loading=pdf.getDocument({data:bytes,enableXfa:false,disableRange:true,disableStream:true,disableWorkerRendering:true,stopAtErrors:true});
    const abort=()=>{void loading.destroy().catch(()=>{});};
    signal.addEventListener('abort',abort,{once:true});
    try{
      const doc=await loading.promise;
      if(doc.numPages>limit)throw Error('limit');
      let remaining=500000;
      for(let n=1;n<=doc.numPages;n++){
        signal.throwIfAborted();
        const page=await doc.getPage(n);
        const parts=await page.getTextContent();
        const text=parts.items.map(item=>'str' in item?item.str:'').join(' ').trim();
        page.cleanup(); remaining-=text.length;
        if(!text||remaining<0)throw Error('text');
        pages.push(text);
      }
    }finally{signal.removeEventListener('abort',abort);await loading.destroy().catch(()=>{});}
  }
  signal.throwIfAborted();
  const notes=selectExcerpts(pages);
  if(!notes.length)throw Error('empty');
  return {digest,notes,pages:pages.length,textPages:pages};
}
