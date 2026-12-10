/**
 * MatterCount case files: pure helpers, no network, no storage.
 *
 * A case is kept in one JSON file on the user's device, like the calculator's own export. It holds
 * numbered versions; each version carries the calculator record, an evidence index and the user's
 * check of each input. Opening a case recomputes every figure from the saved inputs, exactly as
 * the calculator's import does, so a figure stored in the file is never trusted.
 */
import { BLANK_EMISSIONS_CONTEXT } from '../greenLedger/emissions';
import { buildExportRecord, parseImport } from '../greenLedger/exports';
import type { ExportRecord } from '../greenLedger/exports';
import { buildReport } from '../greenLedger/report';
import type { ReportModel } from '../greenLedger/report';

export const CASE_SCHEMA_VERSION = 'mattercount-case/1';
export const MAX_CASE_FILE_CHARS = 4_000_000;
export const MAX_VERSIONS = 100;
export const MAX_EVIDENCE = 50;
export const MAX_EVIDENCE_FILE_BYTES = 50 * 1024 * 1024;

export type FactState = 'PROPOSED' | 'MANUAL' | 'CONFIRMED' | 'CONFLICT' | 'UNABLE';

export interface EvidenceRow {
  id: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  fieldId: string;
  sourceLocator: string;
  passage: string;
}

export interface Confirmation { state: FactState; evidenceId: string; note: string }

export interface CaseVersion {
  version: number;
  savedAt: string;
  issuedAt: string;
  headline: string;
  record: ExportRecord;
  evidence: EvidenceRow[];
  confirmations: Record<string, Confirmation>;
}

export interface CaseFile {
  schemaVersion: typeof CASE_SCHEMA_VERSION;
  title: string;
  siteLabel: string;
  versions: CaseVersion[];
}

export const FACT_LABELS: Record<FactState, string> = {
  PROPOSED: 'Not checked yet',
  MANUAL: 'Entered by me',
  CONFIRMED: 'Confirmed against a source',
  CONFLICT: 'Sources disagree',
  UNABLE: 'Cannot confirm',
};

export const FACT_STATES: FactState[] = [ 'PROPOSED', 'MANUAL', 'CONFIRMED', 'CONFLICT', 'UNABLE' ];

export interface KeyInput { fieldId: string; section: string; label: string; value: string }

const slug = ( text: string ): string =>
  text.toLowerCase().replace( /[^a-z0-9]+/g, '-' ).replace( /^-+|-+$/g, '' ).slice( 0, 40 ) || 'item';

/** Every input the report shows, with a stable id for attaching a check to it. */
export const keyInputs = ( model: ReportModel ): KeyInput[] => {
  const out: KeyInput[] = [];
  const seen = new Set<string>();
  const add = ( section: string, prefix: string, label: string, value: string ) => {
    let id = `${ prefix }.${ slug( label ) }`;
    for ( let n = 2; seen.has( id ); n += 1 ) id = `${ prefix }.${ slug( label ) }-${ n }`;
    seen.add( id );
    out.push( { fieldId: id, section, label, value } );
  };
  model.inputs.project.forEach( ( r ) => add( 'Project', 'project', r.label, r.value ) );
  model.inputs.lines.forEach( ( line, i ) => line.rows.forEach( ( r ) => add( line.title, `line-${ i + 1 }`, r.label, r.value ) ) );
  return out;
};

/** Rebuild the assessment from a record. `parseImport` recomputes from the inputs. */
export const modelFromRecord = ( record: unknown, generatedAt: string ):
  | { ok: true; model: ReportModel; warnings: string[] }
  | { ok: false; message: string } => {
  const outcome = parseImport( typeof record === 'string' ? record : JSON.stringify( record ) );
  if ( !outcome.ok ) return { ok: false, message: outcome.message };
  const model = buildReport( outcome.input, {
    generatedAt,
    emissionsContext: BLANK_EMISSIONS_CONTEXT,
    tariffSteps: outcome.tariffSteps,
    hoursSteps: outcome.hoursSteps,
  } );
  if ( model.raw.result.errors.length > 0 ) return { ok: false, message: 'The figures in this file do not calculate. Fix them in the calculator and export again.' };
  return { ok: true, model, warnings: outcome.warnings.map( ( w ) => w.message ) };
};

export const recordFromModel = ( model: ReportModel ): ExportRecord => buildExportRecord( model );

export const confirmationSummary = ( inputs: KeyInput[], confirmations: Record<string, Confirmation> ) => {
  const counts: Record<FactState, number> = { PROPOSED: 0, MANUAL: 0, CONFIRMED: 0, CONFLICT: 0, UNABLE: 0 };
  inputs.forEach( ( i ) => { counts[ confirmations[ i.fieldId ]?.state ?? 'PROPOSED' ] += 1; } );
  return { total: inputs.length, counts, open: counts.PROPOSED + counts.CONFLICT + counts.UNABLE };
};

