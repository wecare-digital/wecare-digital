/**
 * Green Ledger free energy saving calculator (GL-S01), browser only.
 *
 * - No login, email, payment, cookies or storage. State lives in memory. The only way data
 *   leaves the page is a file the user chooses to download.
 * - No network call is made by this component or by src/lib/greenLedger. scripts/check_green_ledger_ui.mjs
 *   fails the build if fetch, XMLHttpRequest, localStorage, sessionStorage, indexedDB, sendBeacon or
 *   document.cookie appear in either place.
 * - All figures come from the deterministic engine in src/lib/greenLedger. This file lays out the
 *   form and the report and adds no numbers.
 * - Blank is UNKNOWN and 0 is a stated zero, so no numeric field has a default value.
 *
 * STYLES: every class is gl- prefixed and scoped under .gl-page, because the globally imported
 * src/styles/*.css declares unscoped rules for generic names. Colour pairs are checked by
 * scripts/check_green_ledger_ui.mjs, which reads the --gl-* variables declared below.
 */
import React from 'react';
import { BLANK_EMISSIONS_CONTEXT } from '../../lib/greenLedger/emissions';
import { buildReport, labelForFieldId } from '../../lib/greenLedger/report';
import type { ReportModel } from '../../lib/greenLedger/report';
import { exportCsv, exportFileName, exportJson, MAX_IMPORT_CHARS, parseImport } from '../../lib/greenLedger/exports';
import { emptyForm, emptyLine, formToInput, inputToForm, nextLineId, parseSteps } from '../../lib/greenLedger/form';
import type { FormState, LineForm } from '../../lib/greenLedger/form';
import { ELECTRIC_UNIT_OPTIONS, LINE_FIELDS, PROJECT_FIELDS, SENSITIVITY_FIELDS, UNIT_OPTIONS } from '../../lib/greenLedger/fields';
import type { FieldOption, FieldSpec } from '../../lib/greenLedger/fields';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';
import AssessmentReport from './AssessmentReport';
import { CheckboxField, domId, SelectField, TextField } from './FormFields';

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

