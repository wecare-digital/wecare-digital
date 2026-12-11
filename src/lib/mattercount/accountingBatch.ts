import {buildEstimate,proposeExactFactor} from './factorEstimate.ts';
import {scope12Draft,scope3Draft} from './estimateHandoff.ts';
import type {Scope12Form} from '../greenLedger/scope12.ts';
import type {Scope3Form} from '../greenLedger/scope3.ts';
import {scopeOf} from '../greenLedger/scope12Fields.ts';
import {sourceFromEstimate,MAX_PROGRAMME_ITEMS} from './environmentalProgramme.ts';
import type {ProgrammeForm,ProgrammeSource} from './environmentalProgramme.ts';
import {supplierDraft,buildIndustrial} from './industrialWorkspace.ts';
import type {IndustrialForm} from './industrialWorkspace.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
export type BatchSource={kind:'scope12';form:Scope12Form}|{kind:'scope3';form:Scope3Form}|{kind:'supplier';form:IndustrialForm};
export function prepareScopeBatch(source:BatchSource){
 const size=source.kind==='supplier'?source.form.suppliers.length:source.form.lines.length;
 if(!size||size>MAX_PROGRAMME_ITEMS)throw Error('Select an inventory of 1 to 100 activity lines for a single management batch.');
 const rows=source.kind==='scope12'?source.form.lines.map(row=>{
  const f=scope12Draft(source.form,row),scope=scopeOf(row.category);
  return {form:f,facility:row.facility,basis:scope==='1'?'scope1':scope==='2'?'scope2_location':'',category:'',note:'Copied Scope 1/2 activity '+row.id+'; confirm boundary and location-based mapping. No market instrument inferred.'} as const;
 }):source.kind==='scope3'?source.form.lines.map(row=>{
  const f=scope3Draft(source.form,row);
  return {form:f,facility:row.facility,basis:'scope3',category:String(row.category),note:'Copied Scope 3 activity '+row.id+'; confirm category decision and boundary.'} as const;
 }):(()=>{const r=buildIndustrial(source.form);return r.inputs.suppliers.map((row,i)=>{if(!r.suppliers[i].ready)throw Error('Complete each supplier declaration, period, quantity and receiving facility before preparing the batch.');return {form:supplierDraft(r.inputs,row),facility:row.site,basis:'scope3',category:''} as const;});})();
 const sources=rows.map(({form,facility,basis,category},i)=>{
  const matched=proposeExactFactor(form.lines[0],form.start,form.end);
  const r=buildEstimate({...form,lines:[matched],rightsConfirmed:false});
  const id='B'+hashCanonical([source.kind,i,r.inputsHash,facility]).slice(0,28);
  return {...sourceFromEstimate(r,id),facility,basis,category,mappingNote:''};
 });
 return {sources,matched:sources.filter(s=>!!s.inputs.lines[0].factorValue).length,total:sources.length};
}
export function appendScopeBatch(form:ProgrammeForm,sources:readonly ProgrammeSource[]){
 if(!sources.length||sources.length+form.sources.length>MAX_PROGRAMME_ITEMS)throw Error('The management batch exceeds 100 selected activities.');
 const ids=new Set(form.sources.map(s=>s.id)),hashes=new Set(form.sources.map(s=>s.inputsHash));
 for(const s of sources){
  if(s.inputs.subject!==form.organisation||s.inputs.start<form.start||s.inputs.end>form.end||!s.inputs.start||!s.inputs.end||!form.start||!form.end)throw Error('Every batch activity must match the programme organisation and period.');
  if(ids.has(s.id)||hashes.has(s.inputsHash))throw Error('A batch activity is already selected. Reconcile duplicate activities before adding.');
  ids.add(s.id);hashes.add(s.inputsHash);
 }
 return {...form,sources:[...form.sources,...sources]};
}
export function confirmProgrammeSource(s:ProgrammeSource,confirmed:boolean):ProgrammeSource{
 const r=buildEstimate({...s.inputs,rightsConfirmed:confirmed});
 return {...s,inputs:r.inputs,inputsHash:r.inputsHash};
}
