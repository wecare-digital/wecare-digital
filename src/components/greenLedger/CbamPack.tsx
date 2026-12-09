/**
 * Green Ledger CBAM supplier pack (GL-S02), browser only.
 *
 * - No login, email, payment, cookies or storage. State lives in memory. The only way data leaves the page
 *   is a file the user chooses to download.
 * - Collect-only: no emissions arithmetic, no default values, no emission factors. A blank entry is UNKNOWN.
 * - The output is a draft data list for the exporter's buyer or verifier. It says nothing about acceptance by anyone.
 * - scripts/check_green_ledger_ui.mjs fails the build if network or storage APIs appear in this file.
 *
 * STYLES: every class is gl- prefixed and scoped under .gl-page. They repeat the energy calculator rules because
 * styled-jsx blocks cannot be shared. scripts/check_green_ledger_ui.mjs checks scope, contrast variables and print rules.
 */
import React from 'react';
import {
  buildCbamPack,
  cbamFileName,
  CBAM_LIMITS_TEXT,
  emptyCbamForm,
  emptyEnergyRow,
  emptyPrecursor,
  emptyProduct,
  exportCbamCsv,
  exportCbamJson,
  MAX_CBAM_ROWS,
  nextRowId,
  parseCalculatorFile,
  parseCbamImport,
} from '../../lib/greenLedger/cbam';
import type { CbamError, CbamForm, CbamPack } from '../../lib/greenLedger/cbam';
import { ENERGY_FIELDS, HEAT_FIELDS, INSTALLATION_FIELDS, OTHER_FIELDS, PRECURSOR_FIELDS, PRODUCT_FIELDS } from '../../lib/greenLedger/cbamFields';
import { MAX_IMPORT_CHARS } from '../../lib/greenLedger/exports';
import type { FieldSpec } from '../../lib/greenLedger/fields';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';
import CbamReport from './CbamReport';
import { CheckboxField, domId, SelectField, TextField } from './FormFields';
import GreenLedgerStyles from './GreenLedgerStyles';

const find = ( list: readonly FieldSpec[], id: string ): FieldSpec => {
  const found = list.find( ( f ) => f.id === id );
  if ( !found ) throw new Error( `Unknown field ${ id }` );
  return found;
};
const I = ( id: string ): FieldSpec => find( INSTALLATION_FIELDS, id );
const PR = ( id: string ): FieldSpec => find( PRODUCT_FIELDS, id );
const EN = ( id: string ): FieldSpec => find( ENERGY_FIELDS, id );
const H = ( id: string ): FieldSpec => find( HEAT_FIELDS, id );
const PC = ( id: string ): FieldSpec => find( PRECURSOR_FIELDS, id );
const O = ( id: string ): FieldSpec => find( OTHER_FIELDS, id );

type RowList = 'products' | 'energy' | 'precursors';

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

