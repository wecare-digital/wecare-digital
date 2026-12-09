import React, { useEffect, useRef, useState } from 'react';
import { parseFiles, accessLabel, type FileRow } from '../../lib/vaultOrderDirectory';
import ActionLink from '../ui/ActionLink';
import Button from '../ui/Button';

const URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/secure-files/mine';
type Props = { token: string; onExpired: () => void; onClose: () => void };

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
    return () => { controller.abort(); setFiles( [] ); setState( 'loading' ); };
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
        { status !== 'Access expired' && <ActionLink className="osf-action" arrow={ false } href={ '/vault/?file=' + encodeURIComponent( row.fileId ) }>Open file</ActionLink> }
      </div>;
    } ) }
    { state === 'ready' && <p className="osf-copy">This list contains up to 100 recent files. Previously issued exact-file links continue to work independently when access is valid.</p> }
    <div className="osf-actions">
      { state === 'error' && <Button variant="secondary" glyph={ false } className="osf-action" onClick={ () => { setState( 'loading' ); setRetry( n => n + 1 ); } }>Try again</Button> }
      <Button variant="secondary" glyph={ false } className="osf-action" onClick={ onClose }>Done</Button>
    </div>
  </div>;
}
