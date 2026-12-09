/**
 * Green Ledger Scope 1 and 2 inventory (GL-S06, Scope 1 and 2 part), browser only.
 *
 * - No login, email, payment, cookies or storage. State lives in memory. The only way data leaves the page
 *   is a file the user chooses to download.
 * - Every quantity, period, evidence note and instrument detail is typed by the user. A blank entry is UNKNOWN, never zero.
 * - No emission factor is registered in this version. Every emission figure and total is therefore UNKNOWN with a reason.
 *   The page computes nothing itself: figures come only from src/lib/greenLedger/scope12.ts and the registry.
 * - scripts/check_green_ledger_ui.mjs fails the build if network or storage APIs appear in this file.
 *
 * STYLES: every class is gl- prefixed and scoped under .gl-page. They repeat the CBAM pack rules because
 * styled-jsx blocks cannot be shared. scripts/check_green_ledger_ui.mjs checks scope, contrast variables and print rules.
 */
import React from 'react';
import {
  buildScope12Inventory,
  emptyActivity,
  emptyScope12Form,
  exportScope12Csv,
  exportScope12Json,
  MAX_LINES,
  nextLineId,
  parseScope12Import,
  SCOPE12_LIMITS_TEXT,
  scope12FileName,
} from '../../lib/greenLedger/scope12';
import type { CsvTable, Scope12Error, Scope12Form, Scope12Inventory } from '../../lib/greenLedger/scope12';
import { ACTIVITY_FIELDS, CONTEXT_FIELDS } from '../../lib/greenLedger/scope12Fields';
import { MAX_IMPORT_CHARS } from '../../lib/greenLedger/exports';
import type { FieldSpec } from '../../lib/greenLedger/fields';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';
import Scope12Report from './Scope12Report';
import { domId, SelectField, TextField } from './FormFields';
import GreenLedgerStyles from './GreenLedgerStyles';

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
}

const Scope12Tool: React.FC<Props> = ( { initialForm } ) => {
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
      setInv( null );
      setErrors( built.errors );
      setAnnounce( `${ built.errors.length } problems found. Fix them and build the inventory again.` );
      setFocusTarget( ( t ) => ( { what: 'errors', n: t.n + 1 } ) );
      return;
    }
    setErrors( [] );
    setInv( built );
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
    ( document.getElementById( domId( key ) ) ?? formHeadingRef.current )?.focus();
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
    setInv( null );
    setNotice( null );
    setAnnounce( 'Form cleared.' );
    formHeadingRef.current?.focus();
  };

  const patchContext = ( id: string, v: string ): void => setForm( ( f ) => ( { ...f, context: { ...f.context, [ id ]: v } } ) );
  const patchLine = ( rowId: string, id: string, v: string ): void =>
    setForm( ( f ) => ( { ...f, lines: f.lines.map( ( r ) => ( r.id === rowId ? { ...r, [ id ]: v } : r ) ) } ) );

  const control = ( key: string, spec: FieldSpec, value: string, onChange: ( v: string ) => void ): React.ReactNode =>
    spec.kind === 'select'
      ? <SelectField key={ key } idBase={ key } spec={ spec } value={ value } options={ spec.options ?? [] } onChange={ onChange } error={ errorFor( key ) } />
      : <TextField key={ key } idBase={ key } spec={ spec } value={ value } onChange={ onChange } error={ errorFor( key ) } />;

  return (
    <div className="gl-wrap">
      <section className="gl-intro public-unboxed-surface" aria-labelledby="gl-intro-heading">
        <h2 id="gl-intro-heading">List your Scope 1 and Scope 2 activity data</h2>
        <p>
          Add a line for each fuel, refrigerant or purchased energy use, with the site, the dates it covers, the quantity and the unit.
          The tool checks which details are missing and which days are not covered, and keeps location-based and market-based electricity apart.
        </p>
        <ul className="gl-list">
          <li>Free. No login, no email and no payment.</li>
          <li>The inventory is built in your browser. { PRODUCT_NAME } does not send what you type to a server and does not store it. Save a file if you want to keep it. The site&apos;s general page analytics still apply, and they never include what you type.</li>
          <li>A blank field is UNKNOWN, never 0. Type 0 only when the value really is zero.</li>
          <li>No emission factor is registered in this version, so every emission figure and every total shows UNKNOWN with a reason. The tool does not estimate one.</li>
          { SCOPE12_LIMITS_TEXT.slice( 3, 5 ).map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
        <div className="gl-import gl-no-print">
          <label htmlFor="gl-import-file" className="gl-label">Open a saved inventory (JSON file)</label>
          <input id="gl-import-file" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onImport } />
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

      <form className="gl-form gl-no-print public-unboxed-surface" onSubmit={ onSubmit } noValidate aria-labelledby="gl-form-heading">
        <h2 id="gl-form-heading" tabIndex={ -1 } ref={ formHeadingRef }>Your activity data</h2>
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
          <legend>Organisation, period and method</legend>
          <div className="gl-grid">
            { CONTEXT_FIELDS.map( ( s ) => control( `context.${ s.id }`, s, form.context[ s.id as keyof typeof form.context ], ( v ) => patchContext( s.id, v ) ) ) }
          </div>
        </fieldset>

        <fieldset className="gl-fieldset">
          <legend>Activity lines</legend>
          <p className="gl-hint">Add one line for each fuel or purchased energy use at each site and period. Instrument fields are for Scope 2 market-based only.</p>
          <div className="gl-actions">
            <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" disabled={ form.lines.length >= MAX_LINES } onClick={ () => setForm( ( f ) => ( { ...f, lines: [ ...f.lines, emptyActivity( nextLineId( f.lines ) ) ] } ) ) }>Add an activity line</button>
          </div>
        </fieldset>
        { form.lines.map( ( r, index ) => (
          <fieldset className="gl-fieldset gl-line" key={ r.id }>
            <legend>Activity line { index + 1 } ({ r.id })</legend>
            <div className="gl-grid">
              { ACTIVITY_FIELDS.map( ( s ) => control( `lines.${ r.id }.${ s.id }`, s, r[ s.id as keyof typeof r ], ( v ) => patchLine( r.id, s.id, v ) ) ) }
            </div>
            <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ () => setForm( ( f ) => ( { ...f, lines: f.lines.filter( ( x ) => x.id !== r.id ) } ) ) }>Remove activity line { index + 1 }</button>
          </fieldset>
        ) ) }

        <div className="gl-actions">
          <button type="submit" className="gl-btn gl-btn-primary" data-wc-action="primary" data-wc-action-arrow="">{ inv ? 'Build the inventory again' : 'Build the inventory' }</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ onClear }>Clear the form</button>
        </div>
      </form>

      { inv ? (
        <Scope12Report
          inv={ inv }
          headingRef={ reportHeadingRef }
          onEdit={ () => formHeadingRef.current?.focus() }
          onPrint={ () => window.print() }
          onDownloadJson={ () => download( scope12FileName( inv, 'json' ), 'application/json', exportScope12Json( inv ) ) }
          onDownloadCsv={ ( t: CsvTable ) => download( scope12FileName( inv, t ), 'text/csv', exportScope12Csv( inv, t ) ) }
        />
      ) : null }

      <GreenLedgerStyles />
    </div>
  );
};

export default Scope12Tool;