const CbamPackTool: React.FC = () => {
  const [ form, setForm ] = React.useState<CbamForm>( emptyCbamForm );
  const [ errors, setErrors ] = React.useState<CbamError[]>( [] );
  const [ pack, setPack ] = React.useState<CbamPack | null>( null );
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

  const setInst = ( key: keyof CbamForm['installation'], value: string ): void =>
    setForm( ( f ) => ( { ...f, installation: { ...f.installation, [ key ]: value } } ) );
  const setTop = <K extends keyof CbamForm>( key: K, value: CbamForm[ K ] ): void => setForm( ( f ) => ( { ...f, [ key ]: value } ) );
  const patch = ( list: RowList, id: string, change: Record<string, string> ): void =>
    setForm( ( f ) => ( { ...f, [ list ]: ( f[ list ] as { id: string }[] ).map( ( r ) => ( r.id === id ? { ...r, ...change } : r ) ) } ) );
  const removeRow = ( list: RowList, id: string ): void =>
    setForm( ( f ) => ( { ...f, [ list ]: ( f[ list ] as { id: string }[] ).filter( ( r ) => r.id !== id ) } ) );

  const build = ( state: CbamForm ): void => {
    const built = buildCbamPack( state, new Date().toISOString() );
    if ( built.errors.length > 0 ) {
      setPack( null );
      setErrors( built.errors );
      setAnnounce( `${ built.errors.length } problems found. Fix them and build the data list again.` );
      setFocusTarget( ( t ) => ( { what: 'errors', n: t.n + 1 } ) );
      return;
    }
    setErrors( [] );
    setPack( built );
    setAnnounce( `Data list built. ${ built.statusText }` );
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

  const readFile = ( e: React.ChangeEvent<HTMLInputElement>, use: ( text: string ) => void ): void => {
    const file = e.target.files?.[ 0 ];
    e.target.value = '';
    if ( !file ) return;
    if ( file.size > MAX_IMPORT_CHARS * 4 ) {
      setNotice( { kind: 'error', lines: [ 'The file is too large to be a saved data list.' ] } );
      return;
    }
    file.text().then( use ).catch( () => setNotice( { kind: 'error', lines: [ 'The file could not be read.' ] } ) );
  };

  const onImportPack = ( e: React.ChangeEvent<HTMLInputElement> ): void =>
    readFile( e, ( text ) => {
      const out = parseCbamImport( text );
      if ( !out.ok ) {
        setNotice( { kind: 'error', lines: [ out.message ] } );
        setAnnounce( `Import failed. ${ out.message }` );
        return;
      }
      setForm( out.form );
      setNotice( { kind: 'ok', lines: [ 'File loaded. The checklist was rebuilt from its entries.', ...out.warnings ] } );
      build( out.form );
    } );

  const onImportCalculator = ( e: React.ChangeEvent<HTMLInputElement> ): void =>
    readFile( e, ( text ) => {
      const out = parseCalculatorFile( text );
      if ( !out.ok ) {
        setNotice( { kind: 'error', lines: [ out.message ] } );
        setAnnounce( `Import failed. ${ out.message }` );
        return;
      }
      setForm( ( f ) => ( {
        ...f,
        energy: out.energy,
        installation: { ...f.installation, reporting_start: out.start || f.installation.reporting_start, reporting_end: out.end || f.installation.reporting_end },
      } ) );
      setPack( null );
      setNotice( { kind: 'ok', lines: [ 'Energy rows were copied from the calculator file. Check each quantity covers your reporting period, then build the data list.' ] } );
      setAnnounce( 'Energy rows copied from the calculator file.' );
    } );

  const onClear = (): void => {
    setForm( emptyCbamForm() );
    setErrors( [] );
    setPack( null );
    setNotice( null );
    setAnnounce( 'Form cleared.' );
    formHeadingRef.current?.focus();
  };

  return (
    <div className="gl-wrap">
      <section className="gl-intro public-unboxed-surface" aria-labelledby="gl-intro-heading">
        <h2 id="gl-intro-heading">Prepare the data your EU buyer asks for</h2>
        <p>
          EU buyers of steel, aluminium, cement, fertiliser and similar goods ask their non-EU suppliers for installation and production data.
          Enter what you have and the tool builds a draft data list in the structure of the European Commission communication template,
          with a checklist of what is still missing.
        </p>
        <ul className="gl-list">
          <li>Free. No login, no email and no payment.</li>
          <li>The data list is built in your browser. { PRODUCT_NAME } does not send what you type to a server and does not store it. Save a file if you want to keep it. The site&apos;s general page analytics still apply, and they never include what you type.</li>
          <li>A blank field is UNKNOWN, never 0. Type 0 only when the value really is zero.</li>
          <li>No emission figures are calculated. No default values or emission factors are included.</li>
          { CBAM_LIMITS_TEXT.slice( 0, 2 ).map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
        <div className="gl-import gl-no-print">
          <label htmlFor="gl-import-file" className="gl-label">Open a saved data list (JSON file)</label>
          <input id="gl-import-file" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onImportPack } />
          <p className="gl-hint">The file is read in your browser. The checklist is rebuilt from the entries, and a file changed after it was saved is refused.</p>
          <label htmlFor="gl-import-calculator" className="gl-label">Copy energy rows from an energy calculator file (JSON)</label>
          <input id="gl-import-calculator" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onImportCalculator } />
          <p className="gl-hint">Only the typed energy quantities and the activity period are copied. Nothing is converted or added.</p>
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
        <h2 id="gl-form-heading" tabIndex={ -1 } ref={ formHeadingRef }>Your data</h2>
        <p className="gl-hint">Every field is optional. A blank field is listed as UNKNOWN with what to collect. Use plain digits and a point for decimals, for example 1250 or 0.5. Dates are written YYYY-MM-DD.</p>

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
          <legend>Installation and reporting period</legend>
          <div className="gl-grid">
            { ( [ 'operator_name', 'installation_name', 'country', 'address', 'reporting_start', 'reporting_end' ] as const ).map( ( k ) => (
              <TextField key={ k } idBase={ `installation.${ k }` } spec={ I( k ) } value={ form.installation[ k ] } onChange={ ( v ) => setInst( k, v ) } error={ errorFor( `installation.${ k }` ) } />
            ) ) }
          </div>
        </fieldset>

        { form.products.map( ( p, index ) => {
          const key = ( f: string ): string => `products.${ p.id }.${ f }`;
          return (
            <fieldset className="gl-fieldset gl-line" key={ p.id }>
              <legend>Product { index + 1 }</legend>
              <div className="gl-grid">
                <TextField idBase={ key( 'name' ) } spec={ PR( 'name' ) } value={ p.name } onChange={ ( v ) => patch( 'products', p.id, { name: v } ) } error={ errorFor( key( 'name' ) ) } />
                <TextField idBase={ key( 'cn_code' ) } spec={ PR( 'cn_code' ) } value={ p.cn_code } onChange={ ( v ) => patch( 'products', p.id, { cn_code: v } ) } error={ errorFor( key( 'cn_code' ) ) } />
                <TextField idBase={ key( 'production_route' ) } spec={ PR( 'production_route' ) } value={ p.production_route } onChange={ ( v ) => patch( 'products', p.id, { production_route: v } ) } error={ errorFor( key( 'production_route' ) ) } />
                <SelectField idBase={ key( 'quantity_unit' ) } spec={ PR( 'quantity_unit' ) } value={ p.quantity_unit } options={ PR( 'quantity_unit' ).options ?? [] } onChange={ ( v ) => patch( 'products', p.id, { quantity_unit: v } ) } error={ errorFor( key( 'quantity_unit' ) ) } />
                <TextField idBase={ key( 'quantity_produced' ) } spec={ PR( 'quantity_produced' ) } value={ p.quantity_produced } onChange={ ( v ) => patch( 'products', p.id, { quantity_produced: v } ) } error={ errorFor( key( 'quantity_produced' ) ) } />
                <TextField idBase={ key( 'quantity_to_eu' ) } spec={ PR( 'quantity_to_eu' ) } value={ p.quantity_to_eu } onChange={ ( v ) => patch( 'products', p.id, { quantity_to_eu: v } ) } error={ errorFor( key( 'quantity_to_eu' ) ) } />
              </div>
              <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ () => removeRow( 'products', p.id ) }>Remove product { index + 1 }</button>
            </fieldset>
          );
        } ) }
        <div className="gl-actions">
          <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" disabled={ form.products.length >= MAX_CBAM_ROWS } onClick={ () => setForm( ( f ) => ( { ...f, products: [ ...f.products, emptyProduct( nextRowId( 'P', f.products ) ) ] } ) ) }>Add a product</button>
        </div>

        { form.energy.map( ( r, index ) => {
          const key = ( f: string ): string => `energy.${ r.id }.${ f }`;
          return (
            <fieldset className="gl-fieldset gl-line" key={ r.id }>
              <legend>Energy row { index + 1 }</legend>
              <div className="gl-grid">
                <SelectField idBase={ key( 'carrier' ) } spec={ EN( 'carrier' ) } value={ r.carrier } options={ EN( 'carrier' ).options ?? [] } onChange={ ( v ) => patch( 'energy', r.id, { carrier: v } ) } error={ errorFor( key( 'carrier' ) ) } />
                { r.carrier === 'other' ? (
                  <TextField idBase={ key( 'carrier_label' ) } spec={ EN( 'carrier_label' ) } value={ r.carrier_label } onChange={ ( v ) => patch( 'energy', r.id, { carrier_label: v } ) } error={ errorFor( key( 'carrier_label' ) ) } />
                ) : null }
                <TextField idBase={ key( 'quantity' ) } spec={ EN( 'quantity' ) } value={ r.quantity } onChange={ ( v ) => patch( 'energy', r.id, { quantity: v } ) } error={ errorFor( key( 'quantity' ) ) } />
                <SelectField idBase={ key( 'unit' ) } spec={ EN( 'unit' ) } value={ r.unit } options={ EN( 'unit' ).options ?? [] } onChange={ ( v ) => patch( 'energy', r.id, { unit: v } ) } error={ errorFor( key( 'unit' ) ) } />
                <TextField idBase={ key( 'source_note' ) } spec={ EN( 'source_note' ) } value={ r.source_note } onChange={ ( v ) => patch( 'energy', r.id, { source_note: v } ) } error={ errorFor( key( 'source_note' ) ) } />
              </div>
              <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ () => removeRow( 'energy', r.id ) }>Remove energy row { index + 1 }</button>
            </fieldset>
          );
        } ) }
        <div className="gl-actions">
          <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" disabled={ form.energy.length >= MAX_CBAM_ROWS } onClick={ () => setForm( ( f ) => ( { ...f, energy: [ ...f.energy, emptyEnergyRow( nextRowId( 'E', f.energy ) ) ] } ) ) }>Add an energy row</button>
        </div>

        <fieldset className="gl-fieldset">
          <legend>Measurable heat</legend>
          <div className="gl-grid">
            <TextField idBase="heat_imported" spec={ H( 'heat_imported' ) } value={ form.heat_imported } onChange={ ( v ) => setTop( 'heat_imported', v ) } error={ errorFor( 'heat_imported' ) } />
            <TextField idBase="heat_exported" spec={ H( 'heat_exported' ) } value={ form.heat_exported } onChange={ ( v ) => setTop( 'heat_exported', v ) } error={ errorFor( 'heat_exported' ) } />
            <SelectField idBase="heat_unit" spec={ H( 'heat_unit' ) } value={ form.heat_unit } options={ H( 'heat_unit' ).options ?? [] } onChange={ ( v ) => setTop( 'heat_unit', v ) } error={ errorFor( 'heat_unit' ) } />
            <CheckboxField idBase="no_heat_exchange" spec={ H( 'no_heat_exchange' ) } checked={ form.no_heat_exchange } onChange={ ( v ) => setTop( 'no_heat_exchange', v ) } />
          </div>
        </fieldset>

        { form.precursors.map( ( r, index ) => {
          const key = ( f: string ): string => `precursors.${ r.id }.${ f }`;
          return (
            <fieldset className="gl-fieldset gl-line" key={ r.id }>
              <legend>Purchased precursor { index + 1 }</legend>
              <div className="gl-grid">
                <TextField idBase={ key( 'name' ) } spec={ PC( 'name' ) } value={ r.name } onChange={ ( v ) => patch( 'precursors', r.id, { name: v } ) } error={ errorFor( key( 'name' ) ) } />
                <TextField idBase={ key( 'cn_code' ) } spec={ PC( 'cn_code' ) } value={ r.cn_code } onChange={ ( v ) => patch( 'precursors', r.id, { cn_code: v } ) } error={ errorFor( key( 'cn_code' ) ) } />
                <TextField idBase={ key( 'quantity' ) } spec={ PC( 'quantity' ) } value={ r.quantity } onChange={ ( v ) => patch( 'precursors', r.id, { quantity: v } ) } error={ errorFor( key( 'quantity' ) ) } />
                <SelectField idBase={ key( 'unit' ) } spec={ PC( 'unit' ) } value={ r.unit } options={ PC( 'unit' ).options ?? [] } onChange={ ( v ) => patch( 'precursors', r.id, { unit: v } ) } error={ errorFor( key( 'unit' ) ) } />
                <TextField idBase={ key( 'origin_note' ) } spec={ PC( 'origin_note' ) } value={ r.origin_note } onChange={ ( v ) => patch( 'precursors', r.id, { origin_note: v } ) } error={ errorFor( key( 'origin_note' ) ) } />
              </div>
              <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ () => removeRow( 'precursors', r.id ) }>Remove precursor { index + 1 }</button>
            </fieldset>
          );
        } ) }
        <fieldset className="gl-fieldset">
          <legend>Purchased precursors</legend>
          <p className="gl-hint">List materials made outside the installation, bought, and used in it. Or tick that there are none.</p>
          <div className="gl-grid">
            <CheckboxField idBase="no_precursors" spec={ O( 'no_precursors' ) } checked={ form.no_precursors } onChange={ ( v ) => setTop( 'no_precursors', v ) } />
          </div>
          <div className="gl-actions">
            <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" disabled={ form.precursors.length >= MAX_CBAM_ROWS } onClick={ () => setForm( ( f ) => ( { ...f, precursors: [ ...f.precursors, emptyPrecursor( nextRowId( 'R', f.precursors ) ) ] } ) ) }>Add a precursor</button>
          </div>
        </fieldset>

        <fieldset className="gl-fieldset">
          <legend>Verifier</legend>
          <div className="gl-grid">
            <SelectField idBase="verifier_status" spec={ O( 'verifier_status' ) } value={ form.verifier_status } options={ O( 'verifier_status' ).options ?? [] } onChange={ ( v ) => setTop( 'verifier_status', v ) } error={ errorFor( 'verifier_status' ) } />
            { form.verifier_status === 'appointed' ? (
              <>
                <TextField idBase="verifier_name" spec={ O( 'verifier_name' ) } value={ form.verifier_name } onChange={ ( v ) => setTop( 'verifier_name', v ) } error={ errorFor( 'verifier_name' ) } />
                <TextField idBase="verifier_accreditation" spec={ O( 'verifier_accreditation' ) } value={ form.verifier_accreditation } onChange={ ( v ) => setTop( 'verifier_accreditation', v ) } error={ errorFor( 'verifier_accreditation' ) } />
              </>
            ) : null }
          </div>
        </fieldset>

        <div className="gl-actions">
          <button type="submit" className="gl-btn gl-btn-primary" data-wc-action="primary" data-wc-action-arrow="">{ pack ? 'Build the data list again' : 'Build the data list' }</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ onClear }>Clear the form</button>
        </div>
      </form>

      { pack ? (
        <CbamReport
          pack={ pack }
          headingRef={ reportHeadingRef }
          onEdit={ () => formHeadingRef.current?.focus() }
          onPrint={ () => window.print() }
          onDownloadJson={ () => download( cbamFileName( pack, 'json' ), 'application/json', exportCbamJson( pack ) ) }
          onDownloadCsv={ () => download( cbamFileName( pack, 'csv' ), 'text/csv', exportCbamCsv( pack ) ) }
        />
      ) : null }

      <GreenLedgerStyles />
    </div>
  );
};

export default CbamPackTool;
