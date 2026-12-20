import { isOrderNumber } from './paymentVocabulary';

export type LinkedReceipt = {
  referenceId: string; orderNumber: string; createdAt: number; paidAt: number;
  amountPaise: number; currency: 'INR'; service: 'Subscribe' | 'Contribute';
};
export type LinkedReceiptsResult = {kind:'ok';rows:LinkedReceipt[];complete:boolean} | {kind:'expired'|'failed'};
const time = (value:unknown): value is number => typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<=253402300799;

export function parseLinkedReceipts(value:unknown, parent:string): LinkedReceipt[] | null {
  if (!Array.isArray(value) || value.length>200) return null;
  const seen=new Set<string>();
  const result:LinkedReceipt[]=[];
  for(const row of value) {
    if(!row || typeof row.referenceId!=='string' || !/^WD-PAY-[A-Z0-9]{6,28}$/.test(row.referenceId)
        || seen.has(row.referenceId) || typeof row.orderNumber!=='string' || !isOrderNumber(row.orderNumber)
        || row.orderNumber===parent || !time(row.createdAt) || !time(row.paidAt)
        || row.currency!=='INR' || (row.service!=='Subscribe' && row.service!=='Contribute')
        || (row.service==='Subscribe'?row.amountPaise!==8067:row.amountPaise!==30000&&row.amountPaise!==41307)) return null;
    seen.add(row.referenceId);
    result.push({referenceId:row.referenceId,orderNumber:row.orderNumber,createdAt:row.createdAt,
      paidAt:row.paidAt,amountPaise:row.amountPaise,currency:'INR',service:row.service});
  }
  return result;
}

export async function fetchLinkedReceipts(endpoint:string,token:string,parent:string,signal:AbortSignal):Promise<LinkedReceiptsResult> {
  if(!isOrderNumber(parent) || !token) return {kind:'failed'};
  try {
    const response=await fetch(endpoint,{method:'POST',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({action:'request-linked-receipts',orderNumber:parent})});
    if(response.status===401) return {kind:'expired'};
    if(!response.ok) return {kind:'failed'};
    const data=await response.json();
    const rows=parseLinkedReceipts(data?.linkedReceipts,parent);
    return rows && data.orderNumber===parent && typeof data.complete==='boolean'
      ? {kind:'ok',rows,complete:data.complete} : {kind:'failed'};
  } catch {return {kind:'failed'};}
}
