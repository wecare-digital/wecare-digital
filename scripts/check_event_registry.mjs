#!/usr/bin/env node
/**
 * Validates config/event-registry.json (the unified business event contract).
 * Structure and policy only; it never contacts a provider.
 *   node scripts/check_event_registry.mjs [path]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_EVENTS = [
  'page_view', 'view_item', 'search', 'generate_lead', 'contact_whatsapp', 'qualified_lead', 'add_to_cart',
  'begin_checkout', 'payment_captured', 'purchase', 'refund', 'subscription_started', 'subscription_renewed',
  'service_completed',
];
export const PROVIDERS = [ 'ga4', 'google_ads', 'meta_capi', 'openai_ads', 'microsoft_uet' ];
const CORE = [ 'eventId', 'source', 'occurredAt', 'tenant', 'consent' ];
/** Event names each provider documents. A mapping outside its list is a fabricated schema. */
export const SUPPORTED = {
  ga4: new Set( [ 'page_view', 'view_item', 'search', 'generate_lead', 'qualify_lead', 'add_to_cart', 'begin_checkout', 'purchase', 'refund', 'contact_whatsapp' ] ),
  meta_capi: new Set( [ 'PageView', 'ViewContent', 'Search', 'Lead', 'Contact', 'AddToCart', 'InitiateCheckout', 'Purchase', 'Subscribe' ] ),
  openai_ads: new Set( [ 'page_viewed', 'contents_viewed', 'items_added', 'checkout_started', 'order_created', 'lead_created',
    'registration_completed', 'appointment_scheduled', 'subscription_created', 'trial_started' ] ),
};
const OPENAI_SHAPE = {
  page_viewed: 'contents', contents_viewed: 'contents', items_added: 'contents', checkout_started: 'contents', order_created: 'contents',
  lead_created: 'customer_action', registration_completed: 'customer_action', appointment_scheduled: 'customer_action',
  subscription_created: 'plan_enrollment', trial_started: 'plan_enrollment',
};
const FORBIDDEN_IN_PARAMS = [ 'email', 'phone', 'name', 'address', 'pan', 'aadhaar', 'card', 'upi_vpa', 'document_number', 'free_text_message' ];

