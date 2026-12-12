import React from 'react';
import * as api from '../../../api/client';
import { isOrderNumber } from '../../../lib/paymentVocabulary';
import { openExternal } from '../../../lib/capacitor';
import { useInlineNotice } from '../../../hooks/useInlineNotice';
import Button from '../../ui/Button';

function when ( value: number ) {
  return new Date( value * 1000 ).toLocaleString( 'en-IN', { dateStyle: 'medium', timeStyle: 'short' } );
}

export default function WebsiteDropDocsOrders () {
  const { toast, feedback } = useInlineNotice();
  const [number, setNumber] = React.useState( '' );
  const [page, setPage] = React.useState<api.DropDocsOrderPage | null>( null );
  const [loading, setLoading] = React.useState( false );
  const [saving, setSaving] = React.useState( false );
  const [error, setError] = React.useState( '' );
  const [reply, setReply] = React.useState( '' );
  const replyKey = React.useRef<{ text: string; id: string } | null>( null );
  const [cursor, setCursor] = React.useState<string | undefined>();
  const inFlight = React.useRef( false );

  async function load ( order: string, next?: string ) {
    if ( !isOrderNumber( order ) || inFlight.current ) return;
    inFlight.current = true;
    setLoading( true ); setError( '' ); setPage( null );
    try {
      const result = await api.listWebsiteDropDocsOrder( order, next );
      if ( !result.ok ) { setError( result.failure.message ); return; }
      if ( result.data.contract !== api.WEBSITE_DROP_DOCS_CONTRACT || result.data.orderNumber !== order
        || !Array.isArray( result.data.documents ) || !Array.isArray( result.data.responses ) ) {
        setError( 'Website Drop Docs is not available on this server yet.' ); return;
      }
      setCursor( next ); setPage( result.data );
    } finally { inFlight.current = false; setLoading( false ); }
  }

  async function download ( id: string ) {
    if ( saving || loading ) return;
    const result = await api.getWebsiteDropDocsDownload( id );
    if ( result.ok && result.data.contract === api.WEBSITE_DROP_DOCS_CONTRACT && result.data.url )
      void openExternal( result.data.url );
    else toast.error( 'Private document download unavailable' );
  }

  async function review ( id: string, status: 'approved' | 'rejected' ) {
    if ( saving || loading || !page ) return;
    setSaving( true );
    try {
      const result = await api.reviewWebsiteDropDocsDocument( id, status );
      if ( !result.ok || result.data.contract !== api.WEBSITE_DROP_DOCS_CONTRACT || result.data.updated !== true ) {
        toast.error( 'Review status not confirmed. Refresh before retrying.' ); return;
      }
      await load( page.orderNumber, cursor );
    } finally { setSaving( false ); }
  }

  async function publish () {
    const text = reply.trim();
    if ( saving || loading || !page?.documents.length || !text || text.length > 500 ) return;
    setSaving( true );
    try {
      if ( !replyKey.current || replyKey.current.text !== text )
        replyKey.current = { text, id: window.crypto.randomUUID() };
      const result = await api.publishWebsiteDropDocsResponse( page.documents[0].documentId, replyKey.current.id, text );
      if ( !result.ok || result.data.contract !== api.WEBSITE_DROP_DOCS_CONTRACT || result.data.updated !== true ) {
        toast.error( 'Response not confirmed. Retry the unchanged response to avoid duplicates.' ); return;
      }
      replyKey.current = null; setReply( '' );
      toast.success( 'Response published to the order' );
      await load( page.orderNumber, cursor );
    } finally { setSaving( false ); }
  }

  return <section className="website-dd" aria-label="Website Drop Docs by order">
    <h2>Website Drop Docs</h2>
    { feedback }
    <p>Search by the existing order number. Only verified paid website files and published customer responses are shown.</p>
    <form onSubmit={ event => { event.preventDefault(); replyKey.current = null; setReply( '' ); void load( number.trim().toUpperCase() ); } }>
      <label data-public-integrated-field=""><span>Order number</span><input data-public-ui="" data-public-neutral-placeholder="" value={ number } onChange={ e => setNumber( e.target.value.toUpperCase() ) } placeholder="WD-ORD-…" disabled={ loading || saving } /></label>
      <Button type="submit" variant="primary" disabled={ loading || saving || !isOrderNumber( number.trim() ) }>Find documents</Button>
    </form>
    { loading && <p role="status">Checking order…</p> }
    { error && <p role="alert">{ error }</p> }
    { page && <>
      <h3>{ page.orderNumber }</h3>
      { page.documents.length === 0 && <p>No paid website documents on this page.</p> }
      { page.documents.length > 0 && <div className="website-dd-table" role="region" aria-label="Website Drop Docs table" tabIndex={ 0 }>
        <table>
          <caption>Verified paid files for the selected order.</caption>
          <thead><tr><th scope="col">Document</th><th scope="col">Order</th><th scope="col">Payment reference</th><th scope="col">Uploaded</th><th scope="col">Review status</th><th scope="col">Actions</th></tr></thead>
          <tbody>{ page.documents.map( doc => <tr key={ doc.documentId }>
            <th scope="row">{ doc.name }<small>{ doc.fileName } · { ( doc.size / 1048576 ).toFixed( 2 ) } MB</small>{ doc.note && <p>{ doc.note }</p> }</th>
            <td>{ page.orderNumber }</td><td>{ doc.paymentReference || 'Not recorded' }</td>
            <td>{ when( doc.createdAt ) }</td><td>{ doc.status }</td>
            <td><div className="actions">
              <Button variant="secondary" size="sm" disabled={ saving || loading } onClick={ () => void download( doc.documentId ) }>Download</Button>
              <Button variant="secondary" size="sm" disabled={ saving || loading || doc.status === 'approved' } onClick={ () => void review( doc.documentId, 'approved' ) }>Approve</Button>
              <Button variant="secondary" size="sm" disabled={ saving || loading || doc.status === 'rejected' } onClick={ () => void review( doc.documentId, 'rejected' ) }>Reject</Button>
            </div></td>
          </tr> ) }</tbody>
        </table>
      </div> }
      <div className="actions">
        { cursor && <Button variant="secondary" size="sm" disabled={ saving || loading } onClick={ () => void load( page.orderNumber ) }>Newest documents</Button> }
        { page.nextCursor && <Button variant="secondary" size="sm" disabled={ saving || loading } onClick={ () => void load( page.orderNumber, page.nextCursor || undefined ) }>Older documents</Button> }
      </div>
      <h3>Customer responses</h3>
      { page.responses.map( ( response, index ) => <article key={ `${response.postedAt}-${index}` }>
        <small>{ when( response.postedAt ) }</small><p>{ response.text }</p>
      </article> ) }
      { page.documents.length > 0 && <form onSubmit={ e => { e.preventDefault(); void publish(); } }>
        <label data-public-integrated-field=""><span>Add response</span><textarea data-public-ui="" data-public-neutral-placeholder="" value={ reply } maxLength={ 500 } rows={ 4 } disabled={ saving || loading } onChange={ e => setReply( e.target.value ) } placeholder="Response visible to the customer" /></label>
        <small>{ reply.length } / 500</small>
        <Button type="submit" variant="primary" disabled={ saving || loading || !reply.trim() }>Publish response</Button>
      </form> }
    </> }
    <style jsx>{`
      .website-dd{display:grid;gap:12px;padding:18px;background:var(--surface);border-radius:12px}
      .website-dd h2,.website-dd h3,.website-dd p{margin:0}
      .website-dd form,.website-dd label,.website-dd article{display:grid;gap:8px;min-width:0}
      .website-dd input,.website-dd textarea{border:0;border-radius:6px;background:var(--bg-secondary);color:var(--text);padding:12px;font:inherit;width:100%;box-sizing:border-box}
      .website-dd input:focus-visible,.website-dd textarea:focus-visible{outline:2px solid currentColor;outline-offset:2px}
      .website-dd article{padding:12px;background:var(--bg-secondary);border-radius:6px;overflow-wrap:anywhere}
      .website-dd small{color:var(--text-muted)}
      .website-dd-table{max-width:100%;overflow-x:auto}
      .website-dd-table:focus-visible{outline:2px solid currentColor;outline-offset:2px}
      .website-dd-table table{width:100%;border-collapse:collapse;text-align:start}
      .website-dd-table caption{text-align:start;color:var(--text-muted);padding:8px 0}
      .website-dd-table th,.website-dd-table td{padding:12px;vertical-align:top;border-bottom:1px solid var(--border);text-align:start;overflow-wrap:anywhere}
      .website-dd-table small{display:block;margin-top:4px}
      .website-dd .actions{display:flex;flex-wrap:wrap;gap:8px}
    `}</style>
  </section>;
}
