/** OpenAI Pixel (oaiq) commerce events, mirroring the Meta Pixel events in metaPixel.ts.
 *
 * Schema: https://developers.openai.com/ads/supported-events
 * Call: oaiq( 'measure', <event name>, { type: 'contents', amount?, currency?, contents? }, { event_id? } )
 * Amounts are integer minor units (paise for INR). The loader (window.oaiq) is installed elsewhere;
 * every function here is a no-op when it is missing. No PII is sent.
 */
type Oaiq = ( ...args: unknown[] ) => void;
function oaiq (): Oaiq | null {
  if ( typeof window === 'undefined' ) return null;
  const candidate = ( window as typeof window & { oaiq?: Oaiq } ).oaiq;
  return typeof candidate === 'function' ? candidate : null;
}
export function hasOpenAiPixel (): boolean {
  return oaiq() !== null;
}
export interface OpenAiContentInput {
  id: string;
  name?: string;
  quantity?: number;
  /** Per-unit price in paise. */
  amountPaise?: number;
}
function toPaise ( value: number | undefined ): number | undefined {
  return typeof value === 'number' && Number.isFinite( value ) && value > 0 ? Math.round( value ) : undefined;
}
function contentItem ( item: OpenAiContentInput, currency: string ): Record<string, unknown> {
  const amount = toPaise( item.amountPaise );
  const quantity = Math.max( 1, Math.floor( Number( item.quantity ) || 1 ) );
  return {
    id: String( item.id ),
    ...( item.name ? { name: item.name } : {} ),
    content_type: 'product',
    quantity,
    ...( amount ? { amount, currency } : {} ),
  };
}
function measure (
  eventName: string,
  items: OpenAiContentInput[],
  amountPaise: number | undefined,
  currency: string,
  eventId?: string,
): void {
  try {
    const pixel = oaiq();
    if ( !pixel || !items.length ) return;
    const amount = toPaise( amountPaise );
    const data = {
      type: 'contents',
      ...( amount ? { amount, currency } : {} ),
      contents: items.map( item => contentItem( item, currency ) ),
    };
    if ( eventId ) pixel( 'measure', eventName, data, { event_id: eventId } );
    else pixel( 'measure', eventName, data );
  } catch {
    // Analytics must never break the page.
  }
}
export function trackOpenAiContentsViewed ( item: OpenAiContentInput, currency = 'INR' ): void {
  measure( 'contents_viewed', [ item ], item.amountPaise, currency );
}
export function trackOpenAiItemsAdded ( item: OpenAiContentInput, currency = 'INR' ): void {
  const qty = Math.max( 1, Math.floor( Number( item.quantity ) || 1 ) );
  const unit = toPaise( item.amountPaise );
  measure( 'items_added', [ item ], unit ? unit * qty : undefined, currency );
}
/** eventId must equal the id the server Conversions API uses (`purchase:<attemptId>`) for dedupe. */
export function trackOpenAiOrderCreated (
  items: OpenAiContentInput[],
  amountPaise: number,
  currency: string,
  eventId: string,
): void {
  measure( 'order_created', items, amountPaise, currency, eventId );
}
