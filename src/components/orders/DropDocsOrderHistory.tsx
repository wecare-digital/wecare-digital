import React, { useEffect, useState } from 'react';
import Button from '../ui/Button';

const ENDPOINT = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
type Doc = { documentId: string; name: string; fileName: string; size: number; status: string; createdAt: number };
type Page = { orderNumber: string; documents: Doc[]; responses: { text: string; postedAt: number }[]; nextCursor: string | null };
const time = ( value: number ) => new Date( value * 1000 ).toLocaleString( [], { dateStyle: 'medium', timeStyle: 'short' } );

export default function DropDocsOrderHistory ( { token, orderNumber }: { token: string; orderNumber: string } ) {
  const [cursor, setCursor] = useState<string | null>( null );
  const [revision, setRevision] = useState( 0 );
  const [state, setState] = useState<{ key: string; token: string; page?: Page; error?: boolean }>();
  const key = JSON.stringify( [ orderNumber, cursor, revision ] );
  useEffect( () => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch( ENDPOINT, {
          method: 'POST', cache: 'no-store', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify( { action: 'drop-docs-web-history', orderNumber, ...( cursor ? { cursor } : {} ) } ),
        } );
        if ( !response.ok ) throw new Error( 'Unavailable' );
        const body = await response.json();
        if ( body.contract !== 'F003-website-v1' || body.orderNumber !== orderNumber
          || !Array.isArray( body.documents ) || !Array.isArray( body.responses ) ) throw new Error( 'Unavailable' );
        if ( !controller.signal.aborted ) setState( { key, token, page: body as Page } );
      } catch {
        if ( !controller.signal.aborted ) setState( { key, token, error: true } );
      }
    };
    void load();
    return () => controller.abort();
  }, [ token, orderNumber, cursor, key ] );
  const current = state?.key === key && state.token === token ? state : undefined;
  const page = current?.page;
  return <section className="drop-docs-history" aria-label="Drop Docs order history">
    <h3>Drop Docs</h3>
    { !current && <p role="status">Checking documents…</p> }
    { current?.error && <><p role="status">Website document history is not available.</p>
      <Button variant="secondary" glyph={ false } className="osf-action" onClick={ () => setRevision( n => n + 1 ) }>Try again</Button></> }
    { page && <>
      { !page.documents.length && <p>No paid website documents on this page.</p> }
      { page.documents.map( doc => <div key={ doc.documentId } className="history-row">
        <strong>{ doc.name }</strong>
        <small>{ doc.fileName } · { ( doc.size / 1048576 ).toFixed( 2 ) } MB</small>
        <small>{ time( doc.createdAt ) } · { doc.status }</small>
      </div> ) }
      { cursor && <Button variant="secondary" glyph={ false } className="osf-action" onClick={ () => setCursor( null ) }>Newest documents</Button> }
      { page.nextCursor && <Button variant="secondary" glyph={ false } className="osf-action" onClick={ () => setCursor( page.nextCursor ) }>Older documents</Button> }
      <h3>Responses</h3>
      { !page.responses.length && <p>No Drop Docs response has been shared yet.</p> }
      { page.responses.map( ( reply, i ) => <div className="history-row" key={ `${reply.postedAt}-${i}` }>
        <small>{ time( reply.postedAt ) }</small><p>{ reply.text }</p>
      </div> ) }
    </> }
    <style jsx>{`
      .drop-docs-history{display:grid;gap:12px;margin-block:20px;overflow-wrap:anywhere}
      .drop-docs-history h3,.drop-docs-history p{margin:0}
      .history-row{display:grid;gap:6px;padding:12px;border:0;border-radius:6px;background:var(--public-lime-tint)}
      .history-row p{white-space:pre-wrap}
      .history-row small{color:var(--public-muted)}
    `}</style>
  </section>;
}