/** SHA-256 of a chosen file, computed in the browser. The file is not sent anywhere.
 *  A checksum shows the bytes are the same later. It does not show the document is genuine. */
export const fileSha256 = async ( file: File ): Promise<string> => {
  const digest = await crypto.subtle.digest( 'SHA-256', await file.arrayBuffer() );
  return Array.from( new Uint8Array( digest ) ).map( ( b ) => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
};

export const newEvidenceId = ( existing: EvidenceRow[] ): string => {
  let n = existing.length + 1;
  while ( existing.some( ( e ) => e.id === `ev-${ n }` ) ) n += 1;
  return `ev-${ n }`;
};

// ---------------------------------------------------------------- case file read

const isObj = ( v: unknown ): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray( v );
const str = ( v: unknown, max: number ): string => ( typeof v === 'string' ? v.replace( /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '' ).slice( 0, max ) : '' );
const HEX64 = /^[0-9a-f]{64}$/;
const FIELD_ID = /^[A-Za-z0-9._-]{1,100}$/;

const readEvidence = ( raw: unknown ): EvidenceRow[] => {
  if ( !Array.isArray( raw ) ) return [];
  const seen = new Set<string>();
  const out: EvidenceRow[] = [];
  for ( const r of raw.slice( 0, MAX_EVIDENCE ) ) {
    if ( !isObj( r ) ) continue;
    const id = str( r.id, 40 );
    if ( !id || seen.has( id ) ) continue;
    seen.add( id );
    const sha = str( r.sha256, 64 );
    const fieldId = str( r.fieldId, 100 );
    out.push( {
      id,
      fileName: str( r.fileName, 200 ),
      sha256: HEX64.test( sha ) ? sha : '',
      sizeBytes: typeof r.sizeBytes === 'number' && Number.isInteger( r.sizeBytes ) && r.sizeBytes >= 0 ? r.sizeBytes : 0,
      fieldId: FIELD_ID.test( fieldId ) ? fieldId : '',
      sourceLocator: str( r.sourceLocator, 200 ),
      passage: str( r.passage, 1000 ),
    } );
  }
  return out;
};

const readConfirmations = ( raw: unknown, evidence: EvidenceRow[] ): Record<string, Confirmation> => {
  if ( !isObj( raw ) ) return {};
  const ids = new Set( evidence.map( ( e ) => e.id ) );
  const out: Record<string, Confirmation> = {};
  Object.entries( raw ).slice( 0, 300 ).forEach( ( [ key, v ] ) => {
    if ( !FIELD_ID.test( key ) || !isObj( v ) ) return;
    const state = FACT_STATES.includes( v.state as FactState ) ? v.state as FactState : 'PROPOSED';
    const evidenceId = str( v.evidenceId, 40 );
    out[ key ] = { state, evidenceId: ids.has( evidenceId ) ? evidenceId : '', note: str( v.note, 300 ) };
  } );
  return out;
};

/** Read a case file. Versions are shape-checked here; each record is recomputed when opened. */
export const parseCaseFile = ( text: string ): { ok: true; file: CaseFile } | { ok: false; message: string } => {
  if ( text.length > MAX_CASE_FILE_CHARS ) return { ok: false, message: 'The file is too large to be a MatterCount case.' };
  let parsed: unknown;
  try { parsed = JSON.parse( text ); } catch { return { ok: false, message: 'The file is not valid JSON.' }; }
  if ( !isObj( parsed ) || parsed.schemaVersion !== CASE_SCHEMA_VERSION || !Array.isArray( parsed.versions ) ) {
    return { ok: false, message: 'This file is not a MatterCount case file. To start from a calculator file, choose New case.' };
  }
  const versions: CaseVersion[] = [];
  for ( const v of parsed.versions.slice( 0, MAX_VERSIONS ) ) {
    if ( !isObj( v ) || !isObj( v.record ) ) continue;
    const evidence = readEvidence( v.evidence );
    versions.push( {
      version: versions.length + 1,
      savedAt: str( v.savedAt, 40 ),
      issuedAt: str( v.issuedAt, 40 ),
      headline: str( v.headline, 200 ),
      record: v.record as unknown as ExportRecord,
      evidence,
      confirmations: readConfirmations( v.confirmations, evidence ),
    } );
  }
  if ( versions.length === 0 ) return { ok: false, message: 'This case file has no saved versions.' };
  return { ok: true, file: { schemaVersion: CASE_SCHEMA_VERSION, title: str( parsed.title, 120 ), siteLabel: str( parsed.siteLabel, 120 ), versions } };
};

export const caseFileName = ( title: string ): string =>
  `mattercount-case-${ slug( title || 'energy' ) }.json`;
