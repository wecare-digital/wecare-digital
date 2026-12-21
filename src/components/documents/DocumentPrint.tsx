import React,{useState} from 'react';
import Button from '../ui/Button';
import {renderDocument,type DocumentInput} from './renderDocument';

async function openDocument(props:Parameters<typeof renderDocument>[1]){
    const frame=document.createElement('iframe');
    frame.title='Document print preview';
    frame.className='ph-no-capture ph-mask';
    frame.style.cssText='position:fixed;left:-200vw;top:0;width:210mm;height:297mm;border:none';
    document.body.appendChild(frame);
    try{
      const win=frame.contentWindow!,doc=win.document;
      await renderDocument(doc,props);
      win.onafterprint=()=>frame.remove();
      win.focus();win.print();
      window.setTimeout(()=>frame.remove(),120000);
    }catch{frame.remove();throw new Error('Print preview failed');}
}

export function printReport(event:React.MouseEvent<HTMLElement>){
  const button=event.currentTarget;
  const report=button.closest('.gl-report');
  if(!report)return;
  report.querySelector('[data-print-error]')?.remove();
  const copy=report.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.gl-no-print,.gl-actions,button,input,select,textarea,script,style,[hidden]').forEach(el=>el.remove());
  const heading=copy.querySelector('h2,h3');
  const title=heading?.textContent?.trim()||'Report';
  heading?.remove();
  void openDocument({category:'MatterCount',title,report:copy,
    notice:'Check the inputs, assumptions and limits before using this report.'})
    .catch(()=>{
      if(!button.isConnected||report.querySelector('[data-print-error]'))return;
      const error=document.createElement('p');
      error.dataset.printError='true';
      error.className='gl-no-print';
      error.setAttribute('role','alert');
      error.textContent='Print preview could not open. Check browser printing permissions and try again.';
      button.after(error);
    });
}

export default function DocumentPrint(props:DocumentInput){
  const {action='Print / Save as PDF',text,questions}=props;
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  async function print(){
    setBusy(true);setError(false);
    try{await openDocument(props);}catch{setError(true);}
    finally{setBusy(false);}
  }
  return <div style={{marginBlock:18}}>
    <Button type="button" disabled={busy||!(questions?.length||text?.trim())} onClick={print}>{action}</Button>
    {!questions&&<p>Choose Save as PDF in the print dialog. The QR code opens wecare.digital. It contains no document text.</p>}
    {error&&<p role="alert">Print preview could not open. Check browser printing permissions and try again.</p>}
  </div>;
}
