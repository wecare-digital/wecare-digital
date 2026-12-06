import type { FlowSubmissionItem } from '../api/domains/commerce';

type RequestKind = 'Submit Request' | 'Request Amendment' | 'Pickup Request' | 'Track';
export type WebsiteRequestDetail = { kind: RequestKind; fields: { label: string; value: string }[] };

const paidContracts = [
  { kind: 'Submit Request', prefix: 'website:f004:', code: '01.WD_SR', reference: /^WD-SR-[A-F0-9]{8}(?:-[A-F0-9]{24})?$/ },
  { kind: 'Request Amendment', prefix: 'website:f005:', code: 'WD_AMEND', reference: /^WD-AMD-[A-F0-9]{8}(?:-[A-F0-9]{24})?$/ },
  { kind: 'Pickup Request', prefix: 'website:pickup:', code: 'WD-PU', reference: /^WD-PU-[A-F0-9]{8}(?:-[A-F0-9]{24})?$/ },
] as const;

export function staffWebsiteRequestKind ( row: FlowSubmissionItem ): RequestKind | null {
  if ( row.channel !== 'website' || !row.orderId || !row.orderNumber ) return null;
  const aid = row.paymentAttemptId;
  if ( typeof aid === 'string' && aid ) {
    const contract = paidContracts.find( entry => row.flowToken === entry.prefix + aid && row.flowCode === entry.code && entry.reference.test( row.submissionId ) );
    return contract?.kind || null;
  }
  const token = /^website:F006-website-v1:([a-f0-9]{64})$/.exec( row.flowToken || '' );
  if ( token && row.submissionId === 'WD-TRK-' + token[1].slice( 0, 24 ).toUpperCase()
    && row.flowCode === 'shipments' && row.websiteNonpaymentService === 'shipments-track'
    && /^[a-f0-9]{64}$/.test( row.websiteNonpaymentFingerprint || '' ) && row.paymentRequired === false
    && row.paymentStatus === 'none' ) return 'Track';
  return null;
}

function safeText ( value: unknown, limit: number ): string {
  return typeof value === 'string' && value.trim() && value.length <= limit
    && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test( value ) ? value.trim() : '';
}

/** Explicit form fields only; do not display arbitrary JSON, private notes or provider data. */
export function staffWebsiteRequestDetail ( row: FlowSubmissionItem ): WebsiteRequestDetail | null {
  const kind = staffWebsiteRequestKind( row );
  if ( !kind ) return null;
  let form: Record<string, unknown> = {};
  if ( typeof row.formData === 'string' && row.formData.length <= 16384 ) {
    try {
      const value: unknown = JSON.parse( row.formData );
      if ( value && typeof value === 'object' && !Array.isArray( value ) ) form = value as Record<string, unknown>;
    } catch { /* Missing or invalid form data is not a submitted answer. */ }
  }
  const fields: WebsiteRequestDetail['fields'] = [];
  const add = ( label: string, raw: unknown, limit: number ) => {
    const value = safeText( raw, limit );
    if ( value ) fields.push( { label, value } );
  };
  if ( kind === 'Submit Request' || kind === 'Track' ) add( 'Note', form.note || row.description, 300 );
  if ( kind === 'Request Amendment' ) {
    add( 'Existing request', form.request_number || row.customerRequestReference, 100 );
    add( 'Change requested', form.change_requested || row.description, 300 );
  }
  if ( kind === 'Pickup Request' ) {
    add( 'Pickup address', form.pickup_address, 500 );
    add( 'Preferred date', form.preferred_date, 10 );
    add( 'Time window', form.pickup_window, 16 );
    add( 'Items to collect', form.package_description, 120 );
  }
  return { kind, fields };
}
