import React, { useEffect, useRef, useState } from 'react';

const URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/secure-files/mine';
const FILE_ID = /^[A-Za-z0-9_-]{1,120}$/;

type FileRow = { fileId: string; displayName: string; accessState?: string; accessWindowEndsAt?: number };
type Props = { token: string; onExpired: () => void; onClose: () => void };

function parseFiles ( value: unknown ): FileRow[] {
  if ( !value || typeof value !== 'object' ) throw new Error( 'Invalid response' );
  const data = value as { files?: unknown; count?: unknown };
  if ( !Array.isArray( data.files ) || data.files.length > 100 || data.count !== data.files.length ) throw new Error( 'Invalid response' );
  const seen = new Set<string>();
  return data.files.map( ( raw: unknown ) => {
    if ( !raw || typeof raw !== 'object' ) throw new Error( 'Invalid file' );
    const row = raw as Record<string, unknown>;
    if ( typeof row.fileId !== 'string' || !FILE_ID.test( row.fileId ) || row.status !== 'active' || seen.has( row.fileId ) ) throw new Error( 'Invalid file' );
    seen.add( row.fileId );
    return {
      fileId: row.fileId,
      displayName: typeof row.displayName === 'string' && row.displayName.trim() ? row.displayName : 'Private document',
      accessState: typeof row.accessState === 'string' ? row.accessState : undefined,
      accessWindowEndsAt: typeof row.accessWindowEndsAt === 'number' ? row.accessWindowEndsAt : undefined,
    };
  } );
}

function accessLabel ( row: FileRow ): string {
  switch ( row.accessState ) {
    case 'OPEN': case 'READY':
      return row.accessWindowEndsAt && row.accessWindowEndsAt * 1000 <= Date.now() ? 'Access expired' : 'Payment verified';
    case 'PAID_UNVERIFIED': return 'Confirming paid access';
    case 'UNPAID': return 'Payment required';
    case 'EXPIRED': return 'Access expired';
    default: return 'Check access';
  }
}

/** Account-wide, owner-verified directory. An exact link is only a selection
 * hint; the existing Vault page independently re-proves ownership and payment.
 * Never start checkout or redeem a download from this directory. */
export default function VaultOrderDirectory ( { token, onExpired, onClose }: Props ): React.ReactElement {
  const [ files, setFiles ] = useState<FileRow[]>( [] );
  const [ state, setState ] = useState<'loading' | 'ready' | 'error'>( 'loading' );
  const [ retry, setRetry ] = useState( 0 );
  const expired = useRef( onExpired );
  useEffect( () => { expired.current = onExpired; }, [ onExpired ] );
  useEffect( () => {
    const controller = new AbortController();
    setFiles( [] ); setState( 'loading' );
    const load = async () => {
      try {
        const response = await fetch( URL, { method: 'GET', cache: 'no-store', signal: controller.signal,
          headers: { Accept: 'application/json', Authorization: 'Bearer ' + token } } );
        if ( controller.signal.aborted ) return;
        if ( response.status === 401 ) { expired.current(); return; }
        if ( !response.ok ) throw new Error( 'File list unavailable' );
        const rows = parseFiles( await response.json() );
        if ( !controller.signal.aborted ) { setFiles( rows ); setState( 'ready' ); }
      } catch {
        if ( !controller.signal.aborted ) { setFiles( [] ); setState( 'error' ); }
      }
    };
    void load();
    return () => controller.abort();
  }, [ token, retry ] );

  return <div className="osf-fields">
    <p className="osf-copy">Files available to your verified account. Each document opens its own secure Vault page.</p>
    { state === 'loading' && <p role="status">Checking your files…</p> }
    { state === 'error' && <p role="alert">Your private files could not be loaded.</p> }
    { state === 'ready' && files.length === 0 && <p role="status">No private files are available in this list.</p> }
    { state === 'ready' && files.map( row => {
      const status = accessLabel( row );
      return <div className="osf-linked" key={ row.fileId }>
        <strong>{ row.displayName }</strong>
        <span>{ status }</span>
        { status !== 'Access expired' && <a className="osf-action" href={ '/vault/?file=' + encodeURIComponent( row.fileId ) }>Open file</a> }
      </div>;
    } ) }
    { state === 'ready' && <p className="osf-copy">This list contains up to 100 recent files. Previously issued exact-file links continue to work independently when access is valid.</p> }
    <div className="osf-actions">
      { state === 'error' && <button type="button" className="osf-action" onClick={ () => { setState( 'loading' ); setRetry( n => n + 1 ); } }>Try again</button> }
      <button type="button" className="osf-action" onClick={ onClose }>Done</button>
    </div>
  </div>;
}