export function validateRegistry( reg ) {
  const errors = [];
  const err = ( m ) => errors.push( m );
  if ( !/^\d+\.\d+\.\d+$/.test( reg.registryVersion || '' ) ) err( 'registryVersion must be semver' );
  if ( !reg.envelope || !reg.events || !reg.providers ) { err( 'envelope, events and providers are required' ); return errors; }
  for ( const k of [ 'eventId', 'eventName', 'eventVersion', 'source', 'occurredAt', 'tenant', 'consent', 'currency', 'value', 'orderId',
    'paymentId', 'attribution', 'dedupKey', 'processing' ] ) {
    if ( !reg.envelope[ k ] ) err( `envelope.${ k } missing` );
  }
  const sourceEnum = reg.envelope.source?.enum || [];
  for ( const p of PROVIDERS ) if ( !reg.providers[ p ] ) err( `providers.${ p } missing` );
  const d = reg.retryPolicy?.default;
  if ( !d || !( d.maxAttempts >= 1 ) || !d.backoff ) err( 'retryPolicy.default needs maxAttempts and backoff' );
  if ( !( reg.retryPolicy?.providerWindows?.openai_ads?.maxEventAgeDays <= 7 ) ) err( 'openai_ads retry window must be 7 days or less (Conversions API rejects older events)' );
  if ( reg.retryPolicy?.paymentPath?.blocking !== false ) err( 'tracking must be non-blocking on the payment path' );
  for ( const name of REQUIRED_EVENTS ) if ( !reg.events[ name ] ) err( `event ${ name } missing` );
  const dedupSeen = new Map();
  for ( const [ name, ev ] of Object.entries( reg.events ) ) {
    const at = ( m ) => err( `${ name }: ${ m }` );
    if ( !Number.isInteger( ev.version ) || ev.version < 1 ) at( 'version must be an integer >= 1' );
    if ( !Array.isArray( ev.sources ) || !ev.sources.length || ev.sources.some( ( s ) => !sourceEnum.includes( s ) ) ) at( 'sources must be a non-empty subset of envelope.source.enum' );
    const required = ev.required || [];
    for ( const c of CORE ) if ( !required.includes( c ) ) at( `required must include ${ c }` );
    if ( required.includes( 'value' ) && !required.includes( 'currency' ) ) at( 'value requires currency' );
    for ( const f of [ ...required, ...( ev.optional || [] ) ] ) if ( FORBIDDEN_IN_PARAMS.includes( f ) ) at( `field ${ f } is forbidden (PII)` );
    if ( typeof ev.dedupKey !== 'string' || !ev.dedupKey.startsWith( `${ name }:` ) || !/\{[^}]+\}/.test( ev.dedupKey ) ) at( 'dedupKey must be "<event>:{placeholder}"' );
    else if ( dedupSeen.has( ev.dedupKey ) ) at( `dedupKey collides with ${ dedupSeen.get( ev.dedupKey ) }` );
    dedupSeen.set( ev.dedupKey, name );
    if ( typeof ev.serverRetry !== 'boolean' ) at( 'serverRetry must be boolean' );
    const provs = ev.providers || {};
    for ( const p of PROVIDERS ) if ( !( p in provs ) ) at( `providers.${ p } must be present (use null for no mapping)` );
    for ( const p of Object.keys( provs ) ) if ( !PROVIDERS.includes( p ) ) at( `unknown provider ${ p }` );
    if ( ev.internalOnly && Object.values( provs ).some( Boolean ) ) at( 'internalOnly event must not map to any provider' );
    for ( const [ p, m ] of Object.entries( provs ) ) {
      if ( !m ) continue;
      if ( typeof m.event !== 'string' || !m.event ) { at( `${ p } mapping needs event` ); continue; }
      if ( typeof m.implemented !== 'boolean' ) at( `${ p } mapping needs implemented true/false` );
      if ( SUPPORTED[ p ] && !SUPPORTED[ p ].has( m.event ) ) at( `${ p } has no documented event "${ m.event }"` );
      if ( p === 'ga4' && m.custom !== true && [ 'contact_whatsapp' ].includes( m.event ) ) at( 'ga4 contact_whatsapp must be flagged custom' );
      if ( p === 'openai_ads' && m.data?.type !== OPENAI_SHAPE[ m.event ] ) at( `openai_ads ${ m.event } needs data.type ${ OPENAI_SHAPE[ m.event ] }` );
    }
  }
  // Commerce policy.
  const hasAll = ( n, ...f ) => f.every( ( k ) => reg.events[ n ]?.required?.includes( k ) );
  if ( reg.events.purchase && !hasAll( 'purchase', 'orderId', 'paymentId', 'currency', 'value' ) ) err( 'purchase must require orderId, paymentId, currency, value' );
  if ( reg.events.payment_captured && !hasAll( 'payment_captured', 'orderId', 'paymentId', 'currency', 'value' ) ) err( 'payment_captured must require orderId, paymentId, currency, value' );
  if ( reg.events.refund && !hasAll( 'refund', 'orderId', 'paymentId', 'refundId', 'currency', 'value' ) ) err( 'refund must require orderId, paymentId, refundId, currency, value' );
  for ( const n of [ 'purchase', 'subscription_started', 'subscription_renewed' ] ) {
    if ( reg.events[ n ] && !hasAll( n, 'paymentId' ) ) err( `${ n } must require paymentId (captured payment only)` );
  }
  for ( const n of [ 'add_to_cart', 'begin_checkout', 'view_item', 'page_view', 'search' ] ) {
    for ( const [ p, m ] of Object.entries( reg.events[ n ]?.providers || {} ) ) {
      if ( m && /purchase|order_created|Purchase/.test( m.event ) ) err( `${ n } must not map to a purchase event (${ p })` );
    }
  }
  if ( reg.events.refund?.providers && Object.keys( reg.events.refund.providers ).length && reg.events.refund.providers.meta_capi ) err( 'refund has no documented Meta CAPI event' );
  return errors;
}

function main() {
  const file = path.resolve( process.argv[ 2 ] || path.join( path.dirname( fileURLToPath( import.meta.url ) ), '..', 'config', 'event-registry.json' ) );
  let reg;
  try { reg = JSON.parse( fs.readFileSync( file, 'utf8' ) ); } catch ( e ) { console.error( `event registry: cannot read ${ file }: ${ e.message }` ); process.exit( 1 ); }
  const errors = validateRegistry( reg );
  if ( errors.length ) { errors.forEach( ( e ) => console.error( `ERROR ${ e }` ) ); process.exit( 1 ); }
  console.log( `event registry OK: v${ reg.registryVersion }, ${ Object.keys( reg.events ).length } events, ${ PROVIDERS.length } providers` );
}
if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) main();
