/**
 * Green Ledger free energy saving calculator (GL-S01), browser only.
 *
 * - No login, email, payment, cookies or storage. State lives in memory. The only way data
 *   leaves the page is a file the user chooses to download.
 * - No network call is made by this component or by src/lib/mattercount. scripts/check_green_ledger_ui.mjs
 *   fails the build if fetch, XMLHttpRequest, localStorage, sessionStorage, indexedDB, sendBeacon or
 *   document.cookie appear in either place.
 * - All figures come from the deterministic engine in src/lib/mattercount. This file lays out the
 *   form and the report and adds no numbers.
 * - Blank is UNKNOWN and 0 is a stated zero, so no numeric field has a default value.
 *
 * STYLES: every class is gl- prefixed and scoped under .gl-page, because the globally imported
 * src/styles/*.css declares unscoped rules for generic names. Colour pairs are checked by
 * scripts/check_green_ledger_ui.mjs, which reads the --gl-* variables declared below.
 */
import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import Button from '../ui/Button';
import ActionDisclosure from '../ui/ActionDisclosure';
import { BLANK_EMISSIONS_CONTEXT } from '../../lib/mattercount/emissions';
import { buildReport, labelForFieldId } from '../../lib/mattercount/report';
import type { ReportModel } from '../../lib/mattercount/report';
import { exportCsv, exportFileName, exportJson, MAX_IMPORT_CHARS, parseImport } from '../../lib/mattercount/exports';
import { emptyForm, emptyLine, formToInput, inputToForm, nextLineId, parseSteps } from '../../lib/mattercount/form';
import type { FormState, LineForm } from '../../lib/mattercount/form';
import { ELECTRIC_UNIT_OPTIONS, LINE_FIELDS, PROJECT_FIELDS, SENSITIVITY_FIELDS, UNIT_OPTIONS } from '../../lib/mattercount/fields';
import type { FieldOption, FieldSpec } from '../../lib/mattercount/fields';
import AssessmentReport from './AssessmentReport';
import { CheckboxField, domId, SelectField, TextField } from './FormFields';
import MatterCountStyles from './MatterCountStyles';

const MAX_UI_LINES = 20;

const spec = ( list: readonly FieldSpec[], id: string ): FieldSpec => {
  const found = list.find( ( f ) => f.id === id );
  if ( !found ) throw new Error( `Unknown field ${ id }` );
  return found;
};
const P = ( id: string ): FieldSpec => spec( PROJECT_FIELDS, id );
const L = ( id: string ): FieldSpec => spec( LINE_FIELDS, id );
const S = ( id: string ): FieldSpec => spec( SENSITIVITY_FIELDS, id );

interface ErrorItem {
  key: string;
  message: string;
}

const sideUnitOptions = ( unit: string ): FieldOption[] => {
  const same: FieldOption = { value: '', label: 'Same as line unit' };
  if ( unit === 'kWh' ) return [ same, { value: 'MWh', label: 'MWh' } ];
  if ( unit === 'MWh' ) return [ same, { value: 'kWh', label: 'kWh' } ];
  return [ same ];
};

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

