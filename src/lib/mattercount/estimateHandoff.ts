/** Explicit memory-only handoff. Never turns activity data into a reviewed inventory result. */
import {blankEstimate,blankLine,UNITS} from './factorEstimate.ts';
import type {EstimateForm,EstimateLine} from './factorEstimate.ts';
import type {Scope12Form,ActivityRow} from '../greenLedger/scope12.ts';
import type {Scope3Form,Scope3Line} from '../greenLedger/scope3.ts';
import {scopeOf} from '../greenLedger/scope12Fields.ts';
import {documentDigits} from './documentCandidates.ts';
import {activityHint,uniqueDocumentField} from './invoiceFields.ts';
import type {DocumentField} from './invoiceFields.ts';
import type {QuantityCandidate} from './documentCandidates.ts';
import {isDecimalText,parseDecimal,isNegative,toString} from '../greenLedger/decimal.ts';

export const asEstimateUnit=(v:string):EstimateLine['unit']=>UNITS.includes(v as typeof UNITS[number])?v as EstimateLine['unit']:'';
export function scope12Draft(form:Scope12Form,r:ActivityRow):EstimateForm{
 const s=scopeOf(r.category);
 return {...blankEstimate(),subject:form.context.organisation,start:r.period_start,end:r.period_end,boundary:('Activity handoff: Scope '+(s??'unclassified')+' / '+r.category+' / '+r.facility+'. Confirm the factor covers the intended boundary; not a reviewed scope total.').slice(0,500),lines:[{...blankLine('L1'),activity:(r.energy_type||r.category).slice(0,120),quantity:r.quantity,unit:asEstimateUnit(r.unit),geography:form.context.geography.slice(0,40),evidence:r.data_source.slice(0,300)}]};
}
export function scope3Draft(form:Scope3Form,r:Scope3Line):EstimateForm{
 return {...blankEstimate(),subject:form.context.organisation,start:r.periodStart,end:r.periodEnd,boundary:('Activity handoff: Scope 3 category '+r.category+' / '+r.facility+'. '+form.context.boundaryNote).slice(0,500),lines:[{...blankLine('L1'),activity:r.activity.slice(0,120),quantity:r.quantity,unit:asEstimateUnit(r.unit),geography:r.geography.slice(0,40),evidence:[r.source,r.reference].filter(Boolean).join('; ').slice(0,300)}]};
}
export function documentDraft(row:QuantityCandidate,hash:string,fields:readonly DocumentField[]=[]):EstimateForm{
 const raw=documentDigits(row.raw.trim());
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(raw))throw Error('Check the original quantity and enter it manually.');
 const quantity=raw.replace(/,/g,'');
 if(!isDecimalText(quantity)||isNegative(parseDecimal(quantity)))throw Error('Invalid quantity.');
 const alias:Record<string,EstimateLine['unit']>={kwh:'kWh',mwh:'MWh',gj:'GJ',litre:'litre',litres:'litre',liter:'litre',liters:'litre',kg:'kg',tonne:'tonne',tonnes:'tonne','metric ton':'tonne','metric tons':'tonne',m3:'cubic metre','m³':'cubic metre'};
 const unit=alias[row.unit.toLowerCase()];
 if(!unit)throw Error('This unit needs manual review before an activity estimate.');
 if(!/^[a-f0-9]{64}$/.test(hash)||!Number.isInteger(row.page)||row.page<1)throw Error('Missing document reference.');
 const start=uniqueDocumentField(fields,'period_start'),end=uniqueDocumentField(fields,'period_end'),ref=uniqueDocumentField(fields,'reference'),period=!!(start&&end&&start<=end),hint=activityHint(row);
 return {...blankEstimate(),start:period?start:'',end:period?end:'',boundary:'Document quantity candidate: confirm consumption, activity period, geography and relevant factor.',lines:[{...blankLine('L1'),activity:hint.startsWith('Water quantity')?'':hint,quantity:toString(parseDecimal(quantity)),unit,evidence:('PDF SHA-256 '+hash+'; page '+row.page+(ref?'; reference '+ref:'')+'; text: '+row.passage.replace(/[\u0000-\u001f\u007f]/g,' ')).slice(0,300)}]};
}
