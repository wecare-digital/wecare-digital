/** Rebuild supported inventory exports from their validated inputs on both client and server. */
import {SCOPE12_SCHEMA_VERSION,parseScope12Import,buildScope12Inventory,buildScope12ExportRecord} from '../greenLedger/scope12.ts';
import {SCOPE3_SCHEMA,importScope3} from '../greenLedger/scope3.ts';
import {RESOURCE_SCHEMA,importResources} from '../greenLedger/resources.ts';
import {LEGACY_PERMIT_SCHEMA_VERSION,PERMIT_SCHEMA_VERSION,parsePermitImport,buildPermitRegister,buildPermitExportRecord} from '../greenLedger/permits.ts';
import {CBAM_SCHEMA_VERSION,parseCbamImport,buildCbamPack,buildCbamExportRecord} from '../greenLedger/cbam.ts';
import {CORPORATE_SCHEMA,importCorporateReport} from './corporateReport.ts';
import {ESTIMATE_SCHEMA,importEstimate} from './factorEstimate.ts';
import {PROGRAMME_SCHEMA,importProgramme} from './environmentalProgramme.ts';
import {CBAM_CALC_SCHEMA,importCbamCalculation} from './cbamCalculation.ts';
import {INDUSTRIAL_SCHEMA,importIndustrial} from './industrialWorkspace.ts';
import {CERTIFICATE_SCHEMA,importCertificate} from './cbamCertificate.ts';
export const RECORD_KINDS=['scope12','scope3','resources','permits','cbam','corporate','estimate','programme','cbamcalc','industrial','cbamcert'] as const;
export type RecordKind=typeof RECORD_KINDS[number];
export const RECORD_LABELS:Record<RecordKind,string>={scope12:'Scope 1 and 2 inventory',scope3:'Scope 3 inventory',resources:'Water and waste register',permits:'Permits register',cbam:'CBAM supplier pack',corporate:'Consolidated environmental report',estimate:'Emission or product estimate',programme:'Environmental management programme',cbamcalc:'CBAM embedded emissions worksheet',industrial:'Industrial environmental workspace',cbamcert:'CBAM certificate planning'};
export const MAX_RECORD_BYTES=1_000_000;
export const MAX_RECORD_PDF_BYTES=1_000_000;
export const MAX_RECORD_ATTACHMENTS=5;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const timestamp=(v:unknown):string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid report timestamp.');
  return v;
};
export function rebuildRecord(raw:unknown){
  if(!object(raw))throw Error('Choose a supported MatterCount JSON export.');
  const serialized=JSON.stringify(raw);
  if(new TextEncoder().encode(serialized).length>MAX_RECORD_BYTES)throw Error('Record file exceeds 1 MB.');
  switch(raw.schemaVersion){
    case SCOPE12_SCHEMA_VERSION:{
      const p=parseScope12Import(serialized);if(!p.ok)throw Error(p.message);
      const r=buildScope12Inventory(p.form,timestamp(raw.generatedAt));if(r.errors.length)throw Error('Invalid Scope 1 and 2 inventory.');
      return {kind:'scope12' as const,record:buildScope12ExportRecord(r)};
    }
    case SCOPE3_SCHEMA:return {kind:'scope3' as const,record:importScope3(serialized)};
    case RESOURCE_SCHEMA:return {kind:'resources' as const,record:importResources(serialized)};
    case CORPORATE_SCHEMA:return {kind:'corporate' as const,record:importCorporateReport(serialized)};
    case ESTIMATE_SCHEMA:return {kind:'estimate' as const,record:importEstimate(serialized)};
    case PROGRAMME_SCHEMA:return {kind:'programme' as const,record:importProgramme(serialized)};
    case CBAM_CALC_SCHEMA:return {kind:'cbamcalc' as const,record:importCbamCalculation(serialized)};
    case INDUSTRIAL_SCHEMA:return {kind:'industrial' as const,record:importIndustrial(serialized)};
    case CERTIFICATE_SCHEMA:return {kind:'cbamcert' as const,record:importCertificate(serialized)};
    case LEGACY_PERMIT_SCHEMA_VERSION:
    case PERMIT_SCHEMA_VERSION:{
      const p=parsePermitImport(serialized);if(!p.ok)throw Error(p.message);
      if(typeof raw.asOf!=='string')throw Error('Missing register reference date.');
      const r=buildPermitRegister(p.form,raw.asOf,timestamp(raw.generatedAt));if(r.errors.length)throw Error('Invalid permits register.');
      return {kind:'permits' as const,record:buildPermitExportRecord(r)};
    }
    case CBAM_SCHEMA_VERSION:{
      const p=parseCbamImport(serialized);if(!p.ok)throw Error(p.message);
      const r=buildCbamPack(p.form,timestamp(raw.generatedAt));if(r.errors.length)throw Error('Invalid CBAM supplier pack.');
      return {kind:'cbam' as const,record:buildCbamExportRecord(r)};
    }
    default:throw Error('Unsupported file. Export a supported inventory, register, CBAM pack, consolidated report or calculation estimate from MatterCount.');
  }
}
export type RebuiltRecord=ReturnType<typeof rebuildRecord>;
export interface RecordAttachment {id:string;fileName:string;sha256:string;sizeBytes:number;reference:string}
export interface RecordSnapshot {recordId:string;snapshotId:string;kind:RecordKind;title:string;savedAt:string;sha256:string;verification:'SERVER_REBUILT';attachmentCount:number}
export interface StoredRecord {schemaVersion:'mattercount-private-record/1';title:string;kind:RecordKind;record:RebuiltRecord['record'];attachments:RecordAttachment[]}
