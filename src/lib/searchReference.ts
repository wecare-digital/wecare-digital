/**
 * A provider search reference is not an order ID, a booking confirmation,
 * a session credential or authority to read a customer's record.
 * Only display canonical UUIDs returned by the existing search backend.
 */
export function searchReference ( value: unknown ): string | undefined {
  if ( typeof value !== 'string' ) return undefined;
  const uuid = value.toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[45][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test( uuid )
    ? uuid : undefined;
}
