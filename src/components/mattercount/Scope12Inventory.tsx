/**
 * Green Ledger Scope 1 and 2 inventory (GL-S06, Scope 1 and 2 part), browser only.
 *
 * - No login, email, payment, cookies or storage. State lives in memory. The only way data leaves the page
 *   is a file the user chooses to download.
 * - Every quantity, period, evidence note and instrument detail is typed by the user. A blank entry is UNKNOWN, never zero.
 * - No emission factor is registered in this version. Every emission figure and total is therefore UNKNOWN with a reason.
 *   The page computes nothing itself: figures come only from src/lib/mattercount/scope12.ts and the registry.
 * - scripts/check_green_ledger_ui.mjs fails the build if network or storage APIs appear in this file.
 *
 * STYLES: every class is gl- prefixed and scoped under .gl-page. They repeat the CBAM pack rules because
 * styled-jsx blocks cannot be shared. scripts/check_green_ledger_ui.mjs checks scope, contrast variables and print rules.
 */
import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import {scope12Draft} from '../../lib/mattercount/estimateHandoff';
import type {EstimateForm} from '../../lib/mattercount/factorEstimate';
import type { RebuiltRecord } from '../../lib/mattercount/recordModel';
import Button from '../ui/Button';
import {
  buildScope12Inventory,
  buildScope12ExportRecord,
  reviewedScope12Bases,
  REVIEWED_METHOD_AUTO,
  REVIEWED_METHOD_VERSION,
  emptyActivity,
  emptyScope12Form,
  exportScope12Csv,
  exportScope12Json,
  MAX_LINES,
  nextLineId,
  parseScope12Import,
  scope12FileName,
} from '../../lib/mattercount/scope12';
import type { CsvTable, Scope12Error, Scope12Form, Scope12Inventory } from '../../lib/mattercount/scope12';
import { ACTIVITY_FIELDS, CONTEXT_FIELDS } from '../../lib/mattercount/scope12Fields';
import { MAX_IMPORT_CHARS } from '../../lib/mattercount/exports';
import type { FieldSpec } from '../../lib/mattercount/fields';
import Scope12Report from './Scope12Report';
import { domId, SelectField, TextField } from './FormFields';
import MatterCountStyles from './MatterCountStyles';
import { hasMatterCountProfile } from '../../lib/mattercount/workspaceProfile';
import type {MatterCountProfile} from '../../lib/mattercount/workspaceProfile';
import { useMatterCountConfirm } from './useMatterCountConfirm';

const download = ( name: string, mime: string, text: string ): void => {
  const url = URL.createObjectURL( new Blob( [ text ], { type: `${ mime };charset=utf-8` } ) );
  const a = document.createElement( 'a' );
  a.href = url;
  a.download = name;
  document.body.appendChild( a );
  a.click();
  a.remove();
  URL.revokeObjectURL( url );
};

interface Props {
  /** Used by the offline UI check to render rows. The page never passes it, so nothing is prefilled. */
  initialForm?: Scope12Form;
  onReport?: (report: Scope12Inventory|null) => void;
  profile?: MatterCountProfile;
  onPrepareRecord?: (record:RebuiltRecord['record'])=>void;
  onEstimateActivity?:(form:EstimateForm)=>void;
}

