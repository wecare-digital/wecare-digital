export type WsCommerceView = 'orders' | 'catalog' | 'manage' | 'searches' | 'bookings';

/** Never coerce array query inputs into an editor selection. */
export function resolveWsCommerceView(value: unknown): WsCommerceView {
  if (value === 'searches' || value === 'bookings') return value;
  return value === 'manage' ? 'manage' : value === 'catalog' ? 'catalog' : 'orders';
}

/** Native catalog mutations require Admin on the server; mirror this in WS. */
export function canManageWsCatalog(role: string, loading: boolean): boolean {
  return !loading && role === 'Admin';
}
