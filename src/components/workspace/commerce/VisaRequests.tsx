import DocumentPrint from '../../documents/DocumentPrint';
import { scheduleRequest } from "../../../lib/scheduleRequest";
import React, {useState, useRef} from 'react';
import * as api from '../../../api/client';
import {useConfirm} from '../../../contexts/ConfirmContext';
import products from '../../../content/visaProducts.json';
import Button from '../../ui/Button';

type GuideOrder = api.Order & {visaGuideFile?:string;refundStatus?:string};
function guide(order:GuideOrder) {
  const items=order.items;
  if(!items || items.length!==1 || items[0].quantity!==1) return;
  const item=items[0];
  const product=products.find(p=>p.sku===item.sku && p.productId===item.productId);
  const purpose=/ · (Work|Tourist)$/.exec(item.name||'')?.[1];
  if(order.finalizationStage!=='ORDER_FINALIZED' || !product || !purpose || order.refundStatus || !order.customerPhone ||
     !['paid','PAYMENT_PAID'].includes(order.paymentStatus) ||
     (order.orderStatus||order.status)!=='processing') return;
  return {product,purpose};
}

function guideTopics(purpose:string){
  const sections=purpose==='Work'
    ? ['Work authorisation category and eligibility','Employer sponsorship and offer','Qualifications and employment evidence','Permit, entry and registration steps']
    : ['Visitor eligibility and permitted stay','Itinerary and accommodation','Funds, return travel and supporting documents','Application and appointment steps'];
  return ['Passport and residence','Passport validity and photographs',...sections,
    'Official fees and processing estimates','Where to submit','Official source URLs and date checked','Reviewer and review date'];
}

function prepare(order:GuideOrder) {
  const row=guide(order);
  if(!row)return;
  const {product,purpose}=row;
  const lines=['WECARE.DIGITAL',''+product.name+' · '+purpose+' visa guide',product.sku+' · '+(order.orderNumber||order.orderId),
    ...guideTopics(purpose)];
  const file=new Blob([lines.join('\n\n')+'\n\nOnly the issuing authority decides the application.'],{type:'text/plain'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);link.download=product.sku+'-'+purpose+'-template.txt';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}

export default function VisaRequests(){
  const [rows,setRows]=useState<GuideOrder[]>([]);
  const [term,setTerm]=useState('');
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const confirm=useConfirm();
  async function loadOrders(search:string){
    if(lock.current)return;
    lock.current=true; setBusy(true);setRows([]);
    try{
      const result=await api.listOrdersResult({search:search.trim()||undefined,limit:100});
      if(!result.ok || !result.data)throw new Error();
      const matches=result.data.orders.filter(order=>guide(order));
      setRows(matches);
      setStatus(matches.length+' eligible requests in '+result.data.orders.length+' loaded orders. Search by order number for older requests.');
    }catch{setStatus('Could not load orders. Refresh to retry.');}
    finally{lock.current=false;setBusy(false);}
  }
  React.useEffect(() => scheduleRequest(() => { void loadOrders(''); }), []);
  async function approve(order:GuideOrder,file:File) {
    if(lock.current)return;
    lock.current=true;setBusy(true);
    let fileId='';
    let approvalRequested=false;
    try{
      const row=guide(order);
      if(!row||file.type!=='application/pdf'||!file.size||!(await file.slice(0,5).text()).startsWith('%PDF-')){
        setStatus('Select a completed PDF for an eligible order.');return;
      }
      const {product,purpose}=row;
      if(!await confirm({title:'Approve this guide and send via Vault?',
        message:[order.orderNumber||order.orderId,product.name,purpose,product.sku,file.name,'Customer ending '+order.customerPhone?.slice(-4),'Confirm that you checked the PDF and official sources. This sends private access without a new payment.'].join(' · '),
        confirmText:'Approve and send'}))return;
      const current:GuideOrder|null=await api.getOrder(order.orderId);
      if(!current||current.visaGuideFile||current.customerPhone!==order.customerPhone ||
        guide(current)?.product.sku!==product.sku||guide(current)?.purpose!==purpose){
        setStatus('Order changed or already processed. Refresh orders.');return;
      }
      const init=await api.initVaultFileUpload({name:current.customerName||product.name+' visa guide',
        mobile:current.customerPhone!.replace(/\D/g,''),originalFilename:product.sku+'-'+purpose+'-'+order.orderId+'.pdf',
        contentType:'application/pdf',sizeBytes:file.size});
      if(!init.ok)throw new Error();
      fileId=init.data.fileId;
      if(!await api.uploadVaultFileBytes(init.data.uploadUrl,file,init.data.contentType))throw new Error();
      const verified=await api.confirmVaultFileUpload(fileId);
      if(!verified.ok||verified.data.status!=='active')throw new Error();
      approvalRequested=true;
      const response=await api.authFetch((process.env.NEXT_PUBLIC_API_BASE||'https://wecare.digital/api')+'/secure-files/'+encodeURIComponent(fileId)+'/send-access',{
        method:'POST',body:JSON.stringify({visaOrderId:order.orderId,sku:product.sku,purpose})});
      const receipt=await response.json();
      if(response.status!==200||receipt.outcome!=='VAULT_LINK_SENT')throw new Error();
      setStatus('Approved. WhatsApp accepted the Vault link. Check Vault logs for delivery. File '+fileId);
    }catch{setStatus(!approvalRequested?'Upload failed before approval. Check the file and retry.':'Delivery not confirmed. Check order and Vault logs before any retry. Do not charge again. '+fileId);}
    finally{
      if(approvalRequested && fileId)setRows(old=>old.map(o=>o.orderId===order.orderId?{...o,visaGuideFile:fileId}:o));
      lock.current=false;setBusy(false);
    }
  }
  return <section>
    <h2>Visa requests</h2>
    <p>Complete the matching template, verify official requirements and export the finished guide as a PDF. Review the file before approval.</p>
    <form onSubmit={e=>{e.preventDefault();void loadOrders(term);}}>
      <label data-public-integrated-field=""><span>Order number</span><input type="search" data-public-ui="" value={term} onChange={e=>setTerm(e.target.value)}/></label>
      <Button type="submit" disabled={busy}>Search paid orders</Button>
    </form>
    <p role="status">{busy?'Working…':status}</p>
    {rows.map(order=>{
      const {product,purpose}=guide(order)!;
      return <article key={order.orderId}>
        <h3>{product.name} · {purpose} · {product.sku}</h3>
        <p>{order.orderNumber||order.orderId} · Customer ending {order.customerPhone?.slice(-4)}</p>
        {order.visaGuideFile?<p>Check Vault history · {order.visaGuideFile}</p>:<>
          <Button type="button" disabled={busy} onClick={()=>prepare(order)}>Download {purpose} template</Button>
          <DocumentPrint title={product.name+' · '+purpose.toLowerCase()+' visa'} category="REVIEW WORKSHEET"
            action="Print blank checklist" heading="Guide review checklist"
            questions={guideTopics(purpose).map(label=>({label}))}
            notice="Preparation only. This worksheet is not an approved guide or a visa decision."/>
          <form onSubmit={e=>{e.preventDefault();const file=new FormData(e.currentTarget).get('guide');if(file instanceof File)void approve(order,file);}}>
            <label data-public-integrated-field=""><span>Reviewed PDF</span><input data-public-ui="" data-public-file-field="" type="file" name="guide" accept="application/pdf" required disabled={busy}/></label>
            <Button variant="primary" type="submit" disabled={busy}>Approve and send via Vault</Button>
          </form>
        </>}
      </article>;
    })}
  </section>;
}