const Scope12Tool: React.FC<Props> = ( { initialForm, onReport, profile, onPrepareRecord, onEstimateActivity } ) => {
  const [ askConfirm, confirmDialog ] = useMatterCountConfirm();
  const [ form, setForm ] = React.useState<Scope12Form>( () => initialForm ?? emptyScope12Form() );
  const [ errors, setErrors ] = React.useState<Scope12Error[]>( [] );
  const [ inv, setInv ] = React.useState<Scope12Inventory | null>( null );
  const [ notice, setNotice ] = React.useState<{ kind: 'ok' | 'error'; lines: string[] } | null>( null );
  const [ announce, setAnnounce ] = React.useState( '' );
  const [ focusTarget, setFocusTarget ] = React.useState<{ what: 'errors' | 'report'; n: number }>( { what: 'report', n: 0 } );
  const summaryRef = React.useRef<HTMLDivElement>( null );
  const reportHeadingRef = React.useRef<HTMLHeadingElement>( null );
  const formHeadingRef = React.useRef<HTMLHeadingElement>( null );

  React.useEffect( () => {
    if ( focusTarget.n === 0 ) return;
    if ( focusTarget.what === 'errors' ) summaryRef.current?.focus();
    else reportHeadingRef.current?.focus();
  }, [ focusTarget ] );

  const build = ( state: Scope12Form ): void => {
    const built = buildScope12Inventory( state, new Date().toISOString() );
    if ( built.errors.length > 0 ) {
      setInv( null ); onReport?.(null);
      setErrors( built.errors );
      setAnnounce( `${ built.errors.length } problems found. Fix them and build the inventory again.` );
      setFocusTarget( ( t ) => ( { what: 'errors', n: t.n + 1 } ) );
      return;
    }
    setErrors( [] );
    setInv( built ); onReport?.(built);
    setAnnounce( `Inventory built. ${ built.statusText }` );
    setFocusTarget( ( t ) => ( { what: 'report', n: t.n + 1 } ) );
  };

  const onSubmit = ( e: React.FormEvent ): void => {
    e.preventDefault();
    setNotice( null );
    build( form );
  };

  const errorFor = ( key: string ): string | undefined => errors.find( ( e ) => e.field === key )?.message;
  const focusField = ( key: string ): void => {
    const el=document.getElementById(domId(`s12.${ key }`))??formHeadingRef.current;
    for(let p=el?.parentElement;p;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true;
    el?.focus();
  };

  const onImport = ( e: React.ChangeEvent<HTMLInputElement> ): void => {
    const file = e.target.files?.[ 0 ];
    e.target.value = '';
    if ( !file ) return;
    if ( file.size > MAX_IMPORT_CHARS * 4 ) {
      setNotice( { kind: 'error', lines: [ 'The file is too large to be a saved inventory.' ] } );
      return;
    }
    file.text().then( ( text ) => {
      const out = parseScope12Import( text );
      if ( !out.ok ) {
        setNotice( { kind: 'error', lines: [ out.message ] } );
        setAnnounce( `Import failed. ${ out.message }` );
        return;
      }
      setForm( out.form );
      setNotice( { kind: 'ok', lines: [ 'File loaded. The inventory was rebuilt from its entries.' ] } );
      build( out.form );
    } ).catch( () => setNotice( { kind: 'error', lines: [ 'The file could not be read.' ] } ) );
  };

  const onClear = (): void => {
    setForm( emptyScope12Form() );
    setErrors( [] );
    setInv( null ); onReport?.(null);
    setNotice( null );
    setAnnounce( 'Form cleared.' );
    formHeadingRef.current?.focus();
  };

  const edit = (change: (form:Scope12Form)=>Scope12Form):void => {setForm(change);setInv(null);onReport?.(null);};
  const patchContext = ( id: string, v: string ): void => edit( ( f ) => ( { ...f, context: { ...f.context, [ id ]: v } } ) );
  const patchLine = ( rowId: string, id: string, v: string ): void =>
    edit( ( f ) => ( { ...f, lines: f.lines.map( ( r ) => ( r.id === rowId ? { ...r, [ id ]: v } : r ) ) } ) );

  const bases=reviewedScope12Bases(form.context);
  const guidedSpec:FieldSpec={id:'reviewed-method',label:'Choose greenhouse gas basis for guided factor matching',kind:'select',options:[{value:'',label:'Choose basis'},...bases.map(b=>({value:b,label:b}))],help:'When you select a basis, each line must match exactly one active reviewed factor for its geography, dates, activity and unit. Ambiguities remain UNKNOWN.',collect:'The greenhouse gas basis required for your report.'};
  const control = ( key: string, spec: FieldSpec, value: string, onChange: ( v: string ) => void ): React.ReactNode =>
    spec.kind === 'select'
      ? <SelectField key={ key } idBase={ `s12.${ key }` } spec={ spec } value={ value } options={ spec.options ?? [] } onChange={ onChange } error={ errorFor( key ) } />
      : <TextField key={ key } idBase={ `s12.${ key }` } spec={ spec } value={ value } onChange={ onChange } error={ errorFor( key ) } />;

  return (
    <div className="gl-wrap">{confirmDialog}
      <section className="gl-intro" aria-label="Import inventory">
        <div className="gl-import gl-no-print">
          <div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="gl-import-file-s12" className="gl-label">Open a saved inventory (JSON file)</label>
          <input id="gl-import-file-s12" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onImport } /></div>

        </div>
        { notice ? (
          <div className={ `gl-notice ${ notice.kind === 'error' ? 'is-error' : 'is-ok' }` } role={ notice.kind === 'error' ? 'alert' : 'status' }>
            <strong>{ notice.kind === 'error' ? 'Error: ' : 'Done. ' }</strong>
            { notice.lines.map( ( l, i ) => <p key={ i }>{ l }</p> ) }
          </div>
        ) : null }
      </section>

      <div className="gl-sr" role="status" aria-live="polite">{ announce }</div>

      <form className="gl-form gl-no-print public-unboxed-layout" data-public-task-frame="idle" onSubmit={ onSubmit } noValidate aria-labelledby="gl-form-heading-s12">
        <h2 id="gl-form-heading-s12" tabIndex={ -1 } ref={ formHeadingRef }>Your activity data</h2>
        <p className="gl-hint">Every field is optional. A blank field is listed as UNKNOWN. Use plain digits and a point for decimals, for example 100 or 0.5. Dates are written YYYY-MM-DD.</p>

        { errors.length > 0 ? (
          <div className="gl-error-summary" role="alert" tabIndex={ -1 } ref={ summaryRef } aria-labelledby="gl-error-summary-heading-s12">
            <h3 id="gl-error-summary-heading-s12">There { errors.length === 1 ? 'is 1 problem' : `are ${ errors.length } problems` } with your entries</h3>
            <ul>
              { errors.map( ( e, i ) => (
                <li key={ `${ e.field }-${ i }` }>
                  <a href={ `#${ domId( `s12.${ e.field }` ) }` } onClick={ ( ev ) => { ev.preventDefault(); focusField( e.field ); } }>{ e.message }</a>
                </li>
              ) ) }
            </ul>
          </div>
        ) : null }

        <fieldset className="gl-fieldset">
          <legend>Organisation and reporting period</legend>
          {hasMatterCountProfile(profile)&&<div className="gl-actions"><Button variant="secondary" onClick={async()=>{if(form.lines.length&&!(await askConfirm('Apply profile details? Existing activity dates and records will not change.')))return;edit(f=>({...f,context:{...f.context,organisation:profile.organisation||f.context.organisation,period_start:profile.periodStart||f.context.period_start,period_end:profile.periodEnd||f.context.period_end,geography:profile.geography||f.context.geography}}));}}>Use workspace profile</Button></div>}
          <div className="gl-grid">
            { CONTEXT_FIELDS.filter(s=>!['method_id','method_version','gwp_basis'].includes(s.id)).map( ( s ) => control( `context.${ s.id }`, s, form.context[ s.id as keyof typeof form.context ], ( v ) => patchContext( s.id, v ) ) ) }
          </div>
          {bases.length>0?<SelectField idBase="s12.guided-method" spec={guidedSpec} value={form.context.method_id===REVIEWED_METHOD_AUTO?form.context.gwp_basis:''} options={guidedSpec.options??[]} onChange={v=>edit(f=>({...f,context:{...f.context,method_id:v?REVIEWED_METHOD_AUTO:'',method_version:v?REVIEWED_METHOD_VERSION:'',gwp_basis:v}}))}/>:<p className="gl-hint">No reviewed methods match the stated geography and reporting period yet.</p>}
          <details open={ Boolean(form.context.method_id || form.context.method_version || form.context.gwp_basis) || undefined }><summary>Calculation method and GWP details (advanced)</summary><p className="gl-hint">Activity records can be collected first. Choose method details only when a reviewed factor is applicable.</p><div className="gl-grid">
            { CONTEXT_FIELDS.filter(s=>['method_id','method_version','gwp_basis'].includes(s.id)).map( ( s ) => control( `context.${ s.id }`, s, form.context[ s.id as keyof typeof form.context ], ( v ) => patchContext( s.id, v ) ) ) }
          </div></details>
        </fieldset>

        <fieldset className="gl-fieldset">
          <legend>Activity lines</legend>
          <p className="gl-hint">Add one line for each fuel or purchased energy use at each site and period. Instrument fields are for Scope 2 market-based only.</p>
          <div className="gl-actions">
            <Button type="button" className="gl-btn" variant="secondary" disabled={ form.lines.length >= MAX_LINES } onClick={ () => edit( ( f ) => ( { ...f, lines: [ ...f.lines, emptyActivity( nextLineId( f.lines ) ) ] } ) ) }>Add an activity line</Button>
          </div>
        </fieldset>
        { form.lines.map( ( r, index ) => (
          <fieldset className="gl-fieldset gl-line" key={ r.id }>
            <legend>Activity line { index + 1 } ({ r.id })</legend>
            <div className="gl-grid">
              { ACTIVITY_FIELDS.filter(s=>!s.id.startsWith('instrument_')).map( ( s ) => control( `lines.${ r.id }.${ s.id }`, s, r[ s.id as keyof typeof r ], ( v ) => patchLine( r.id, s.id, v ) ) ) }
            </div>
            <details open={ ACTIVITY_FIELDS.some(s=>s.id.startsWith('instrument_') && Boolean(r[s.id as keyof typeof r])) || errors.some(e=>e.field.startsWith('lines.'+r.id+'.instrument_')) || undefined }><summary>Market-based instrument details (Scope 2 only)</summary><div className="gl-grid">
              { ACTIVITY_FIELDS.filter(s=>s.id.startsWith('instrument_')).map( ( s ) => control( `lines.${ r.id }.${ s.id }`, s, r[ s.id as keyof typeof r ], ( v ) => patchLine( r.id, s.id, v ) ) ) }
            </div></details>
            {onEstimateActivity&&<Button type="button" variant="secondary" onClick={()=>onEstimateActivity(scope12Draft(form,r))}>Estimate this activity</Button>}
            <Button type="button" className="gl-btn" variant="secondary" onClick={ () => edit( ( f ) => ( { ...f, lines: f.lines.filter( ( x ) => x.id !== r.id ) } ) ) }>Remove activity line { index + 1 }</Button>
          </fieldset>
        ) ) }

        <div className="gl-actions">
          <Button type="submit" className="gl-btn gl-btn-primary" variant="primary">{ inv ? 'Build the inventory again' : 'Build the inventory' }</Button>
          <Button type="button" className="gl-btn" variant="secondary" onClick={ onClear }>Clear the form</Button>
        </div>
      </form>

      { inv ? (
        <Scope12Report
          inv={ inv }
          headingRef={ reportHeadingRef }
          onEdit={ () => formHeadingRef.current?.focus() }
          onPrint={ printReport }
          onDownloadJson={ () => download( scope12FileName( inv, 'json' ), 'application/json', exportScope12Json( inv ) ) }
          onDownloadCsv={ ( t: CsvTable ) => download( scope12FileName( inv, t ), 'text/csv', exportScope12Csv( inv, t ) ) }
        />
      ) : null }

      {inv&&onPrepareRecord&&<div className="gl-actions gl-no-print"><Button variant="primary" onClick={()=>onPrepareRecord(buildScope12ExportRecord(inv))}>Prepare private save</Button></div>}
      <MatterCountStyles />
    </div>
  );
};

export default Scope12Tool;
