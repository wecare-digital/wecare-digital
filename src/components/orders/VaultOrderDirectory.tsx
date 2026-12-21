import React, { useEffect, useRef, useState } from 'react';
import { parseFiles, accessLabel, fileMatchesOrder, type FileRow } from '../../lib/vaultOrderDirectory';
import { collectVaultFiles, readExactVaultFile, VaultReadError, MAX_VAULT_ARCHIVE_FILES } from '../../lib/vaultOrderArchive';
import { downloadInvoiceArchive } from '../../lib/orderInvoiceArchive';
import ActionLink from '../ui/ActionLink';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';

const URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/secure-files/mine';
type Props = { token: string; orderNumber?: string; selectionRef?: string; attachedIds?: readonly string[]; historyReady?: boolean; onExpired: () => void; onClose: () => void };

/** Group owner-verified files by their original order or a response attachment.
 * Paid file access still uses the same exact-file entitlement and grant APIs.
 * Unpaid access stays on the existing verified Vault checkout path. */
export default function VaultOrderDirectory ( { token, orderNumber, selectionRef, attachedIds = [], historyReady = true, onExpired, onClose }: Props ): React.ReactElement {
  const [ files, setFiles ] = useState<FileRow[]>( [] );
  const [ state, setState ] = useState<'loading' | 'ready' | 'error'>( 'loading' );
  const [ retry, setRetry ] = useState( 0 );
  const [ selected, setSelected ] = useState<string[]>( [] );
  const [ message, setMessage ] = useState( '' );
  const [ downloading, setDownloading ] = useState( false );
  const download = useRef<AbortController | null>( null );
  const expired = useRef( onExpired );
  const attachedKey = [...new Set(attachedIds)].sort().join(',');
  useEffect( () => { expired.current = onExpired; }, [ onExpired ] );
  useEffect( () => {
    const controller = new AbortController();
    queueMicrotask(()=>{ if(!controller.signal.aborted){setState('loading'); setFiles([]); setSelected([]); setMessage('');} });
    const load = async () => {
      try {
        const response = await fetch( URL, { method: 'GET', cache: 'no-store', signal: controller.signal,
          headers: { Accept: 'application/json', Authorization: 'Bearer ' + token } } );
        if ( controller.signal.aborted ) return;
        if ( response.status === 401 ) { expired.current(); return; }
        if ( !response.ok ) throw new Error( 'File list unavailable' );
        const recent = parseFiles( await response.json() );
        const attached = attachedKey ? attachedKey.split(',') : [];
        const rows = recent.filter(row=>fileMatchesOrder(row,orderNumber,attached));
        const missing = [...new Set([...attached, ...(selectionRef ? [selectionRef] : [])])].filter(id=>!recent.some(row=>row.fileId===id));
        let omitted = false;
        // Exact owner checks also cover response attachments older than the recent-list limit.
        for (const id of missing) {
          if (controller.signal.aborted) return;
          try {
            const row = await readExactVaultFile(token,id,controller.signal);
            if (fileMatchesOrder(row,orderNumber,attached)) rows.push(row);
          } catch (error) {
            if (error instanceof VaultReadError && error.status===401) { expired.current(); return; }
            omitted=true;
          }
          await new Promise<void>(resolve=>setTimeout(resolve,275));
        }
        if (!controller.signal.aborted) {
          setFiles(rows); setState('ready');
          if (selectionRef && rows.some(row=>row.fileId===selectionRef && accessLabel(row)==='Payment verified')) setSelected([selectionRef]);
          if (omitted) setMessage('Some previously shared files are unavailable. Only currently authorised files are listed.');
        }
      } catch {
        if ( !controller.signal.aborted ) { setFiles( [] ); setState( 'error' ); }
      }
    };
    void load();
    return () => { controller.abort(); download.current?.abort(); };
  }, [ token, retry, orderNumber, selectionRef, attachedKey ] );
  const eligible = files.filter(row=>accessLabel(row)==='Payment verified' && !!row.paidEntitlementId).map(row=>row.fileId);
  const toggle = (id:string) => setSelected(old=>old.includes(id) ? old.filter(x=>x!==id) : [...old,id]);
  const start = async (ids:string[]) => {
    if (download.current || !ids.length || ids.length>MAX_VAULT_ARCHIVE_FILES || ids.some(id=>!eligible.includes(id))) return;
    const controller=new AbortController();download.current=controller;setDownloading(true);setMessage('');
    const timeout=setTimeout(()=>controller.abort(),120000);
    try {
      const result=await collectVaultFiles(token,ids,orderNumber,attachedKey?attachedKey.split(','):[],controller.signal);
      if (!controller.signal.aborted) downloadInvoiceArchive(result.blob,result.filename);
    } catch(error) {
      if (error instanceof VaultReadError && error.status===401) expired.current();
      else setMessage(error instanceof VaultReadError && error.status===413 ? 'Selected files exceed the 64 MB download limit. Select fewer files.'
        : 'Could not download the selected files. Check access and try again. No payment was initiated.');
    } finally {
      clearTimeout(timeout);
      if (download.current===controller) { download.current=null;setDownloading(false); }
    }
  };
  return <div className="osf-fields">
    <p className="osf-copy">{orderNumber ? 'Files linked to this verified order, including response attachments.' : 'Files available to your verified account.'} Paid files can be selected together. Each unpaid file uses its existing secure access checkout.</p>
    {!historyReady && <p role="status">Response attachments have not loaded. Return to Orders and try again if a file is missing.</p>}
    { state === 'loading' && <p role="status">Checking your files…</p> }
    { state === 'error' && <p role="alert">Your private files could not be loaded.</p> }
    { state === 'ready' && files.length === 0 && <p role="status">
      { orderNumber ? 'No files are listed for this order.' : 'No files are listed for this account.' }{ ' ' }
      If you expected a file, check that you signed in with the number that received the file link.
      A pending checkout does not create a Vault file.
    </p> }
    { state === 'ready' && files.map( row => {
      const status = accessLabel( row );
      const paid=eligible.includes(row.fileId);
      return <div className="osf-linked" key={ row.fileId }>
        {paid ? <label><Checkbox checked={selected.includes(row.fileId)} disabled={downloading} onChange={()=>toggle(row.fileId)} /> <strong>{row.displayName}</strong></label> : <strong>{ row.displayName }</strong>}
        <span>{ status }</span>
        { !paid && status !== 'Access expired' && <ActionLink className="osf-action" arrow={ false } href={ '/vault/?file=' + encodeURIComponent( row.fileId ) }>Open secure access</ActionLink> }
      </div>;
    } ) }
    {state==='ready' && eligible.length>0 && <div className="osf-actions">
      <Button variant="primary" disabled={downloading || !selected.length || selected.length>MAX_VAULT_ARCHIVE_FILES || selected.some(id=>!eligible.includes(id))} loading={downloading} onClick={()=>void start(selected)}>{selected.length>1?'Download selected files (ZIP)':'Download selected file'}</Button>
      <Button variant="secondary" disabled={downloading || eligible.length>MAX_VAULT_ARCHIVE_FILES} onClick={()=>void start(eligible)}>Download all available paid files{eligible.length>1?' (ZIP)':''}</Button>
      <small>Select up to 25 files, 64 MB total per download.</small>
    </div>}
    {message && <p role="status">{message}</p>}
    { state === 'ready' && <p className="osf-copy">The recent list is limited to 100 files, supplemented by available response attachments. Existing exact-file links remain valid when access is authorised.</p> }
    <div className="osf-actions">
      { state === 'error' && <Button variant="secondary" glyph={ false } className="osf-action" onClick={ () => setRetry( n => n + 1 ) }>Try again</Button> }
      <Button variant="secondary" glyph={ false } className="osf-action" onClick={ onClose }>Done</Button>
    </div>
  </div>;
}
