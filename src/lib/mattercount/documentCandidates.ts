/** Extract raw quantity candidates only; never infer a confirmed activity or an emission. */
export const DOCUMENT_MAX_BYTES=1_000_000;
export const DOCUMENT_MAX_PAGES=10;
export const DOCUMENT_MAX_TEXT=30_000;
export const DOCUMENT_MAX_CANDIDATES=100;
export interface QuantityCandidate {page:number;raw:string;unit:string;passage:string}
// Decimal digit transliteration is one code point to one code point; the displayed raw passage remains unchanged.
export function documentDigits(s:string){return s.replace(/[\u0966-\u096f\u09e6-\u09ef]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=0x09e6?0x09e6:0x0966)));}
const quantities=/(?:^|[^\p{L}\p{N}.,+\-])(\d{1,15}(?:,\d{2,3})*(?:\.\d{1,8})?)\s*(kWh|MWh|GJ|MJ|kL|m³|m3|litres?|liters?|kg|tonnes?|metric tons?|tCO2e|kgCO2e)(?![\p{L}\p{N}])/giu;
export function documentCandidates(pages:readonly string[]):QuantityCandidate[]{
 const out:QuantityCandidate[]=[];let remaining=DOCUMENT_MAX_TEXT;
 for(let i=0;i<Math.min(pages.length,DOCUMENT_MAX_PAGES)&&remaining>0&&out.length<DOCUMENT_MAX_CANDIDATES;i++){
  const text=pages[i].slice(0,remaining).replace(/\s+/g,' ');remaining-=Math.min(pages[i].length,remaining);
  for(const m of documentDigits(text).matchAll(quantities)){
   if(out.length>=DOCUMENT_MAX_CANDIDATES)break;
   const index=(m.index??0)+m[0].indexOf(m[1]),end=index+m[1].length+m[0].slice(m[0].indexOf(m[1])+m[1].length).length;
   out.push({page:i+1,raw:text.slice(index,index+m[1].length),unit:m[2],passage:text.slice(Math.max(0,index-60),Math.min(text.length,end+60))});
  }
 }
 return out;
}