const EnergyCalculator: React.FC = () => {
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

  const setProject = <K extends keyof FormState['project']>( key: K, value: FormState['project'][K] ): void =>
    setForm( ( f ) => ( { ...f, project: { ...f.project, [ key ]: value } } ) );

  const setLine = ( id: string, patch: Partial<LineForm> ): void =>
    setForm( ( f ) => ( { ...f, lines: f.lines.map( ( l ) => ( l.id === id ? { ...l, ...patch } : l ) ) } ) );

  const setMode = ( line: LineForm, mode: 'A' | 'B' ): void => {
    if ( mode === 'B' ) {
      const unit = line.unit === 'kWh' || line.unit === 'MWh' ? line.unit : 'kWh';
      setLine( line.id, { mode, carrier: 'electricity', unit, baseline_unit: '', post_unit: '' } );
    } else {
      setLine( line.id, { mode } );
    }
  };

  const addLine = (): void =>
    setForm( ( f ) => ( f.lines.length >= MAX_UI_LINES ? f : { ...f, lines: [ ...f.lines, emptyLine( nextLineId( f.lines ) ) ] } ) );

  const removeLine = ( id: string ): void =>
    setForm( ( f ) => ( f.lines.length <= 1 ? f : { ...f, lines: f.lines.filter( ( l ) => l.id !== id ) } ) );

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
    <div className="gl-wrap">
      <section className="gl-intro" aria-labelledby="gl-intro-heading">
        <h2 id="gl-intro-heading">Estimate the energy and cost saving of a plant measure</h2>
        <p>
          Enter the energy a site uses before and after a measure, such as a more efficient motor, and the tool works out the yearly saving,
          the cost saving in rupees, simple payback and, if you give a discount rate, NPV. Every figure is shown with the steps behind it.
        </p>
        <ul className="gl-list">
          <li>Free. No login, no email and no payment.</li>
          <li>The calculation runs in your browser. { PRODUCT_NAME } does not send what you type to a server and does not store it. Save a file if you want to keep it. The site&apos;s general page analytics still apply, as on every page.</li>
          <li>A blank field is UNKNOWN, never 0. Type 0 only when the value really is zero.</li>
          <li>Emissions are not calculated in this version. No registered, reviewed emission factor is available, so the report says UNKNOWN.</li>
          <li>The result is an estimate from your figures. It is not an energy audit and not a promise of savings.</li>
        </ul>
        <div className="gl-import gl-no-print">
          <label htmlFor="gl-import-file" className="gl-label">Open a saved assessment (JSON file)</label>
          <input id="gl-import-file" className="gl-file" type="file" accept="application/json,.json" onChange={ onImport } />
          <p className="gl-hint">The file is read in your browser. Figures stored in the file are ignored and recomputed from its inputs.</p>
        </div>
        { notice ? (
          <div className={ `gl-notice ${ notice.kind === 'error' ? 'is-error' : 'is-ok' }` } role={ notice.kind === 'error' ? 'alert' : 'status' }>
            <strong>{ notice.kind === 'error' ? 'Error: ' : 'Done. ' }</strong>
            { notice.lines.map( ( l, i ) => <p key={ i }>{ l }</p> ) }
          </div>
        ) : null }
      </section>

      <div className="gl-sr" role="status" aria-live="polite">{ announce }</div>

      <form className="gl-form gl-no-print" onSubmit={ onSubmit } noValidate aria-labelledby="gl-form-heading">
        <h2 id="gl-form-heading" tabIndex={ -1 } ref={ formHeadingRef }>Your figures</h2>
        <p className="gl-hint">Fields are optional. A blank field makes only the results that need it UNKNOWN, and the report lists what is missing. Use the plain digits and a point for decimals, for example 25000 or 0.5.</p>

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
          <legend>Project</legend>
          <div className="gl-grid">
            <TextField idBase="project.project_name" spec={ P( 'project_name' ) } value={ form.project.project_name } onChange={ ( v ) => setProject( 'project_name', v ) } />
            <TextField idBase="project.site_label" spec={ P( 'site_label' ) } value={ form.project.site_label } onChange={ ( v ) => setProject( 'site_label', v ) } />
            <SelectField idBase="project.sector_profile" spec={ P( 'sector_profile' ) } value={ form.project.sector_profile } options={ P( 'sector_profile' ).options ?? [] } onChange={ ( v ) => setProject( 'sector_profile', v ) } />
            <TextField idBase="project.capex_inr" spec={ P( 'capex_inr' ) } value={ form.project.capex_inr } onChange={ ( v ) => setProject( 'capex_inr', v ) } error={ errorFor( 'project.capex_inr' ) } />
            <TextField idBase="project.periods_per_year" spec={ P( 'periods_per_year' ) } value={ form.project.periods_per_year } onChange={ ( v ) => setProject( 'periods_per_year', v ) } error={ errorFor( 'project.periods_per_year' ) } />
            <TextField idBase="project.other_annual_cost_change_inr" spec={ P( 'other_annual_cost_change_inr' ) } value={ form.project.other_annual_cost_change_inr } onChange={ ( v ) => setProject( 'other_annual_cost_change_inr', v ) } error={ errorFor( 'project.other_annual_cost_change_inr' ) } />
            <CheckboxField idBase="project.no_other_cost_change" spec={ P( 'no_other_cost_change' ) } checked={ form.project.no_other_cost_change } onChange={ ( v ) => setProject( 'no_other_cost_change', v ) } />
            <TextField idBase="project.discount_rate_pct" spec={ P( 'discount_rate_pct' ) } value={ form.project.discount_rate_pct } onChange={ ( v ) => setProject( 'discount_rate_pct', v ) } error={ errorFor( 'project.discount_rate_pct' ) } />
            <TextField idBase="project.horizon_years" spec={ P( 'horizon_years' ) } value={ form.project.horizon_years } onChange={ ( v ) => setProject( 'horizon_years', v ) } error={ errorFor( 'project.horizon_years' ) } />
          </div>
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
                <button type="button" className="gl-btn" onClick={ () => removeLine( line.id ) }>Remove energy line { index + 1 }</button>
              ) : null }
            </fieldset>
          );
        } ) }

        <div className="gl-actions">
          <button type="button" className="gl-btn" onClick={ addLine } disabled={ form.lines.length >= MAX_UI_LINES }>Add another energy line</button>
        </div>

        <fieldset className="gl-fieldset">
          <legend>What-if steps (optional)</legend>
          <div className="gl-grid">
            <TextField idBase="tariff_steps" spec={ S( 'tariff_steps' ) } value={ form.tariff_steps } onChange={ ( v ) => setForm( ( f ) => ( { ...f, tariff_steps: v } ) ) } />
            <TextField idBase="hours_steps" spec={ S( 'hours_steps' ) } value={ form.hours_steps } onChange={ ( v ) => setForm( ( f ) => ( { ...f, hours_steps: v } ) ) } />
          </div>
          <p className="gl-hint">Both boxes need steps for the what-if table to appear. Example: -10, 0, 10.</p>
        </fieldset>

        <div className="gl-actions">
          <button type="submit" className="gl-btn gl-btn-primary">{ report ? 'Calculate again' : 'Calculate estimate' }</button>
          <button type="button" className="gl-btn" onClick={ onClear }>Clear the form</button>
        </div>
      </form>

      { report ? (
        <AssessmentReport
          model={ report }
          headingRef={ reportHeadingRef }
          onEdit={ onEdit }
          onPrint={ () => window.print() }
          onDownloadJson={ () => download( exportFileName( report, 'json' ), 'application/json', exportJson( report ) ) }
          onDownloadCsv={ () => download( exportFileName( report, 'csv' ), 'text/csv', exportCsv( report ) ) }
        />
      ) : null }

      <style jsx global>{`
        .gl-page{
          --gl-forest:#1a3a2a;
          --gl-lime:#d1f470;
          --gl-ink:#1a1a1a;
          --gl-muted:#4b5563;
          --gl-border:#6b7280;
          --gl-surface:#ffffff;
          --gl-tint:#f3f9dd;
          --gl-hairline:#d1d5db;
          /* form-controls.css sets select min-height from this variable with !important, so raise it here to reach 44px touch targets. */
          --control-h:44px;
        }
        .gl-page .gl-wrap{max-width:1040px;margin:0 auto;padding:24px 16px 64px;color:var(--gl-ink);font-size:17px;line-height:1.55;min-width:0}
        .gl-page .gl-wrap *{box-sizing:border-box;min-width:0}
        .gl-page .gl-wrap h2{font-size:clamp(24px,3vw,32px);line-height:1.15;margin:0 0 12px;color:var(--gl-forest);letter-spacing:-.02em;overflow-wrap:anywhere}
        .gl-page .gl-wrap h3{font-size:clamp(19px,2.2vw,24px);line-height:1.2;margin:28px 0 8px;color:var(--gl-forest);overflow-wrap:anywhere}
        .gl-page .gl-wrap h4{font-size:18px;margin:16px 0 6px;color:var(--gl-forest)}
        .gl-page .gl-wrap p,.gl-page .gl-wrap li{overflow-wrap:anywhere}
        .gl-page .gl-wrap a{color:var(--gl-forest);text-decoration:underline;text-underline-offset:3px}
        .gl-page .gl-list{padding-left:22px;margin:12px 0}
        .gl-page .gl-intro,.gl-page .gl-form{background:var(--gl-surface);border:1px solid var(--gl-hairline);border-radius:16px;padding:20px 16px;margin-bottom:24px}
        .gl-page .gl-hint{color:var(--gl-muted);font-size:15px;margin:6px 0 0}
        .gl-page .gl-fieldset{border:1px solid var(--gl-border);border-radius:12px;margin:20px 0;padding:12px 14px 16px}
        .gl-page .gl-fieldset legend{font-weight:700;color:var(--gl-forest);padding:0 8px;font-size:18px}
        .gl-page .gl-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
        @media(min-width:760px){.gl-page .gl-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 24px}}
        .gl-page .gl-field{display:flex;flex-direction:column;gap:6px}
        .gl-page .gl-label{font-weight:600;color:var(--gl-ink);display:block}
        .gl-page .gl-unit{font-weight:400;color:var(--gl-muted)}
        .gl-page .gl-input,.gl-page .gl-file{width:100%;max-width:100%;min-height:44px;padding:9px 12px;font:inherit;color:var(--gl-ink);background:var(--gl-surface);border:2px solid var(--gl-border);border-radius:10px}
        .gl-page .gl-field.has-error .gl-input{border-color:var(--gl-ink);border-left-width:8px}
        .gl-page .gl-error-text{margin:0;color:var(--gl-ink);font-weight:500}
        .gl-page .gl-check-row{display:flex;gap:12px;align-items:flex-start;min-height:44px}
        .gl-page .gl-checkbox{width:24px;height:24px;margin:10px 0 0;flex:none;accent-color:var(--gl-forest)}
        .gl-page .gl-help{font-size:15px;color:var(--gl-muted)}
        .gl-page .gl-help summary{cursor:pointer;min-height:44px;display:flex;align-items:center;color:var(--gl-forest);font-weight:600;text-decoration:underline;text-underline-offset:3px}
        .gl-page .gl-help p{margin:0 0 8px;padding:10px 12px;background:var(--gl-tint);border-radius:8px;color:var(--gl-ink)}
        .gl-page .gl-btn{min-height:44px;min-width:44px;padding:10px 18px;font:inherit;font-weight:600;color:var(--gl-forest);background:var(--gl-surface);border:2px solid var(--gl-forest);border-radius:999px;cursor:pointer}
        .gl-page .gl-btn:disabled{opacity:1;color:var(--gl-muted);border-color:var(--gl-border);cursor:not-allowed}
        .gl-page .gl-btn-primary{color:var(--gl-lime);background:var(--gl-forest)}
        .gl-page .gl-actions{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}
        .gl-page .gl-wrap :focus-visible{outline:3px solid var(--gl-forest);outline-offset:3px;box-shadow:0 0 0 6px var(--gl-lime)}
        .gl-page .gl-error-summary{border:3px solid var(--gl-ink);border-left-width:10px;border-radius:10px;padding:12px 16px;margin:16px 0;background:var(--gl-surface)}
        .gl-page .gl-error-summary h3{margin-top:0}
        .gl-page .gl-notice{border:2px solid var(--gl-forest);border-radius:10px;padding:10px 14px;margin-top:14px;background:var(--gl-tint)}
        .gl-page .gl-notice.is-error{border-left-width:10px;background:var(--gl-surface)}
        .gl-page .gl-notice p{margin:4px 0}
        .gl-page .gl-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .gl-page .gl-report{position:relative;background:var(--gl-surface);border:2px solid var(--gl-forest);border-radius:16px;padding:20px 16px;overflow:hidden}
        .gl-page .gl-report-head h2{margin-top:0}
        .gl-page .gl-meta{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:12px 0}
        @media(min-width:760px){.gl-page .gl-meta{grid-template-columns:repeat(2,minmax(0,1fr))}}
        .gl-page .gl-meta dt{font-weight:600;color:var(--gl-muted);font-size:15px}
        .gl-page .gl-meta dd{margin:0;overflow-wrap:anywhere}
        .gl-page .gl-hash{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px;word-break:break-all}
        .gl-page .gl-banner{border:2px dashed var(--gl-forest);padding:8px 12px;border-radius:8px;background:var(--gl-tint)}
        .gl-page .gl-headline{font-size:clamp(19px,2.4vw,24px);font-weight:700;color:var(--gl-forest);background:var(--gl-lime);padding:12px 14px;border-radius:10px}
        .gl-page .gl-table-wrap{width:100%;max-width:100%;overflow-x:auto;margin:10px 0;border:1px solid var(--gl-hairline);border-radius:8px}
        .gl-page .gl-table{border-collapse:collapse;width:100%;font-size:16px}
        /* Global CSS sets white-space:nowrap on cells; cells here must wrap so tables reflow at 320px. */
        .gl-page .gl-table th,.gl-page .gl-table td{text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid var(--gl-hairline);overflow-wrap:anywhere;white-space:normal}
        .gl-page .gl-table tbody th{font-weight:600;width:42%}
        .gl-page .gl-table thead th{background:var(--gl-forest);color:var(--gl-lime)}
        .gl-page .gl-unknown{font-weight:700;color:var(--gl-ink);border-bottom:2px dashed var(--gl-ink)}
        .gl-page .gl-notachieved{font-weight:700;color:var(--gl-forest);border-bottom:2px dotted var(--gl-forest)}
        .gl-page .gl-steps{padding-left:22px}
        .gl-page .gl-steps li{margin:6px 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px}
        .gl-page .gl-warnings{padding-left:20px;font-weight:600}
        .gl-page .gl-watermark{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:clamp(48px,14vw,150px);font-weight:800;color:rgba(26,58,42,.12);pointer-events:none;letter-spacing:.1em;z-index:0}
        .gl-page .gl-report>*{position:relative;z-index:1}
        @media(max-width:480px){
          .gl-page .gl-wrap{font-size:16px;padding:16px 12px 48px}
          .gl-page .gl-actions .gl-btn{flex:1 1 100%}
        }
        @media(prefers-reduced-motion:reduce){.gl-page *,.gl-page *::before,.gl-page *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
        @media(forced-colors:active){
          .gl-page .gl-btn,.gl-page .gl-input{border-color:ButtonText}
          .gl-page .gl-headline{border:2px solid CanvasText}
        }
        @media print{
          header,footer,nav,.rh-shell,.rh-hero,.gl-no-print,.gl-intro,.gl-form,.gl-actions{display:none!important}
          body *{box-shadow:none!important}
          .gl-page .gl-report{border:0;padding:0;overflow:visible}
          .gl-page .gl-wrap{padding:0;max-width:none;font-size:11pt}
          .gl-page .gl-table-wrap{overflow:visible;border:0}
          .gl-page .gl-report section{break-inside:avoid-page}
          .gl-page .gl-watermark{position:fixed;color:rgba(0,0,0,.18)}
          .gl-page .gl-headline{background:none;border:2px solid #000;color:#000}
          .gl-page .gl-table thead th{background:none;color:#000;border-bottom:2px solid #000}
        }
      `}</style>
    </div>
  );
};

export default EnergyCalculator;
