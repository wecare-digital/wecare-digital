/**
 * Green Ledger permit and renewal tracker (GL-S03, GL-S04), browser only.
 *
 * - No login, email, payment, cookies or storage. State lives in memory. The only way data leaves the page
 *   is a file the user chooses to download.
 * - Every date, limit, condition and value is typed by the user. The tool holds no limit, no validity period
 *   and no renewal rule. A blank entry is UNKNOWN, never zero.
 * - The output is a personal record. It says nothing about acceptance by any authority.
 * - Notifications are optional, need the browser's own permission prompt, and never leave the device.
 * - scripts/check_green_ledger_ui.mjs fails the build if network or storage APIs appear in this file.
 *
 * STYLES: every class is gl- prefixed and scoped under .gl-page. They repeat the CBAM pack rules because
 * styled-jsx blocks cannot be shared. scripts/check_green_ledger_ui.mjs checks scope, contrast variables and print rules.
 */
import React from 'react';
import {
  buildPermitRegister,
  emptyAction,
  emptyChecklistRow,
  emptyCondition,
  emptyMeasurement,
  emptyParameter,
  emptyPermit,
  emptyPermitForm,
  exportPermitCsv,
  exportPermitIcs,
  exportPermitJson,
  MAX_ROWS,
  nextRowId,
  parseIsoDate,
  parsePermitImport,
  permitFileName,
  permitLabel,
  PERMIT_LIMITS_TEXT,
} from '../../lib/greenLedger/permits';
import type { CsvTable, PermitError, PermitForm, PermitRegister, TableName } from '../../lib/greenLedger/permits';
import { ACTION_FIELDS, CHECKLIST_FIELDS, CONDITION_FIELDS, MEASUREMENT_FIELDS, PARAMETER_FIELDS, PERMIT_FIELDS, STARTER_CHECKLIST } from '../../lib/greenLedger/permitFields';
import { MAX_IMPORT_CHARS } from '../../lib/greenLedger/exports';
import type { FieldOption, FieldSpec } from '../../lib/greenLedger/fields';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';
import PermitReport from './PermitReport';
import { CheckboxField, domId, SelectField, TextField } from './FormFields';

const AS_OF_SPEC: FieldSpec = {
  id: 'as_of',
  label: 'Count days from this date (leave blank to use today)',
  kind: 'text',
  maxLength: 10,
  help: 'Blank means the date on your device. Type a date as YYYY-MM-DD to see how your entries look on another day, for example when planning ahead.',
  collect: 'A date to count from, or blank for today.',
};

