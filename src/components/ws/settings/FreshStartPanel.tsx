/**
 * Fresh start — delete customer, conversation and order data, keeping every PAID customer.
 *
 * The server decides what is protected (lambda_utils/fresh_start.py, shared with
 * scripts/fresh_start_keep_paid.py); this panel only shows the preview and sends the
 * confirmation. Gates are enforced server-side: Admin + MFA, a single-use token from the
 * preview, the typed phrase, and a re-check that no paid customer dropped out. The delete is
 * never retried automatically: if the outcome is unknown, load the preview again to see what is left.
 */
import React, { useState } from 'react';
import { previewFreshStart, applyFreshStart } from '../../../api/client';
import type { FreshStartPreview, FreshStartResult } from '../../../api/client';
import { useUserRole } from '../../../hooks/useUserRole';
import Table from '../../ui/Table';
import Button from '../../ui/Button';

type Phase = 'idle' | 'loading' | 'preview' | 'applying' | 'done';

const FreshStartPanel: React.FC = () => {
  const { role, loading: roleLoading } = useUserRole();
  const [ phase, setPhase ] = useState<Phase>( 'idle' );
  const [ preview, setPreview ] = useState<FreshStartPreview | null>( null );
  const [ result, setResult ] = useState<FreshStartResult | null>( null );
  const [ phrase, setPhrase ] = useState( '' );
  const [ error, setError ] = useState( '' );

  if ( roleLoading || role !== 'Admin' ) return null;

  const loadPreview = async () => {
    setPhase( 'loading' ); setError( '' ); setResult( null ); setPhrase( '' );
    const res = await previewFreshStart();
    if ( !res.ok ) { setError( res.failure.message ); setPhase( 'idle' ); return; }
    setPreview( res.data ); setPhase( 'preview' );
  };

  const apply = async () => {
    if ( !preview || !preview.confirmationToken ) return;
    setPhase( 'applying' ); setError( '' );
    const res = await applyFreshStart( preview.confirmationToken, phrase );
    if ( !res.ok ) {
      setError( res.failure.outcomeUnknown
        ? 'The delete may or may not have run. Load the preview again to see what is left.'
        : res.failure.message );
      setPreview( null ); setPhase( 'idle' ); return;
    }
    setResult( res.data ); setPreview( null ); setPhase( 'done' );
  };

  const rows = preview
    ? [ ...Object.entries( preview.tables ), ...Object.entries( preview.prefixes ) ]
      .filter( ( [ , v ] ) => v.keep > 0 || v.delete > 0 )
    : [];
  const nothingToDelete = !!preview && preview.deleteRowTotal + preview.deleteObjectTotal === 0;
  const canApply = !!preview && !!preview.confirmationToken && !nothingToDelete
    && phrase === preview.confirmPhrase && phase === 'preview';

  return (
    <section className="fs" aria-labelledby="fs-title">
      <h2 id="fs-title" className="fs-h">Fresh start</h2>
      <p className="fs-p">
        Deletes customer, conversation and WhatsApp media data. Every paid customer, their payments,
        invoices and orders are kept. Payment, order, invoice, download grant, Vault file, service request and cart records are never deleted here.
      </p>

      { phase !== 'preview' && phase !== 'applying' && (
        <Button data-wcs="components-ws-settings-freshstartpanel" variant="secondary" size="sm" glyph={ false } className="fs-btn" onClick={ loadPreview } disabled={ phase === 'loading' }>
          { phase === 'loading' ? 'Checking every table…' : 'Preview what would be deleted' }
        </Button>
      ) }

      { error && <p className="fs-err" role="alert">{ error }</p> }

      { preview && (
        <div className="fs-box">
          <h3 className="fs-sub">Kept: { preview.protectedCustomerCount } paid customer{ preview.protectedCustomerCount === 1 ? '' : 's' }</h3>
          <ul className="fs-list" data-wc-no-translate="true">
            { preview.protectedCustomers.map( c => (
              <li key={ c.contactId }>{ c.name || 'No name' } <span className="fs-muted">{ c.phone }</span></li>
            ) ) }
            { preview.protectedCustomerCount === 0 && <li className="fs-muted">No paid customers identified by the current evidence. No deletion is authorized.</li> }
          </ul>

          <Table<any> ariaLabel="Fresh start scope" keyField="name" data={ rows.map( ( [ name, v ] ) => ( { name, ...v } ) ) } columns={ [
              { key: 'name', header: 'Where', render: ( r: any ) => <span data-wc-no-translate="true">{ r.name.replace( 'secure/d/public/', 'files: ' ) }</span> },
              { key: 'keep', header: 'Keep' },
              { key: 'delete', header: 'Delete', render: ( r: any ) => <span className={ r.delete ? 'fs-del' : '' }>{ r.delete }</span> },
            ] } />
          <p className="fs-total">To delete: { preview.deleteRowTotal } records and { preview.deleteObjectTotal } files.</p>
          { preview.warning && <p className="fs-err">{ preview.warning }</p> }

          { !preview.confirmationToken ? (
            <div className="fs-actions">
              <Button data-wcs="components-ws-settings-freshstartpanel" variant="secondary" size="sm" glyph={ false } className="fs-btn" onClick={ () => { setPreview( null ); setPhase( 'idle' ); } }>Close preview</Button>
            </div>
          ) : nothingToDelete ? (
            <p className="fs-muted">Nothing to delete.</p>
          ) : (
            <>
              <div data-public-integrated-field="">
              <label className="fs-label" htmlFor="fs-phrase">Type { preview.confirmPhrase } to confirm. This cannot be undone from the workspace.</label>
              <input data-public-ui="" id="fs-phrase" className="fs-input" value={ phrase } onChange={ e => setPhrase( e.target.value ) }
                autoComplete="off" spellCheck={ false } />
              </div>
              <div className="fs-actions">
                <Button data-wcs="components-ws-settings-freshstartpanel" variant="danger" size="sm" glyph={ false } className="fs-btn fs-danger" onClick={ apply } disabled={ !canApply }>
                  { phase === 'applying' ? 'Deleting…' : `Delete ${ preview.deleteRowTotal + preview.deleteObjectTotal } items` }
                </Button>
                <Button data-wcs="components-ws-settings-freshstartpanel" variant="secondary" size="sm" glyph={ false } className="fs-btn" onClick={ () => { setPreview( null ); setPhase( 'idle' ); } } disabled={ phase === 'applying' }>Cancel</Button>
              </div>
            </>
          ) }
        </div>
      ) }

      { result && (
        <div className="fs-box" role="status">
          <h3 className="fs-sub">{ result.complete ? 'Done' : 'Partly done' }</h3>
          <p className="fs-p">
            Deleted { result.deletedRowTotal } records and { result.deletedObjectTotal } files.
            Kept { result.protectedCustomers.length } paid customer{ result.protectedCustomers.length === 1 ? '' : 's' }.
          </p>
          { !result.complete && <p className="fs-err">It ran out of time. Load the preview again and repeat to finish.</p> }
          { result.errors.length > 0 && <p className="fs-err">{ result.errors.length } items could not be deleted: { result.errors.slice( 0, 5 ).join( ', ' ) }</p> }
          <p className="fs-muted">Audit record { result.auditId }. Restore point { new Date( result.restorePointEpoch * 1000 ).toLocaleString() } (point-in-time recovery, 35 days).</p>
        </div>
      ) }

      <style jsx>{`
        .fs{ margin-bottom:16px; padding:16px; border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-xl,14px); background:var(--surface,#fff); min-width:0; }
        .fs-h{ margin:0 0 8px; font-size:15px; font-weight:700; color:var(--text,#1a1a1a); }
        .fs-sub{ margin:0 0 8px; font-size:14px; font-weight:700; color:var(--text,#1a1a1a); }
        .fs-p{ margin:0 0 12px; font-size:14px; line-height:1.5; color:var(--text-secondary,#374151); }
        .fs-muted{ color:var(--text-muted,#6b7280); font-size:13px; }
        .fs-err{ margin:8px 0; font-size:14px; color:#b42318; }
        .fs-box{ margin-top:12px; padding:12px; border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-md,8px); }
        .fs-list{ margin:0 0 12px; padding-left:18px; font-size:14px; }
        .fs-table{ width:100%; border-collapse:collapse; font-size:13px; margin-bottom:8px; }
        .fs-table th,.fs-table td{ text-align:left; padding:4px 6px; border-bottom:1px solid var(--border,#e5e7eb); overflow-wrap:anywhere; }
        .fs-table th:not(:first-child),.fs-table td:not(:first-child){ text-align:right; width:64px; }
        .fs-del{ font-weight:700; color:#b42318; }
        .fs-total{ margin:8px 0 12px; font-size:14px; font-weight:600; }
        .fs-label{ display:block; margin-bottom:6px; font-size:13px; color:var(--text-secondary,#374151); }
        .fs-input{ width:100%; max-width:240px; min-height:var(--tap-min,44px); padding:8px 10px; border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-md,8px); font-size:15px; }
        .fs-actions{ display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
        .fs-btn{ min-height:var(--tap-min,44px); padding:10px 16px; border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-md,8px); background:var(--surface,#fff); color:var(--text,#1a1a1a); font-size:14px; font-weight:600; cursor:pointer; } :global([data-wcs="components-ws-settings-freshstartpanel"].fs-btn){ min-height:var(--tap-min,44px); padding:10px 16px; border:1px solid var(--border,#e5e7eb); border-radius:var(--radius-md,8px); background:var(--surface,#fff); color:var(--text,#1a1a1a); font-size:14px; font-weight:600; cursor:pointer; }
        .fs-btn:disabled{ opacity:.55; cursor:not-allowed; } :global([data-wcs="components-ws-settings-freshstartpanel"].fs-btn:disabled){ opacity:.55; cursor:not-allowed; }
        .fs-btn:focus-visible,.fs-input:focus-visible{ outline:2px solid var(--accent,#1a1a1a); outline-offset:2px; } :global([data-wcs="components-ws-settings-freshstartpanel"].fs-btn:focus-visible){ outline:2px solid var(--accent,#1a1a1a); outline-offset:2px; }
        .fs-danger{ background:#b42318; border-color:#b42318; color:#fff; } :global([data-wcs="components-ws-settings-freshstartpanel"].fs-danger){ background:#b42318; border-color:#b42318; color:#fff; }
      `}</style>
    </section>
  );
};

export default FreshStartPanel;