const EnergyCalculator: React.FC<{ onPrepareCase?: ( report: ReportModel ) => void }> = ( { onPrepareCase } ) => {
  const [ form, setForm ] = React.useState<FormState>( emptyForm );
  const [ errors, setErrors ] = React.useState<ErrorItem[]>( [] );
  const [ report, setReport ] = React.useState<ReportModel | null>( null );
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

  const editForm = (change:(state:FormState)=>FormState):void=>{setForm(change);setReport(null);};
  const setProject = <K extends keyof FormState['project']>( key: K, value: FormState['project'][K] ): void =>
    editForm( ( f ) => ( { ...f, project: { ...f.project, [ key ]: value } } ) );

  const setLine = ( id: string, patch: Partial<LineForm> ): void =>
    editForm( ( f ) => ( { ...f, lines: f.lines.map( ( l ) => ( l.id === id ? { ...l, ...patch } : l ) ) } ) );

  const setMode = ( line: LineForm, mode: 'A' | 'B' ): void => {
    if ( mode === 'B' ) {
      const unit = line.unit === 'kWh' || line.unit === 'MWh' ? line.unit : 'kWh';
      setLine( line.id, { mode, carrier: 'electricity', unit, baseline_unit: '', post_unit: '' } );
    } else {
      setLine( line.id, { mode } );
    }
  };

  const addLine = (): void =>
    editForm( ( f ) => ( f.lines.length >= MAX_UI_LINES ? f : { ...f, lines: [ ...f.lines, emptyLine( nextLineId( f.lines ) ) ] } ) );

  const removeLine = ( id: string ): void =>
    editForm( ( f ) => ( f.lines.length <= 1 ? f : { ...f, lines: f.lines.filter( ( l ) => l.id !== id ) } ) );

  const run = ( state: FormState ): ReportModel | null => {
    const input = formToInput( state );
    const model = buildReport( input, {
      generatedAt: new Date().toISOString(),
      emissionsContext: BLANK_EMISSIONS_CONTEXT,
      tariffSteps: parseSteps( state.tariff_steps ),
      hoursSteps: parseSteps( state.hours_steps ),
    } );
    const problems = model.raw.result.errors;
    if ( problems.length > 0 ) {
      setReport( null );
      setErrors( problems.map( ( e ) => ( { key: e.field, message: e.message.split( e.field ).join( labelForFieldId( input, e.field ) ) } ) ) );
      setAnnounce( `${ problems.length } problems found. Fix them and calculate again.` );
      setFocusTarget( ( t ) => ( { what: 'errors', n: t.n + 1 } ) );
      return null;
    }
    setErrors( [] );
    setReport( model );
    setAnnounce( `Estimate calculated. ${ model.status.text }.` );
    setFocusTarget( ( t ) => ( { what: 'report', n: t.n + 1 } ) );
    return model;
  };

  const onSubmit = ( e: React.FormEvent ): void => {
    e.preventDefault();
    setNotice( null );
    run( form );
  };

  const errorFor = ( key: string ): string | undefined => errors.find( ( e ) => e.key === key )?.message;

  const focusField = ( key: string ): void => {
    const el = document.getElementById( domId( key ) ) ?? formHeadingRef.current;
    for(let p=el?.parentElement;p;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true;
    el?.focus();
  };

  const onEdit = (): void => formHeadingRef.current?.focus();

  const onImport = ( e: React.ChangeEvent<HTMLInputElement> ): void => {
    const file = e.target.files?.[ 0 ];
    e.target.value = '';
    if ( !file ) return;
    if ( file.size > MAX_IMPORT_CHARS * 4 ) {
      setNotice( { kind: 'error', lines: [ 'The file is too large to be an assessment record.' ] } );
      return;
    }
    file.text().then( ( text ) => {
      const out = parseImport( text );
      if ( !out.ok ) {
        setNotice( { kind: 'error', lines: [ out.message ] } );
        setAnnounce( `Import failed. ${ out.message }` );
        return;
      }
      const next = inputToForm( out.input, out.tariffSteps.join( ', ' ), out.hoursSteps.join( ', ' ) );
      setForm( next );
      setNotice( { kind: 'ok', lines: [ 'File loaded. Every figure was recomputed from its inputs.', ...out.warnings.map( ( w ) => w.message ) ] } );
      run( next );
    } ).catch( () => setNotice( { kind: 'error', lines: [ 'The file could not be read.' ] } ) );
  };

  const onClear = (): void => {
    setForm( emptyForm() );
    setErrors( [] );
    setReport( null );
    setNotice( null );
    setAnnounce( 'Form cleared.' );
    formHeadingRef.current?.focus();
  };

  return (
    <div className="gl-wrap" data-gl-tool="energy">
      <section className="gl-intro" aria-labelledby="gl-form-heading">
        <div className="gl-energy-start gl-no-print">
          <h2 id="gl-form-heading" tabIndex={ -1 } ref={ formHeadingRef }>Estimate energy savings</h2>
          <ActionDisclosure className="gl-import gl-import-disclosure gl-no-print" summary="Open assessment file" variant="quiet" size="sm">
            <div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="gl-import-file" className="gl-label">Assessment file (JSON)</label>
            <input id="gl-import-file" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onImport } /></div>
          </ActionDisclosure>
        </div>
        { notice ? (
          <div className={ `gl-notice ${ notice.kind === 'error' ? 'is-error' : 'is-ok' }` } role={ notice.kind === 'error' ? 'alert' : 'status' }>
            <strong>{ notice.kind === 'error' ? 'Error: ' : 'Done. ' }</strong>
            { notice.lines.map( ( l, i ) => <p key={ i }>{ l }</p> ) }
          </div>
        ) : null }
      </section>

      <div className="gl-sr" role="status" aria-live="polite">{ announce }</div>

      <form className="gl-form gl-no-print public-unboxed-layout" data-public-task-frame="idle" onSubmit={ onSubmit } noValidate aria-labelledby="gl-form-heading">
        <p className="gl-hint">A blank field makes only the results that need it UNKNOWN. Enter 0 only for a measured or stated zero.</p>

        { errors.length > 0 ? (
          <div className="gl-error-summary" role="alert" tabIndex={ -1 } ref={ summaryRef } aria-labelledby="gl-error-summary-heading">
            <h3 id="gl-error-summary-heading">There { errors.length === 1 ? 'is 1 problem' : `are ${ errors.length } problems` } with your entries</h3>
            <ul>
              { errors.map( ( e, i ) => (
                <li key={ `${ e.key }-${ i }` }>
                  <a href={ `#${ domId( e.key ) }` } onClick={ ( ev ) => { ev.preventDefault(); focusField( e.key ); } }>{ e.message }</a>
                </li>
              ) ) }
            </ul>
          </div>
        ) : null }

        <fieldset className="gl-fieldset">
          <legend>Project and basic economics</legend>
          <p className="gl-hint">Start with the period, energy quantities and tariff. Open advanced details for payback, NPV and sector context.</p>
          <div className="gl-grid">
            <TextField idBase="project.project_name" spec={ P( 'project_name' ) } value={ form.project.project_name } onChange={ ( v ) => setProject( 'project_name', v ) } />
            <TextField idBase="project.site_label" spec={ P( 'site_label' ) } value={ form.project.site_label } onChange={ ( v ) => setProject( 'site_label', v ) } />
            <TextField idBase="project.periods_per_year" spec={ P( 'periods_per_year' ) } value={ form.project.periods_per_year } onChange={ ( v ) => setProject( 'periods_per_year', v ) } error={ errorFor( 'project.periods_per_year' ) } />
            <TextField idBase="project.other_annual_cost_change_inr" spec={ P( 'other_annual_cost_change_inr' ) } value={ form.project.other_annual_cost_change_inr } onChange={ ( v ) => setProject( 'other_annual_cost_change_inr', v ) } error={ errorFor( 'project.other_annual_cost_change_inr' ) } />
            <CheckboxField idBase="project.no_other_cost_change" spec={ P( 'no_other_cost_change' ) } checked={ form.project.no_other_cost_change } onChange={ ( v ) => setProject( 'no_other_cost_change', v ) } />
          </div>
          <details open={ Boolean(form.project.capex_inr || form.project.discount_rate_pct || form.project.horizon_years || form.project.sector_profile) || errors.some(e=>/project\.(capex_inr|discount_rate_pct|horizon_years|sector_profile)/.test(e.key)) || undefined }>
            <summary>Advanced project economics (optional)</summary>
            <div className="gl-grid">
            <SelectField idBase="project.sector_profile" spec={ P( 'sector_profile' ) } value={ form.project.sector_profile } options={ P( 'sector_profile' ).options ?? [] } onChange={ ( v ) => setProject( 'sector_profile', v ) } />
            <TextField idBase="project.capex_inr" spec={ P( 'capex_inr' ) } value={ form.project.capex_inr } onChange={ ( v ) => setProject( 'capex_inr', v ) } error={ errorFor( 'project.capex_inr' ) } />
            <TextField idBase="project.discount_rate_pct" spec={ P( 'discount_rate_pct' ) } value={ form.project.discount_rate_pct } onChange={ ( v ) => setProject( 'discount_rate_pct', v ) } error={ errorFor( 'project.discount_rate_pct' ) } />
            <TextField idBase="project.horizon_years" spec={ P( 'horizon_years' ) } value={ form.project.horizon_years } onChange={ ( v ) => setProject( 'horizon_years', v ) } error={ errorFor( 'project.horizon_years' ) } />
            </div>
          </details>
        </fieldset>

        { form.lines.map( ( line, index ) => {
          const key = ( f: string ): string => `${ line.id }.${ f }`;
          const modeB = line.mode === 'B';
          const carrierSpec = L( 'carrier' );
          const carrierOptions = modeB ? ( carrierSpec.options ?? [] ).filter( ( o ) => o.value === 'electricity' ) : ( carrierSpec.options ?? [] );
          const unitOptions = modeB ? ELECTRIC_UNIT_OPTIONS : UNIT_OPTIONS;
          return (
            <fieldset className="gl-fieldset gl-line" key={ line.id }>
              <legend>Energy line { index + 1 }</legend>
              <div className="gl-grid">
                <SelectField idBase={ key( 'mode' ) } spec={ L( 'mode' ) } value={ line.mode } options={ L( 'mode' ).options ?? [] } onChange={ ( v ) => setMode( line, v === 'B' ? 'B' : 'A' ) } error={ errorFor( key( 'mode' ) ) } />
                <SelectField idBase={ key( 'carrier' ) } spec={ carrierSpec } value={ line.carrier } options={ carrierOptions } onChange={ ( v ) => setLine( line.id, { carrier: v } ) } error={ errorFor( key( 'carrier' ) ) } />
                { line.carrier === 'other' ? (
                  <TextField idBase={ key( 'carrier_label' ) } spec={ L( 'carrier_label' ) } value={ line.carrier_label } onChange={ ( v ) => setLine( line.id, { carrier_label: v } ) } />
                ) : null }
                <SelectField idBase={ key( 'unit' ) } spec={ L( 'unit' ) } value={ line.unit } options={ unitOptions } onChange={ ( v ) => setLine( line.id, { unit: v, baseline_unit: '', post_unit: '' } ) } error={ errorFor( key( 'unit' ) ) } />
                { modeB ? (
                  <>
                    <TextField idBase={ key( 'power_kw_before' ) } spec={ L( 'power_kw_before' ) } value={ line.power_kw_before } onChange={ ( v ) => setLine( line.id, { power_kw_before: v } ) } error={ errorFor( key( 'power_kw_before' ) ) } />
                    <TextField idBase={ key( 'power_kw_after' ) } spec={ L( 'power_kw_after' ) } value={ line.power_kw_after } onChange={ ( v ) => setLine( line.id, { power_kw_after: v } ) } error={ errorFor( key( 'power_kw_after' ) ) } />
                    <TextField idBase={ key( 'hours_per_period' ) } spec={ L( 'hours_per_period' ) } value={ line.hours_per_period } onChange={ ( v ) => setLine( line.id, { hours_per_period: v } ) } error={ errorFor( key( 'hours_per_period' ) ) } />
                    <TextField idBase={ key( 'load_fraction' ) } spec={ L( 'load_fraction' ) } value={ line.load_fraction } onChange={ ( v ) => setLine( line.id, { load_fraction: v } ) } error={ errorFor( key( 'load_fraction' ) ) } />
                  </>
                ) : (
                  <>
                    <TextField idBase={ key( 'baseline_qty' ) } spec={ L( 'baseline_qty' ) } value={ line.baseline_qty } onChange={ ( v ) => setLine( line.id, { baseline_qty: v } ) } error={ errorFor( key( 'baseline_qty' ) ) } />
                    <SelectField idBase={ key( 'baseline_unit' ) } spec={ L( 'baseline_unit' ) } value={ line.baseline_unit } options={ sideUnitOptions( line.unit ) } onChange={ ( v ) => setLine( line.id, { baseline_unit: v } ) } />
                    <TextField idBase={ key( 'post_qty' ) } spec={ L( 'post_qty' ) } value={ line.post_qty } onChange={ ( v ) => setLine( line.id, { post_qty: v } ) } error={ errorFor( key( 'post_qty' ) ) } />
                    <SelectField idBase={ key( 'post_unit' ) } spec={ L( 'post_unit' ) } value={ line.post_unit } options={ sideUnitOptions( line.unit ) } onChange={ ( v ) => setLine( line.id, { post_unit: v } ) } />
                  </>
                ) }
                <TextField idBase={ key( 'tariff_inr_per_unit' ) } spec={ L( 'tariff_inr_per_unit' ) } value={ line.tariff_inr_per_unit } onChange={ ( v ) => setLine( line.id, { tariff_inr_per_unit: v } ) } error={ errorFor( key( 'tariff_inr_per_unit' ) ) } />
                <TextField idBase={ key( 'tariff_source_note' ) } spec={ L( 'tariff_source_note' ) } value={ line.tariff_source_note } onChange={ ( v ) => setLine( line.id, { tariff_source_note: v } ) } />
                <SelectField idBase={ key( 'baseline_basis' ) } spec={ L( 'baseline_basis' ) } value={ line.baseline_basis } options={ L( 'baseline_basis' ).options ?? [] } onChange={ ( v ) => setLine( line.id, { baseline_basis: v === 'METERED' || v === 'BILLED' || v === 'ESTIMATED' ? v : '' } ) } error={ errorFor( key( 'baseline_basis' ) ) } />
              </div>
              { form.lines.length > 1 ? (
                <Button type="button" className="gl-btn" variant="secondary" onClick={ () => removeLine( line.id ) }>Remove energy line { index + 1 }</Button>
              ) : null }
            </fieldset>
          );
        } ) }

        <div className="gl-actions">
          <Button type="button" className="gl-btn" variant="secondary" onClick={ addLine } disabled={ form.lines.length >= MAX_UI_LINES }>Add another energy line</Button>
        </div>

        <details className="gl-fieldset" open={ Boolean(form.tariff_steps || form.hours_steps) || undefined }>
          <summary>What-if steps (optional)</summary>
          <div className="gl-grid">
            <TextField idBase="tariff_steps" spec={ S( 'tariff_steps' ) } value={ form.tariff_steps } onChange={ ( v ) => editForm( ( f ) => ( { ...f, tariff_steps: v } ) ) } />
            <TextField idBase="hours_steps" spec={ S( 'hours_steps' ) } value={ form.hours_steps } onChange={ ( v ) => editForm( ( f ) => ( { ...f, hours_steps: v } ) ) } />
          </div>
          <p className="gl-hint">Both boxes need steps for the what-if table to appear. Example: -10, 0, 10.</p>
        </details>

        <div className="gl-actions">
          <Button type="submit" className="gl-btn gl-btn-primary" variant="primary">{ report ? 'Calculate again' : 'Calculate estimate' }</Button>
          <Button type="button" className="gl-btn" variant="secondary" onClick={ onClear }>Clear the form</Button>
        </div>
      </form>

      { report ? (
        <AssessmentReport
          model={ report }
          headingRef={ reportHeadingRef }
          onEdit={ onEdit }
          onPrepareCase={ onPrepareCase && ( () => onPrepareCase( report ) ) }
          onPrint={ printReport }
          onDownloadJson={ () => download( exportFileName( report, 'json' ), 'application/json', exportJson( report ) ) }
          onDownloadCsv={ () => download( exportFileName( report, 'csv' ), 'text/csv', exportCsv( report ) ) }
        />
      ) : null }

      <MatterCountStyles />
    </div>
  );
};

export default EnergyCalculator;