const STARTER_SPEC: FieldSpec = {
  id: 'starter_permit',
  label: 'Permit for the starter steps',
  kind: 'select',
  help: 'Choose which permit the starter renewal steps are added to. They are plain reminders with no legal weight. You can edit or remove each one.',
  collect: 'A permit.',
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

/** Local calendar date of the device as YYYY-MM-DD, without a time zone conversion. */
const deviceToday = (): string => {
  const d = new Date();
  const p = ( n: number, w: number ): string => String( n ).padStart( w, '0' );
  return `${ p( d.getFullYear(), 4 ) }-${ p( d.getMonth() + 1, 2 ) }-${ p( d.getDate(), 2 ) }`;
};

const CHOOSE: FieldOption = { value: '', label: 'Choose one' };

interface Props {
  /** Used by the offline UI check to render rows. The page never passes it, so nothing is prefilled. */
  initialForm?: PermitForm;
}

const PermitTrackerTool: React.FC<Props> = ( { initialForm } ) => {
  const [ form, setForm ] = React.useState<PermitForm>( () => initialForm ?? emptyPermitForm() );
  const [ asOf, setAsOf ] = React.useState( '' );
  const [ errors, setErrors ] = React.useState<PermitError[]>( [] );
  const [ reg, setReg ] = React.useState<PermitRegister | null>( null );
  const [ notice, setNotice ] = React.useState<{ kind: 'ok' | 'error'; lines: string[] } | null>( null );
  const [ announce, setAnnounce ] = React.useState( '' );
  const [ starterPermit, setStarterPermit ] = React.useState( '' );
  const [ notifyText, setNotifyText ] = React.useState<string | undefined>( undefined );
  const [ focusTarget, setFocusTarget ] = React.useState<{ what: 'errors' | 'report'; n: number }>( { what: 'report', n: 0 } );
  const summaryRef = React.useRef<HTMLDivElement>( null );
  const reportHeadingRef = React.useRef<HTMLHeadingElement>( null );
  const formHeadingRef = React.useRef<HTMLHeadingElement>( null );

  React.useEffect( () => {
    if ( focusTarget.n === 0 ) return;
    if ( focusTarget.what === 'errors' ) summaryRef.current?.focus();
    else reportHeadingRef.current?.focus();
  }, [ focusTarget ] );

  const patch = ( table: TableName, id: string, change: Record<string, string | boolean> ): void =>
    setForm( ( f ) => ( { ...f, [ table ]: ( f[ table ] as { id: string }[] ).map( ( r ) => ( r.id === id ? { ...r, ...change } : r ) ) } ) );
  const removeRow = ( table: TableName, id: string ): void =>
    setForm( ( f ) => ( { ...f, [ table ]: ( f[ table ] as { id: string }[] ).filter( ( r ) => r.id !== id ) } ) );

  const attention = ( r: PermitRegister ): number => {
    const s = r.summary;
    return s.expired + s.overdue + s.due + s.exceedances + s.monitoring_overdue + s.actions_overdue + s.exceedances_without_action;
  };

  const notifyNow = ( r: PermitRegister ): void => {
    if ( typeof Notification === 'undefined' || Notification.permission !== 'granted' ) return;
    const n = attention( r );
    new Notification( `${ PRODUCT_NAME } permit tracker`, { body: n === 0 ? 'No items need attention from your entries.' : `${ n } item${ n === 1 ? '' : 's' } from your entries need attention. Open the page for details.` } );
  };

  const build = ( state: PermitForm ): void => {
    const day = asOf.trim() === '' ? deviceToday() : asOf.trim();
    const built = buildPermitRegister( state, day, new Date().toISOString() );
    if ( parseIsoDate( day ) === null ) {
      built.errors = built.errors.map( ( e ) => ( e.field === 'today' ? { field: 'as_of', message: 'The date to count from must be a real date written YYYY-MM-DD.' } : e ) );
    }
    if ( built.errors.length > 0 ) {
      setReg( null );
      setErrors( built.errors );
      setAnnounce( `${ built.errors.length } problems found. Fix them and build the register again.` );
      setFocusTarget( ( t ) => ( { what: 'errors', n: t.n + 1 } ) );
      return;
    }
    setErrors( [] );
    setReg( built );
    setAnnounce( `Register built. ${ built.statusText }` );
    notifyNow( built );
    setFocusTarget( ( t ) => ( { what: 'report', n: t.n + 1 } ) );
  };

  const onSubmit = ( e: React.FormEvent ): void => {
    e.preventDefault();
    setNotice( null );
    build( form );
  };

  const errorFor = ( key: string ): string | undefined => errors.find( ( e ) => e.field === key )?.message;
  const focusField = ( key: string ): void => {
    ( document.getElementById( domId( key ) ) ?? formHeadingRef.current )?.focus();
  };

  const onImport = ( e: React.ChangeEvent<HTMLInputElement> ): void => {
    const file = e.target.files?.[ 0 ];
    e.target.value = '';
    if ( !file ) return;
    if ( file.size > MAX_IMPORT_CHARS * 4 ) {
      setNotice( { kind: 'error', lines: [ 'The file is too large to be a saved register.' ] } );
      return;
    }
    file.text().then( ( text ) => {
      const out = parsePermitImport( text );
      if ( !out.ok ) {
        setNotice( { kind: 'error', lines: [ out.message ] } );
        setAnnounce( `Import failed. ${ out.message }` );
        return;
      }
      setForm( out.form );
      setNotice( { kind: 'ok', lines: [ 'File loaded. The register was rebuilt from its entries.' ] } );
      build( out.form );
    } ).catch( () => setNotice( { kind: 'error', lines: [ 'The file could not be read.' ] } ) );
  };

  const onClear = (): void => {
    setForm( emptyPermitForm() );
    setAsOf( '' );
    setErrors( [] );
    setReg( null );
    setNotice( null );
    setAnnounce( 'Form cleared.' );
    formHeadingRef.current?.focus();
  };

  const addStarter = (): void => {
    if ( starterPermit === '' ) {
      setNotice( { kind: 'error', lines: [ 'Choose a permit first, then add the starter steps.' ] } );
      return;
    }
    setNotice( null );
    setForm( ( f ) => {
      let rows = f.checklist;
      for ( const text of STARTER_CHECKLIST ) {
        if ( rows.length >= MAX_ROWS.checklist ) break;
        rows = [ ...rows, emptyChecklistRow( nextRowId( 'checklist', rows ), starterPermit, text ) ];
      }
      return { ...f, checklist: rows };
    } );
  };

  const onNotify = (): void => {
    if ( typeof Notification === 'undefined' ) {
      setNotifyText( 'This browser does not support notifications.' );
      return;
    }
    Notification.requestPermission().then( ( p ) => {
      if ( p === 'granted' && reg ) {
        setNotifyText( 'Notifications are on for this page. A notice appears each time you build the register.' );
        notifyNow( reg );
      } else {
        setNotifyText( 'Notifications stay off. The browser did not give permission.' );
      }
    } ).catch( () => setNotifyText( 'Notifications stay off.' ) );
  };

  const permitOptions: FieldOption[] = [ CHOOSE, ...form.permits.map( ( p ) => ( { value: p.id, label: permitLabel( p ) } ) ) ];
  const parameterOptions: FieldOption[] = [ CHOOSE, ...form.parameters.map( ( p ) => ( { value: p.id, label: `Parameter ${ p.id }${ p.name ? `: ${ p.name }` : '' }` } ) ) ];
  const measurementOptions: FieldOption[] = [ CHOOSE, ...form.measurements.map( ( m ) => ( { value: m.id, label: `Measurement ${ m.id }${ m.date ? `: ${ m.date }` : '' }` } ) ) ];

  /** One field of one row. Text, number and date fields share TextField, choices share SelectField. */
  const field = ( table: TableName, rowId: string, spec: FieldSpec, value: string | boolean, links?: readonly FieldOption[] ): React.ReactNode => {
    const key = `${ table }.${ rowId }.${ spec.id }`;
    if ( spec.kind === 'checkbox' ) {
      return <CheckboxField key={ key } idBase={ key } spec={ spec } checked={ value === true } onChange={ ( v ) => patch( table, rowId, { [ spec.id ]: v } ) } />;
    }
    if ( spec.kind === 'select' ) {
      return <SelectField key={ key } idBase={ key } spec={ spec } value={ String( value ) } options={ spec.options ?? links ?? [ CHOOSE ] } onChange={ ( v ) => patch( table, rowId, { [ spec.id ]: v } ) } error={ errorFor( key ) } />;
    }
    return <TextField key={ key } idBase={ key } spec={ spec } value={ String( value ) } onChange={ ( v ) => patch( table, rowId, { [ spec.id ]: v } ) } error={ errorFor( key ) } />;
  };

  const section = (
    table: TableName,
    title: string,
    rowTitle: string,
    specs: readonly FieldSpec[],
    rows: readonly { id: string }[],
    links: Record<string, readonly FieldOption[]>,
    add: () => void,
    hint?: string,
  ): React.ReactNode => (
    <>
      <fieldset className="gl-fieldset">
        <legend>{ title }</legend>
        { hint ? <p className="gl-hint">{ hint }</p> : null }
        <div className="gl-actions">
          <button type="button" className="gl-btn" disabled={ rows.length >= MAX_ROWS[ table ] } onClick={ add }>Add { rowTitle.toLowerCase() }</button>
        </div>
      </fieldset>
      { rows.map( ( r, index ) => (
        <fieldset className="gl-fieldset gl-line" key={ r.id }>
          <legend>{ rowTitle } { index + 1 } ({ r.id })</legend>
          <div className="gl-grid">
            { specs.map( ( s ) => field( table, r.id, s, ( r as unknown as Record<string, string | boolean> )[ s.id ], links[ s.id ] ) ) }
          </div>
          <button type="button" className="gl-btn" onClick={ () => removeRow( table, r.id ) }>Remove { rowTitle.toLowerCase() } { index + 1 }</button>
        </fieldset>
      ) ) }
    </>
  );

  return (
    <div className="gl-wrap">
      <section className="gl-intro" aria-labelledby="gl-intro-heading">
        <h2 id="gl-intro-heading">Keep track of your permits, limits and renewal dates</h2>
        <p>
          List each permit or consent you hold, copy its dates and limits from the document, and add your own measurements.
          The tool counts days, shows which renewals are near, compares your numbers with the limits you typed, and lists what is still unknown.
        </p>
        <ul className="gl-list">
          <li>Free. No login, no email and no payment.</li>
          <li>The register is built in your browser. { PRODUCT_NAME } does not send what you type to a server and does not store it. Save a file if you want to keep it. The site&apos;s general page analytics still apply, and they never include what you type.</li>
          <li>A blank field is UNKNOWN, never 0. Type 0 only when the value really is zero.</li>
          <li>The tool supplies no limits, no validity periods and no renewal rules. Every date and limit comes from you.</li>
          { PERMIT_LIMITS_TEXT.slice( 0, 2 ).map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
        <div className="gl-import gl-no-print">
          <label htmlFor="gl-import-file" className="gl-label">Open a saved register (JSON file)</label>
          <input id="gl-import-file" className="gl-file" type="file" accept="application/json,.json" onChange={ onImport } />
          <p className="gl-hint">The file is read in your browser. Files with unknown fields, or changed after they were saved, are refused.</p>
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
        <h2 id="gl-form-heading" tabIndex={ -1 } ref={ formHeadingRef }>Your permits</h2>
        <p className="gl-hint">Every field is optional. A blank field is listed as UNKNOWN. Use plain digits and a point for decimals, for example 100 or 0.5. Dates are written YYYY-MM-DD.</p>

        { errors.length > 0 ? (
          <div className="gl-error-summary" role="alert" tabIndex={ -1 } ref={ summaryRef } aria-labelledby="gl-error-summary-heading">
            <h3 id="gl-error-summary-heading">There { errors.length === 1 ? 'is 1 problem' : `are ${ errors.length } problems` } with your entries</h3>
            <ul>
              { errors.map( ( e, i ) => (
                <li key={ `${ e.field }-${ i }` }>
                  <a href={ `#${ domId( e.field ) }` } onClick={ ( ev ) => { ev.preventDefault(); focusField( e.field ); } }>{ e.message }</a>
                </li>
              ) ) }
            </ul>
          </div>
        ) : null }

        <fieldset className="gl-fieldset">
          <legend>Date to count from</legend>
          <div className="gl-grid">
            <TextField idBase="as_of" spec={ AS_OF_SPEC } value={ asOf } onChange={ setAsOf } error={ errorFor( 'as_of' ) } />
          </div>
        </fieldset>

        { section( 'permits', 'Permits and consents', 'Permit', PERMIT_FIELDS, form.permits, {}, () => setForm( ( f ) => ( { ...f, permits: [ ...f.permits, emptyPermit( nextRowId( 'permits', f.permits ) ) ] } ) ) ) }
        { section( 'conditions', 'Conditions written on a permit', 'Condition', CONDITION_FIELDS, form.conditions, { permit_id: permitOptions }, () => setForm( ( f ) => ( { ...f, conditions: [ ...f.conditions, emptyCondition( nextRowId( 'conditions', f.conditions ) ) ] } ) ), 'Add a permit first, then its conditions.' ) }
        { section( 'parameters', 'Limits on a permit', 'Parameter', PARAMETER_FIELDS, form.parameters, { permit_id: permitOptions }, () => setForm( ( f ) => ( { ...f, parameters: [ ...f.parameters, emptyParameter( nextRowId( 'parameters', f.parameters ) ) ] } ) ), 'Copy each limit from your permit. The tool supplies none.' ) }
        { section( 'measurements', 'Your measurements', 'Measurement', MEASUREMENT_FIELDS, form.measurements, { parameter_id: parameterOptions }, () => setForm( ( f ) => ( { ...f, measurements: [ ...f.measurements, emptyMeasurement( nextRowId( 'measurements', f.measurements ) ) ] } ) ), 'Add a parameter first, then its measurements.' ) }
        { section( 'actions', 'Corrective actions', 'Action', ACTION_FIELDS, form.actions, { measurement_id: measurementOptions }, () => setForm( ( f ) => ( { ...f, actions: [ ...f.actions, emptyAction( nextRowId( 'actions', f.actions ) ) ] } ) ), 'Link an action to a measurement that went past a limit you entered.' ) }

        <fieldset className="gl-fieldset">
          <legend>Renewal steps</legend>
          <p className="gl-hint">Write your own steps, or add the starter steps and edit them. The starter steps are plain reminders and state no legal requirement.</p>
          <div className="gl-grid">
            <SelectField idBase="starter_permit" spec={ STARTER_SPEC } value={ starterPermit } options={ permitOptions } onChange={ setStarterPermit } />
          </div>
          <div className="gl-actions">
            <button type="button" className="gl-btn" onClick={ addStarter }>Add starter steps</button>
            <button type="button" className="gl-btn" disabled={ form.checklist.length >= MAX_ROWS.checklist } onClick={ () => setForm( ( f ) => ( { ...f, checklist: [ ...f.checklist, emptyChecklistRow( nextRowId( 'checklist', f.checklist ) ) ] } ) ) }>Add a renewal step</button>
          </div>
        </fieldset>
        { form.checklist.map( ( r, index ) => (
          <fieldset className="gl-fieldset gl-line" key={ r.id }>
            <legend>Renewal step { index + 1 } ({ r.id })</legend>
            <div className="gl-grid">
              { CHECKLIST_FIELDS.map( ( s ) => field( 'checklist', r.id, s, s.id === 'done' ? r.done : s.id === 'text' ? r.text : r.permit_id, s.id === 'permit_id' ? permitOptions : undefined ) ) }
            </div>
            <button type="button" className="gl-btn" onClick={ () => removeRow( 'checklist', r.id ) }>Remove renewal step { index + 1 }</button>
          </fieldset>
        ) ) }

        <div className="gl-actions">
          <button type="submit" className="gl-btn gl-btn-primary">{ reg ? 'Build the register again' : 'Build the register' }</button>
          <button type="button" className="gl-btn" onClick={ onClear }>Clear the form</button>
        </div>
      </form>

      { reg ? (
        <PermitReport
          reg={ reg }
          headingRef={ reportHeadingRef }
          onEdit={ () => formHeadingRef.current?.focus() }
          onPrint={ () => window.print() }
          onDownloadJson={ () => download( permitFileName( reg, 'json' ), 'application/json', exportPermitJson( reg ) ) }
          onDownloadCsv={ ( t: CsvTable ) => download( permitFileName( reg, t ), 'text/csv', exportPermitCsv( reg, t ) ) }
          onDownloadIcs={ () => download( permitFileName( reg, 'ics' ), 'text/calendar', exportPermitIcs( reg ) ) }
          onNotify={ onNotify }
          notifyText={ notifyText }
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
        @media(max-width:480px){
          .gl-page .gl-wrap{font-size:16px;padding:16px 12px 48px}
          .gl-page .gl-actions .gl-btn{flex:1 1 100%}
        }
        @media(prefers-reduced-motion:reduce){.gl-page *,.gl-page *::before,.gl-page *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
        @media(forced-colors:active){
          .gl-page .gl-btn,.gl-page .gl-input{border-color:ButtonText}
          .gl-page .gl-headline{border:2px solid CanvasText}
        }
        .gl-page .gl-print-only{display:none}
        @media print{
          .gl-page .gl-print-only{display:block}
          header,footer,nav,.rh-shell,.rh-hero,.gl-no-print,.gl-intro,.gl-form,.gl-actions{display:none!important}
          body *{box-shadow:none!important}
          .gl-page .gl-report{border:0;padding:0;overflow:visible}
          .gl-page .gl-wrap{padding:0;max-width:none;font-size:11pt}
          .gl-page .gl-table-wrap{overflow:visible;border:0}
          .gl-page .gl-report section{break-inside:avoid-page}
          .gl-page .gl-headline{background:none;border:2px solid #000;color:#000}
          .gl-page .gl-table thead th{background:none;color:#000;border-bottom:2px solid #000}
        }
      `}</style>
    </div>
  );
};

export default PermitTrackerTool;
