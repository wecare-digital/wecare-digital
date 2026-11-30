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
      <section className="gl-intro" aria-labelledby="gl-intro-heading">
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
            <button type="button" className="gl-btn" disabled={ form.lines.length >= MAX_LINES } onClick={ () => setForm( ( f ) => ( { ...f, lines: [ ...f.lines, emptyActivity( nextLineId( f.lines ) ) ] } ) ) }>Add an activity line</button>
          </div>
        </fieldset>
        { form.lines.map( ( r, index ) => (
          <fieldset className="gl-fieldset gl-line" key={ r.id }>
            <legend>Activity line { index + 1 } ({ r.id })</legend>
            <div className="gl-grid">
              { ACTIVITY_FIELDS.map( ( s ) => control( `lines.${ r.id }.${ s.id }`, s, r[ s.id as keyof typeof r ], ( v ) => patchLine( r.id, s.id, v ) ) ) }
            </div>
            <button type="button" className="gl-btn" onClick={ () => setForm( ( f ) => ( { ...f, lines: f.lines.filter( ( x ) => x.id !== r.id ) } ) ) }>Remove activity line { index + 1 }</button>
          </fieldset>
        ) ) }

        <div className="gl-actions">
          <button type="submit" className="gl-btn gl-btn-primary">{ inv ? 'Build the inventory again' : 'Build the inventory' }</button>
          <button type="button" className="gl-btn" onClick={ onClear }>Clear the form</button>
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

export default Scope12Tool;
