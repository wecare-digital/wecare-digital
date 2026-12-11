/** 2026 per-good certificate planning arithmetic, using documented legal input values. */
import * as D from '../greenLedger/decimal.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';
import {buildWorkbook} from './workbookExport.ts';
export const CERTIFICATE_SCHEMA='mattercount-cbam-certificate/1';
export const CERTIFICATE_SOURCES={
 defaultValues:'https://eur-lex.europa.eu/eli/reg_impl/2026/1740/oj/eng',
 freeAllocation:'https://eur-lex.europa.eu/eli/reg_impl/2025/2620/oj/eng',
 carbonPrice:'https://eur-lex.europa.eu/eli/reg_impl/2026/2498/oj/eng',
 prices:'https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/price-cbam-certificates_en',
 guide:'https://taxation-customs.ec.europa.eu/document/download/013fa763-5dce-4726-a204-69fec04d5ce2_en?filename=CBAM_Questions+and+Answers.pdf',
 guidance:'https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/cbam-legislation-and-guidance_en',
} as const;
export const CBAM_MASS_SECTORS=['cement','iron_steel','aluminium','fertilisers','hydrogen'] as const;
export type CbamMassSector=typeof CBAM_MASS_SECTORS[number];
export const SECTOR_NAMES:Record<CbamMassSector,string>={cement:'Cement',iron_steel:'Iron and steel',aluminium:'Aluminium',fertilisers:'Fertilisers',hydrogen:'Hydrogen'};
export const QUARTER_PRICES_2026=[
 {quarter:'Q1',price:'75.36',published:'2026-04-07'},
 {quarter:'Q2',price:'75.28',published:'2026-07-06'},
 {quarter:'Q3',price:'82.32',published:'2026-10-05'},
 {quarter:'Q4',price:null,published:null},
] as const;
export interface CertificateForm {
 product:string;cn:string;country:string;sector:CbamMassSector|'';importDate:string;producedIn2026:boolean;
 mass:string;basis:''|'actual'|'default';specific:string;emissionsReference:string;route:string;
 freeAllocation:string;freeReference:string;carbonDeduction:string;carbonReference:string;confirmed:boolean;
}
export const blankCertificate=():CertificateForm=>({product:'',cn:'',country:'',sector:'',importDate:'',producedIn2026:false,mass:'',basis:'',specific:'',emissionsReference:'',route:'',freeAllocation:'',freeReference:'',carbonDeduction:'',carbonReference:'',confirmed:false});
function object(v:unknown):v is Record<string,unknown>{return v!==null&&typeof v==='object'&&!Array.isArray(v);}
function str(v:unknown,n=300){if(typeof v!=='string'||v.length>n||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong field.');return v.trim();}
function num(v:unknown){const s=str(v,40);if(!s)return '';if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Enter non-negative decimal values.');return D.toString(D.parseDecimal(s));}
function pick<T extends string>(v:unknown,o:readonly T[]):T{if(typeof v!=='string'||!o.includes(v as T))throw Error('Invalid option.');return v as T;}
function flag(v:unknown){if(typeof v!=='boolean')throw Error('Invalid confirmation.');return v;}
function normalize(raw:unknown):CertificateForm{
 const keys=Object.keys(blankCertificate());
 if(!object(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k)))throw Error('Invalid certificate record structure.');
 const importDate=str(raw.importDate,10),cn=str(raw.cn,10),country=str(raw.country,2);
 if(importDate&&!isIsoDate(importDate))throw Error('Enter a valid date in YYYY-MM-DD format.');
 if(cn&&!/^\d{8}(?:\d{2})?$/.test(cn))throw Error('Enter an eight-digit CN or ten-digit TARIC code.');
 if(country&&!/^[A-Z]{2}$/.test(country))throw Error('Enter the uppercase production country code.');
 return {product:str(raw.product,120),cn,country,sector:pick(raw.sector,['',...CBAM_MASS_SECTORS] as const),importDate,producedIn2026:flag(raw.producedIn2026),mass:num(raw.mass),basis:pick(raw.basis,['','actual','default'] as const),specific:num(raw.specific),emissionsReference:str(raw.emissionsReference,500),route:str(raw.route,500),freeAllocation:num(raw.freeAllocation),freeReference:str(raw.freeReference,500),carbonDeduction:num(raw.carbonDeduction),carbonReference:str(raw.carbonReference,500),confirmed:flag(raw.confirmed)};
}
export function buildCertificate(raw:unknown){
 const inputs=normalize(raw),f=inputs,issues:string[]=[];
 if(!f.product||!f.cn||!f.country||!f.sector||!f.importDate||!f.importDate.startsWith('2026-')||!f.producedIn2026||!f.mass||!D.isPositive(D.parseDecimal(f.mass)))issues.push('Choose an eligible mass-based good produced and imported in 2026, and enter positive imported tonnes.');
 if(!f.basis||!f.specific||!f.emissionsReference||!f.route)issues.push('Record the legally applicable emissions value, source, production route or route-independent explanation.');
 if(!f.freeAllocation||!f.freeReference||!f.carbonDeduction||!f.carbonReference)issues.push('Document the specific embedded free allocation and specific carbon-price deduction; enter zero only when justified.');
 if(!f.confirmed)issues.push('Confirm the current legal method, goods coverage, correct mass unit, actual/default eligibility and adjustment evidence.');
 const markup=f.basis==='default'&&f.sector?(f.sector==='fertilisers'?'1':'10'):f.basis==='actual'?'0':null;
 const quarter=f.importDate.startsWith('2026-')?QUARTER_PRICES_2026[Math.floor((Number(f.importDate.slice(5,7))-1)/3)]:null;
 let specific:string|null=null,embedded:string|null=null,freeTotal:string|null=null,creditTotal:string|null=null,certificates:string|null=null,costEUR:string|null=null;
 if(!issues.length&&markup!==null){
  const value=D.mul(D.parseDecimal(f.specific),D.add(D.ONE,D.mul(D.parseDecimal(markup),D.parseDecimal('0.01')))),mass=D.parseDecimal(f.mass),free=D.parseDecimal(f.freeAllocation),credit=D.parseDecimal(f.carbonDeduction);
  const net=D.sub(D.sub(value,free),credit),count=D.mul(D.isNegative(net)?D.ZERO:net,mass);
  specific=D.toString(value);embedded=D.toString(D.mul(value,mass));freeTotal=D.toString(D.mul(free,mass));creditTotal=D.toString(D.mul(credit,mass));certificates=D.toString(count);
  if(quarter?.price)costEUR=D.toString(D.mul(count,D.parseDecimal(quarter.price)));
 }
 const priceNote=quarter?.price?'Published quarter price as at 11 December 2026.':quarter?.quarter==='Q4'?'Q4 2026 price is not yet published as at 11 December 2026. No monetary estimate.':'This worksheet only covers the 2026 import year.';
 return {schemaVersion:CERTIFICATE_SCHEMA,classification:'CBAM_CERTIFICATE_PLANNING' as const,inputs,inputsHash:hashCanonical(inputs),markupPct:markup,quarter:quarter?.quarter??null,priceEUR:quarter?.price??null,pricePublished:quarter?.published??null,priceNote,specific,embedded,freeTotal,creditTotal,certificates,costEUR,issues,limits:'One homogeneous mass-based good and import quarter. Applies the corrected 2026 default-value mark-up only to the unmarked total supplied from the legal table. The actual emissions, goods eligibility, functional unit, route, free allocation and carbon-price reduction must be determined from the applicable legal methods and evidence; this worksheet does not determine them or rounding/surrender obligations. Not an annual declaration, invoice or verified liability.'};
}
export type CertificateReport=ReturnType<typeof buildCertificate>;
export function importCertificate(text:string){if(text.length>1_000_000)throw Error('Certificate file exceeds 1 MB.');const raw:unknown=JSON.parse(text);if(!object(raw)||raw.schemaVersion!==CERTIFICATE_SCHEMA)throw Error('Choose a certificate planning file.');const r=buildCertificate(raw.inputs);if(raw.inputsHash!==r.inputsHash)throw Error('Certificate input checksum mismatch.');return r;}
export function certificateWorkbook(r:CertificateReport){
 return buildWorkbook([
 {name:'Goods and legal inputs',rows:[['Field','Value'],...Object.entries(r.inputs).map(([k,v])=>[k,String(v)]),['Input hash',r.inputsHash],['Limits',r.limits]]},
 {name:'Certificate planning',rows:[['Metric','Value'],['Default mark-up percent',r.markupPct??'UNKNOWN'],['Specific embedded tCO2e per tonne',r.specific??'UNKNOWN'],['Embedded emissions tCO2e',r.embedded??'UNKNOWN'],['Free allocation tCO2e',r.freeTotal??'UNKNOWN'],['Carbon-price deduction tCO2e',r.creditTotal??'UNKNOWN'],['Estimated certificates (unrounded)',r.certificates??'UNKNOWN'],['Quarter',r.quarter??'UNKNOWN'],['Quarter price EUR',r.priceEUR??'UNKNOWN'],['Price publication',r.pricePublished??'UNKNOWN'],['Indicative amount EUR',r.costEUR??'UNKNOWN'],['Price note',r.priceNote],...r.issues.map(x=>['Issue',x])]},
 {name:'Legal sources',rows:[['Topic','URL'],...Object.entries(CERTIFICATE_SOURCES)]}
 ]);
}

/** User-supplied, source-traceable legal rows. No bundled default values or eligibility assumption. */
export const DEFAULT_ROW_HEADER='country\tcn\tsector\troute\tunmarked_default\tbenchmark_b\tdefault_reference\tbenchmark_reference';
export function lookupDefault2026(table:string,raw:CertificateForm):Partial<CertificateForm>{
 const f=normalize(raw);
 if(f.basis!=='default'||!f.producedIn2026||!f.importDate.startsWith('2026-')||!f.country||!f.cn||!f.sector||!f.route)throw Error('Choose the 2026 default method, country, exact CN/TARIC code, sector and applicable production route first.');
 if(typeof table!=='string'||new TextEncoder().encode(table).length>200_000)throw Error('Use a TSV table of at most 200 KB.');
 const lines=table.trim().split(/\r?\n/);
 if(lines.shift()!==DEFAULT_ROW_HEADER||!lines.length||lines.length>1000)throw Error('Use the displayed eight-column TSV header and 1 to 1000 rows.');
 const rows=lines.map(line=>{
  const v=line.split('\t');if(v.length!==8)throw Error('Every row must contain exactly eight columns.');
  const [country,cn,sector,route,rawDefault,rawBenchmark,defaultRef,benchmarkRef]=v;
  if(!/^[A-Z]{2}$/.test(country)||!/^\d{8}(?:\d{2})?$/.test(cn)||!CBAM_MASS_SECTORS.includes(sector as CbamMassSector))throw Error('Invalid country, goods code or sector.');
  const legalRoute=str(route,160),specific=num(rawDefault),benchmark=num(rawBenchmark),dr=str(defaultRef,250),br=str(benchmarkRef,200);
  if(!legalRoute||!specific||!benchmark||!dr||!br)throw Error('Every row requires route, unmarked default, benchmark B and both legal references.');
  return {country,cn,sector,route:legalRoute,specific,benchmark,dr,br};
 });
 const matches=rows.filter(r=>r.country===f.country&&r.cn===f.cn&&r.sector===f.sector&&r.route===f.route);
 if(matches.length!==1)throw Error(matches.length?'Multiple exact matches. Resolve duplicate or ambiguous legal rows.':'No exact match. No country, CN prefix or route fallback is applied.');
 const r=matches[0],freeAllocation=D.toString(D.mul(D.parseDecimal(r.benchmark),D.parseDecimal('0.975')));
 return {specific:r.specific,emissionsReference:'User-supplied unmarked corrected default row: '+r.dr,freeAllocation,freeReference:'2025/2620 Eq. 6, 2026 factor 0.975, CSCF 1 (2026/1862), benchmark B '+r.benchmark+'; '+r.br,confirmed:false};
}
