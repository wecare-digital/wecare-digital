import React, { useEffect, useId, useRef, useState } from 'react';
import Button from '../ui/Button';
import { parsePayments, servicePaymentLabel, type ServicePayment } from './CustomerOrderRequests';
import { formatPaiseINR } from '../../lib/money';
import { collectOrderInvoiceArchive, downloadInvoiceArchive } from '../../lib/orderInvoiceArchive';
import Checkbox from '../ui/Checkbox';
import { fetchLinkedReceipts, type LinkedReceipt } from '../../lib/customerLinkedReceipts';
import { fetchInvoiceUrl, triggerDownload } from '../../lib/customerInvoice';

type Props = {
  orderNumber: string; originalRef: string; originalDate: number | null; originalAmount: number | null;
  currency: string; originalAvailable: boolean; payments: ServicePayment[]; paymentsReady: boolean; initialRef: string;
  token: string; summariesEndpoint: string; onExpired: () => void;
  busy: Record<string, string>; onDownload: ( serviceRef: string ) => void; onClose: () => void; onRefresh: () => void;
};

function date ( stamp: number ) {
  return new Date( stamp * 1000 ).toLocaleString( [], { dateStyle: 'medium', timeStyle: 'short' } );
}

export default function OrderInvoiceChooser ( { orderNumber, originalRef, originalDate, originalAmount, currency,
  originalAvailable, payments, paymentsReady, initialRef, busy, onDownload, onClose, onRefresh, token, summariesEndpoint, onExpired }: Props ): React.ReactElement {
  const id = useId();
  const title = useRef<HTMLHeadingElement>( null );
  const [ selected, setSelected ] = useState<string[]>( initialRef ? [initialRef] : originalAvailable ? [''] : [] );
  const chosen = selected.length === 1 ? selected[0] : '';
  const toggle = ( ref: string ) => setSelected( previous => previous.includes( ref ) ? previous.filter( item => item !== ref ) : [...previous, ref] );
  useEffect( () => { title.current?.focus( { preventScroll: true } ); title.current?.scrollIntoView( { block: 'start' } ); }, [] );
  const [linkedReceipts,setLinkedReceipts] = useState<LinkedReceipt[]>([]);
  const [linkedState,setLinkedState] = useState<'loading'|'ready'|'incomplete'|'error'>('loading');
  const [linkedRevision,setLinkedRevision] = useState(0);
  const expireRef = useRef(onExpired);
  useEffect(()=>{expireRef.current=onExpired;},[onExpired]);
  useEffect(()=>{
    const controller = new AbortController();
    queueMicrotask(()=>{ if(!controller.signal.aborted){setLinkedReceipts([]); setLinkedState('loading');} });
    void fetchLinkedReceipts(summariesEndpoint,token,orderNumber,controller.signal).then(result=>{
      if(controller.signal.aborted) return;
      if(result.kind==='expired'){expireRef.current();return;}
      if(result.kind!=='ok'){setLinkedState('error');return;}
      setLinkedReceipts(result.rows);setLinkedState(result.complete?'ready':'incomplete');
    });
    return ()=>controller.abort();
  },[summariesEndpoint,token,orderNumber,linkedRevision]);
  const childSelected = selected.some(ref=>linkedReceipts.some(row=>row.referenceId===ref));
  const valid = Boolean( originalRef && originalDate && selected.length && selected.every( ref => ref ? payments.some( p => p.referenceId === ref ) || linkedReceipts.some(p=>p.referenceId===ref) : originalAvailable ) );
  const current = selected.length === 1 ? busy[ chosen || originalRef ] : undefined;
  const run = useRef<AbortController | null>( null );
  const [ bulkBusy, setBulkBusy ] = useState( false );
  const [ bulkError, setBulkError ] = useState( '' );
  const anyBusy = busy[ originalRef ] === 'busy' || payments.some( p => busy[ p.referenceId ] === 'busy' );
  useEffect( () => () => { run.current?.abort(); }, [ token, orderNumber ] );

  async function downloadAll ( only?: readonly string[] ) {
    if ( run.current || anyBusy || !token || !originalRef || !originalDate || !Number.isInteger( originalDate ) || originalDate <= 0 ) return;
    const controller = new AbortController();
    run.current = controller;
    setBulkBusy( true );
    setBulkError( '' );
    const { signal } = controller;
    const timeout = setTimeout( () => controller.abort(), 120000 );
    const active = () => run.current === controller;
    try {
      // Always refresh the server's complete owner-scoped payment projection,
      // even if the chooser already displays a previously loaded list.
      const response = await fetch( summariesEndpoint, {
        method: 'POST', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify( { action: 'request-service-web-summaries', orderNumbers: [ orderNumber ] } ),
      } );
      if ( !active() || signal.aborted ) return;
      if ( response.status === 401 ) { onExpired(); return; }
      if ( !response.ok ) throw new Error( 'Invoice list unavailable' );
      const body = await response.json() as { servicePaymentsByOrder?: Record<string, unknown> };
      const raw = body?.servicePaymentsByOrder?.[ orderNumber ];
      const fresh = parsePayments( raw );
      // Refuse an absent, malformed or incomplete list; never silently omit a payment.
      if ( !Array.isArray( raw ) || fresh.length !== raw.length ) throw new Error( 'Invoice list unavailable' );
      let linked:LinkedReceipt[]=[];
      if (!only || only.some(ref=>!fresh.some(p=>p.referenceId===ref) && ref!=='')) {
        const children=await fetchLinkedReceipts(summariesEndpoint,token,orderNumber,signal);
        if(!active() || signal.aborted) return;
        if(children.kind==='expired'){onExpired();return;}
        if(children.kind!=='ok' || (!only && !children.complete)) throw new Error('Linked receipts unavailable');
        linked=children.rows;
      }
      const available = [ ...( originalAvailable ? [ '' ] : [] ), ...fresh.map( p => p.referenceId ), ...linked.map(row=>row.referenceId) ];
      if(new Set(available).size!==available.length) throw new Error('Ambiguous receipt selection');
      if ( only && ( !only.length || only.some( ref => !available.includes( ref ) ) ) ) throw new Error( 'Selected receipts unavailable' );
      const refs = only ? [...only] : available;
      if(only && refs.length===1) {
        const child=linked.find(row=>row.referenceId===refs[0]);
        if(child) {
          const grant=await fetchInvoiceUrl(token,child.referenceId,child.createdAt,undefined,signal);
          if(!active() || signal.aborted) return;
          if(grant.kind==='expired'){onExpired();return;}
          if(grant.kind==='ok'){triggerDownload(grant.url);return;}
          setBulkError(grant.kind==='none'?'This receipt is not available yet. Check again later.':'Could not download this receipt. Try again.');return;
        }
      }
      const result = await collectOrderInvoiceArchive( token, orderNumber, originalRef, originalDate, refs, signal, linked );
      if ( !active() || signal.aborted ) return;
      if ( result.kind === 'expired' ) { onExpired(); return; }
      if ( result.kind === 'ok' ) { downloadInvoiceArchive( result.blob, result.filename.replace( /^invoices-/, 'receipts-' ) ); return; }
      setBulkError( result.kind === 'none' ? 'Not all receipts are available yet. Download available receipts individually.'
        : result.kind === 'too-large' ? 'The archive is too large. Download receipts individually.'
        : 'Could not download all receipts. Try again or download individually.' );
    } catch {
      if ( active() ) setBulkError( 'Could not download all receipts. Try again or download individually.' );
    } finally {
      clearTimeout( timeout );
      if ( active() ) {
        if ( signal.aborted ) setBulkError( 'Receipt download timed out. Try again or download individually.' );
        run.current = null;
        setBulkBusy( false );
      }
    }
  }
  return <section className="oic public-auth-task-container" data-public-task-frame={ bulkBusy || linkedState === 'loading' ? 'checking' : 'idle' } aria-labelledby={ id } aria-busy={ bulkBusy }>
    <h2 ref={ title } id={ id } tabIndex={ -1 }>Choose receipts</h2>
    <p>Linked to <strong data-wc-no-translate>{ orderNumber }</strong></p>
    <fieldset disabled={ bulkBusy }>
      <legend>Select the receipts you want to download</legend>
      { originalAvailable && <label><Checkbox checked={ selected.includes( '' ) } onChange={ () => toggle( '' ) } />
        <span><strong>Order receipt</strong><small>{ originalDate ? date( originalDate ) : '' }</small></span>
        <span data-wc-no-translate>{ formatPaiseINR( originalAmount, currency ) || 'Amount unavailable' }</span></label> }
      { payments.map( ( payment, index ) => <label key={ payment.referenceId }>
        <Checkbox checked={ selected.includes( payment.referenceId ) } onChange={ () => toggle( payment.referenceId ) } />
        <span><strong>{ servicePaymentLabel( payment.sku, payment.application ) } receipt { payments.slice( index ).filter( item => item.sku === payment.sku && Boolean( item.application ) === Boolean( payment.application ) ).length }</strong>
          <small>{ date( payment.paidAt ) }</small>
          { payment.requestReference && <small data-wc-no-translate>{ payment.requestReference }</small> }
        </span><span data-wc-no-translate>{ formatPaiseINR( payment.amountPaise, payment.currency ) }</span>
      </label> ) }
      {linkedReceipts.map(payment=><label key={payment.referenceId}>
        <Checkbox checked={selected.includes(payment.referenceId)} onChange={()=>toggle(payment.referenceId)} />
        <span><strong>{payment.service} receipt</strong><small>{date(payment.paidAt)}</small>
          <small data-wc-no-translate>{payment.orderNumber} · {payment.referenceId}</small></span>
        <span data-wc-no-translate>{formatPaiseINR(payment.amountPaise,payment.currency)}</span>
      </label>)}
    </fieldset>
    {linkedState!=='ready' && <p role="status">{linkedState==='loading'?'Checking linked receipts…':'Some linked receipts are unavailable. Refresh before downloading all receipts.'} {linkedState!=='loading' && <Button data-public-action="" variant="secondary" size="sm" type="button" className="oic-refresh" disabled={bulkBusy} onClick={()=>setLinkedRevision(n=>n+1)}>Refresh linked receipts</Button>}</p>}
    { !paymentsReady && <p role="status">Request receipts have not been loaded. <Button data-public-action="" variant="secondary" size="sm" type="button" className="oic-refresh" disabled={ bulkBusy } onClick={ onRefresh }>Refresh</Button></p> }
    { current === 'none' && <p role="status">This receipt is not available yet. Check again later.</p> }
    { ( current === 'failed' || current === 'rate' ) && <p role="alert">Could not download this receipt. Try again.</p> }
    { bulkError && <p role="alert">{ bulkError }</p> }
    <div className="oic-actions">
      <Button data-public-action="" variant="primary" type="button" loading={ current === 'busy' || (bulkBusy && childSelected && selected.length===1) } disabled={ !valid || bulkBusy || anyBusy } onClick={ () => selected.length === 1 && !childSelected ? onDownload( chosen ) : void downloadAll( selected ) }>
        { current === 'busy' ? 'Preparing receipt…' : selected.length > 1 ? 'Download selected receipts (ZIP)' : 'Download receipt' }</Button>
      <Button data-public-action="" variant="secondary" type="button" loading={ bulkBusy } disabled={ !originalRef || !originalDate || !Number.isInteger( originalDate ) || originalDate <= 0 || bulkBusy || anyBusy }
        onClick={ () => void downloadAll() }>{ bulkBusy ? 'Preparing receipts…' : 'Download all receipts (ZIP)' }</Button>
      <Button data-public-action="" variant="ghost" type="button" onClick={ onClose }>Cancel</Button>
    </div>
    <style jsx>{`
      .oic{width:min(100%,560px);margin:0 auto 24px;box-sizing:border-box;padding:clamp(28px,4vw,36px) clamp(24px,4.5vw,40px);border:0;border-radius:0;background:transparent;color:var(--public-text);overflow-wrap:anywhere}
      h2{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);scroll-margin-top:128px}p{font-size:var(--public-supporting-size)}fieldset{border:0;padding:0;margin:20px 0;min-width:0}legend{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));margin-bottom:10px}
      label{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:14px 0;border:0;cursor:pointer}
      label input{width:18px;height:18px;accent-color:var(--public-brand-green)}small{display:block;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-muted);margin-top:4px}
      .oic-actions{display:grid;gap:10px}.oic-actions :global([data-wc-action]){width:100%}input:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      :global(.oic-refresh){display:inline-flex;min-height:44px;width:auto;padding:4px 10px}
      @media(max-width:359px){label>span:last-child{grid-column:2}.oic{padding-inline:16px}}
    `}</style>
  </section>;
}
