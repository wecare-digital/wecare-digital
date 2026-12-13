import type { FormSpec } from './RequestApplication';
import { applicationRef, requestHref } from '../../lib/orderActionRoute';
import ActionLink from '../ui/ActionLink';
import React, { useEffect, useState } from 'react';
import { isOrderNumber } from '../../lib/paymentVocabulary';

const STATUS_LABELS = new Map( [
  [ 'open', 'Received' ], [ 'in_progress', 'In progress' ], [ 'resolved', 'Resolved' ],
  [ 'closed', 'Closed' ], [ 'cancelled', 'Cancelled' ], [ 'submitted', 'Received' ], [ 'awaiting_order_verification', 'In review' ], [ 'pending_confirmation', 'Awaiting pickup confirmation' ],
] );
export type ServicePayment = { referenceId: string; sku: string; amountPaise: number; currency: 'INR'; paidAt: number; requestReference: string; saved: boolean; application?: boolean };
export function servicePaymentLabel ( sku: string, application = false ): string {
  if ( sku === 'RSR7M2P9' && application ) return 'Submit Application';
  return sku === 'SHP7Q4N9' ? 'Pickup Request' : sku === 'RDD9P3M7' ? 'Drop Docs' : sku === 'RAM5Q8K4' ? 'Request Amendment' : 'Submit Request';
}
type History = { rows: Record<string, CustomerRequest[]>; payments: Record<string, ServicePayment[]>; trackUnavailable: Record<string, boolean> };
const EMPTY: History = { rows: {}, payments: {}, trackUnavailable: {} };

type CustomerUpdate = { id?: string; forms?: FormSpec[]; fileId?: string; fileIds?: string[]; text: string; postedAt: number };

export function vaultAttachmentIds(update: Pick<CustomerUpdate,'fileId'|'fileIds'>): string[] {
  const raw=Array.isArray(update.fileIds)?update.fileIds:[update.fileId];
  return [...new Set(raw.slice(0,10).filter((value):value is string=>typeof value==='string' && /^[A-Za-z0-9_-]{1,100}$/.test(value)))];
}
export type CustomerRequest = {
  reference: string;
  status: string;
  active: boolean;
  createdAt: number | null;
  updatedAt: number | null;
  updates: CustomerUpdate[];
};

function timestamp ( value: unknown ): value is number {
  return typeof value === 'number' && Number.isSafeInteger( value ) && value > 0 && value <= 253402300799;
}

function parseRequests ( value: unknown ): CustomerRequest[] {
  if ( !Array.isArray( value ) ) return [];
  return value.slice( 0, 24 ).flatMap( ( row: Partial<CustomerRequest> | null ) => {
    if ( !row || typeof row.reference !== 'string' || ! /^(?:WD-(?:SR|AMD|PU)-[A-F0-9]{8}(?:-[A-F0-9]{24})?|WD-TRK-[A-F0-9]{24})$/.test( row.reference )
      || typeof row.active !== 'boolean' ) return [];
    const updates = Array.isArray( row.updates ) ? row.updates.slice( 0, 8 ).filter(
      item => item && typeof item.text === 'string' && item.text.length > 0 && item.text.length <= 500
        && timestamp( item.postedAt ),
    ) : [];
    return [ {
      reference: row.reference, status: typeof row.status === 'string' ? row.status : '',
      active: row.active, createdAt: timestamp( row.createdAt ) ? row.createdAt : null,
      updatedAt: timestamp( row.updatedAt ) ? row.updatedAt : null, updates,
    } ];
  } );
}

export function parsePayments ( value: unknown ): ServicePayment[] {
  if ( !Array.isArray( value ) ) return [];
  const seen = new Set<string>();
  return value.flatMap( ( row: Partial<ServicePayment> | null ) => {
    if ( !row || typeof row.referenceId !== 'string' || !/^WD-PAY-[A-Z0-9]{6,28}$/.test( row.referenceId )
      || seen.has( row.referenceId ) || ( row.sku !== 'RSR7M2P9' && row.sku !== 'RAM5Q8K4' && row.sku !== 'RDD9P3M7' && row.sku !== 'SHP7Q4N9' ) || row.currency !== 'INR'
      || typeof row.amountPaise !== 'number' || !Number.isSafeInteger( row.amountPaise ) || row.amountPaise <= 0
      || !timestamp( row.paidAt ) || typeof row.saved !== 'boolean' ) return [];
    seen.add( row.referenceId );
    return [ { referenceId: row.referenceId, sku: row.sku, amountPaise: row.amountPaise,
      currency: 'INR' as const, paidAt: row.paidAt, saved: row.saved,
      ...( row.sku === 'RSR7M2P9' && row.saved && row.application === true ? { application: true } : {} ),
      requestReference: typeof row.requestReference === 'string' && /^WD-(?:SR|AMD|PU)-[A-F0-9]{8}(?:-[A-F0-9]{24})?$/.test( row.requestReference ) ? row.requestReference : '' } ];
  } );
}

