/** Strict, projection-only server search envelope. No legacy list fallback. */
export type StaffSearchDomain='invoice'|'submission';
export type StaffRecordPage={searchContract:'staff-record-v1';records:Record<string,string>[];count:number;coverage:'partial'|'complete';nextCursor:string|null};
const fields={invoice:['invoiceId','invoiceNumber','orderId','customerName','paymentStatus'],submission:['submissionId','submissionNumber','requestId','referenceId','subject','customerName','senderName','status']} as const;
export function parseStaffRecordPage(value:unknown,domain:StaffSearchDomain):StaffRecordPage {
  if(!value||typeof value!=='object')throw new Error('Search contract unavailable');
  const r=value as Record<string,unknown>;
  if(r.searchContract!=='staff-record-v1'||!Array.isArray(r.records)||r.records.length>20||r.count!==r.records.length||
    (r.coverage!=='partial'&&r.coverage!=='complete')||
    (r.coverage==='partial'?(typeof r.nextCursor!=='string'||!/^[A-Za-z0-9_-]{1,2048}$/.test(r.nextCursor)):r.nextCursor!==null))throw new Error('Search contract unavailable');
  const allowed=new Set<string>(fields[domain]),key=fields[domain][0],seen=new Set<string>();
  const records=r.records.map((value:unknown)=>{
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid search record');
    const row=value as Record<string,unknown>;
    const id=row[key];
    if(typeof id!=='string'||!id||seen.has(id)||Object.entries(row).some(([k,v])=>!allowed.has(k)||typeof v!=='string'))throw new Error('Invalid search record');
    seen.add(id);
    return row as Record<string,string>;
  });
  return {searchContract:'staff-record-v1',records,count:records.length,coverage:r.coverage,nextCursor:r.nextCursor as string|null};
}

/** Exact search is explicit, not inferred from a customer name or a partial ID. */
export const STAFF_EXACT_KEYS={
  invoice:['invoiceId','referenceId'],
  submission:['submissionId','submissionNumber','orderId','phone'],
} as const;
export type StaffExactKey=typeof STAFF_EXACT_KEYS[keyof typeof STAFF_EXACT_KEYS][number];
export function staffExactLookup(raw:string):{domain:StaffSearchDomain;field:StaffExactKey;query:string}|null {
  const split=raw.indexOf(':');
  if(split<0)return null;
  const key=raw.slice(0,split).trim().toLowerCase();
  for(const domain of ['invoice','submission'] as const){
    const field=STAFF_EXACT_KEYS[domain].find(value=>value.toLowerCase()===key);
    if(field)return {domain,field,query:raw.slice(split+1).trim()};
  }
  return null;
}
export const STAFF_SEARCH_PAGE_BUDGET=10;
export function staffNextPage(page:StaffRecordPage,seen:ReadonlySet<string>,completedPages:number):
  {state:'complete'|'partial'|'limited'|'unavailable';cursor:string|null}{
  if(page.coverage==='complete')return {state:'complete',cursor:null};
  if(!page.nextCursor||seen.has(page.nextCursor))return {state:'unavailable',cursor:null};
  if(completedPages>=STAFF_SEARCH_PAGE_BUDGET)return {state:'limited',cursor:null};
  return {state:'partial',cursor:page.nextCursor};
}
