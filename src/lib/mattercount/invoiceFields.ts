/** Conservative local extraction from labelled invoice fields. Never infer ambiguous dates or count money/meter readings as activity. */
import {documentDigits} from './documentCandidates.ts';
import type {QuantityCandidate} from './documentCandidates.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';
export type DocumentField={page:number;kind:'reference'|'period_start'|'period_end'|'quantity';value:string;passage:string};
export function labelledFields(pages:readonly string[]):DocumentField[]{
 const fields:DocumentField[]=[];let remaining=30000;
 const patterns:[DocumentField['kind'],RegExp][]=[
 ['reference',/\b(?:invoice|bill|delivery note)\s*(?:no\.?|number|reference|#)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9/-]{2,49})(?![A-Za-z0-9/-])/giu],
 ['period_start',/\b(?:billing period start|period start|consumption from|period from|billing from)\s*[:=-]?\s*(\d{4}-\d{2}-\d{2})(?!\d)/giu],
 ['period_end',/\b(?:billing period end|period end|consumption to|period to|billing to)\s*[:=-]?\s*(\d{4}-\d{2}-\d{2})(?!\d)/giu],
 ];
 for(let i=0;i<Math.min(pages.length,10)&&remaining>0;i++){
  const text=pages[i].slice(0,remaining).replace(/\s+/g,' ');remaining-=Math.min(remaining,pages[i].length);const norm=documentDigits(text);
  for(const [kind,re] of patterns)for(const m of norm.matchAll(re)){
   if(fields.length>=60)return fields;
   const offset=(m.index??0)+m[0].lastIndexOf(m[1]),value=m[1];if(kind!=='reference'&&!isIsoDate(value))continue;
   fields.push({kind,page:i+1,value,passage:text.slice(Math.max(0,offset-65),Math.min(text.length,offset+value.length+30))});
  }
 }
 return fields;
}
export function uniqueDocumentField(fields:readonly DocumentField[],kind:DocumentField['kind']){
 const values=[...new Set(fields.filter(f=>f.kind===kind).map(f=>f.value))];return values.length===1?values[0]:'';
}
export function activityHint(row:QuantityCandidate):string{
 // Units alone do not identify a fuel or material. Require a nearby explicit phrase.
 const s=row.passage.toLowerCase();
 if(/\b(?:previous|current)\s+(?:meter\s+)?reading\b|\bmeter\s+reading\b|\b(?:maximum|contract|sanctioned)\s+demand\b/.test(s))return '';
 const energy=/^(?:kwh|mwh)$/i.test(row.unit),volume=/^(?:litres?|liters?|kl|m3|m³)$/i.test(row.unit);
 const hints:string[]=[];
 if(energy&&/\b(?:electricity|energy)\s+(?:consumption|consumed|usage|used)\b|\b(?:consumed|consumption)\s*(?::|=)/.test(s))hints.push('Purchased electricity');
 if(volume&&/\bdiesel\s+(?:consumed|consumption|delivered|quantity|supplied)\b/.test(s))hints.push('Diesel');
 if(volume&&/\bpetrol\s+(?:consumed|consumption|delivered|quantity|supplied)\b/.test(s))hints.push('Petrol');
 if(volume&&/\bwater\s+(?:consumed|consumption|withdrawn|withdrawal)\b/.test(s))hints.push('Water quantity (resource record)');
 return hints.length===1?hints[0]:'';
}