export function useCustomerOrderRequests (
  endpoint: string, token: string, orderNumbersKey: string, revision = 0,
): History {
  const [ loaded, setLoaded ] = useState<{ token: string } & History>();
  useEffect( () => {
    if ( !token || !orderNumbersKey ) return undefined;
    const numbers = [ ...new Set( orderNumbersKey.split( ',' ).filter( isOrderNumber ) ) ];
    let controller: AbortController | undefined;
    const refresh = async () => {
      controller?.abort();
      const run = new AbortController();
      controller = run;
      for ( let index = 0; index < numbers.length && !run.signal.aborted; index += 20 ) {
        const batch = numbers.slice( index, index + 20 );
        try {
          const response = await fetch( endpoint, {
            method: 'POST', cache: 'no-store', signal: run.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify( { action: 'request-service-web-summaries', orderNumbers: batch } ),
          } );
          if ( !response.ok ) return;
          const body = await response.json() as { requestsByOrder?: Record<string, unknown>; servicePaymentsByOrder?: Record<string, unknown>; trackUnavailableByOrder?: unknown };
          if ( !body.requestsByOrder || run.signal.aborted ) return;
          const result = Object.fromEntries( batch.filter( number => Object.prototype.hasOwnProperty.call( body.requestsByOrder, number ) ).map( number => [ number, parseRequests( body.requestsByOrder?.[ number ] ) ] ) );
          const paid = Object.fromEntries( batch.filter( number => Object.prototype.hasOwnProperty.call( body.servicePaymentsByOrder || {}, number ) )
            .map( number => [ number, parsePayments( body.servicePaymentsByOrder?.[ number ] ) ] ) );
          const unavailable = Array.isArray( body.trackUnavailableByOrder ) ? body.trackUnavailableByOrder : [];
          const trackUnavailable = Object.fromEntries( Object.keys( result ).map( number => [ number, unavailable.includes( number ) ] ) );
          setLoaded( current => ( { token, rows: { ...( current?.token === token ? current.rows : {} ), ...result },
            payments: { ...( current?.token === token ? current.payments : {} ), ...paid },
            trackUnavailable: { ...( current?.token === token ? current.trackUnavailable : {} ), ...trackUnavailable } } ) );
        } catch {
          return;
        }
      }
    };
    void refresh();
    window.addEventListener( 'focus', refresh );
    return () => {
      controller?.abort();
      window.removeEventListener( 'focus', refresh );
    };
  }, [ endpoint, orderNumbersKey, token, revision ] );
  return loaded?.token === token ? loaded : EMPTY;
}

/** Enumerate only assignments already returned for the verified customer order.
 * The payment endpoint still independently proves the exact assignment. */
export function assignedApplications ( requests: CustomerRequest[] ) {
  const seen = new Set<string>();
  return requests.flatMap( request => request.updates.flatMap( update => {
    if ( typeof update.id !== 'string' || !Array.isArray( update.forms ) ) return [];
    return update.forms.flatMap( form => {
      if ( !form || typeof form.title !== 'string' || typeof form.version !== 'string'
          || !Array.isArray( form.fields ) || form.fields.length < 1 || form.fields.length > 20 ) return [];
      const ref = applicationRef( request.reference, update.id!, form.version );
      if ( !ref || seen.has( ref ) ) return [];
      seen.add( ref );
      return [ { ref, reference: request.reference, response: update.id!, form, active: request.active } ];
    } );
  } ) );
}

function RequestTime ( { value }: { value: number } ): React.ReactElement {
  const date = new Date( value * 1000 );
  return <time dateTime={ date.toISOString() }>{ date.toLocaleString( [], {
    dateStyle: 'medium', timeStyle: 'short',
  } ) }</time>;
}

export default function CustomerOrderRequests ( {
  id, requests, application, initiallyOpen = false,
}: { application?: { order?: string; token: string }; id: string; requests: CustomerRequest[]; initiallyOpen?: boolean } ): React.ReactElement {
  const active = requests.some( request => request.active );
  return <details className="order-requests" id={ id } open={ initiallyOpen || undefined }>
    <summary>{ active ? 'View request' : 'Request history' }</summary>
    <ul>
      { requests.map( request => <li key={ request.reference }>
        <div className="request-heading">
          <strong data-wc-no-translate>{ request.reference }</strong>
          <span>{ STATUS_LABELS.get( request.status ) || 'Status unavailable' }</span>
        </div>
        <div>{ request.reference.startsWith( 'WD-TRK-' ) ? 'Track' : request.reference.startsWith( 'WD-AMD-' ) ? 'Request Amendment' : request.reference.startsWith( 'WD-PU-' ) ? 'Pickup Request' : 'Submit Request' }</div>
        { request.createdAt && <div>Submitted <RequestTime value={ request.createdAt } /></div> }
        { request.updatedAt && request.updatedAt !== request.createdAt && <div>Updated <RequestTime value={ request.updatedAt } /></div> }
        { request.updates.length > 0 ? <ul className="customer-updates" aria-label="Shared responses">
          { request.updates.map( ( update, index ) => <li key={ `${update.postedAt}-${index}` }>
            <RequestTime value={ update.postedAt } />
            <p>{ update.text }</p>
            { application?.order && vaultAttachmentIds(update).map((fileId,i)=><ActionLink key={fileId} href={ requestHref( { action: 'vault', order: application.order!, ref: fileId } ) }>View Vault file {i+1} and access terms</ActionLink>) }
            { application?.order && assignedApplications( [{ ...request, updates: [update] }] ).map( item =>
              <ActionLink key={ item.ref } href={ requestHref( { action: 'submit-application', order: application.order!, ref: item.ref } ) }>
                Submit Application · { item.form.title }
              </ActionLink> ) }
          </li> ) }
        </ul> : <p>No response has been shared yet.</p> }
      </li> ) }
    </ul>
    <style jsx>{`
      .order-requests{margin-block:8px 0;max-inline-size:min(100%,24rem);scroll-margin-top:128px;overflow-wrap:anywhere;color:var(--public-text);font-size:var(--ord-history-detail-size,var(--public-supporting-size));font-weight:400}
      summary{cursor:pointer;color:var(--public-brand-green);font-weight:600;text-decoration:underline;text-underline-offset:3px}
      ul{list-style:none;margin:8px 0 0;padding:0}
      li{padding:8px 0;border-block-start:1px solid var(--public-hairline)}
      .request-heading{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
      .customer-updates p{margin:4px 0 0;white-space:pre-wrap}
    `}</style>
  </details>;
}
