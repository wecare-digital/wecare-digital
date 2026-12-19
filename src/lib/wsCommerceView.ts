export type WsCommerceView = 'orders' | 'catalog' | 'manage';

/** Never coerce array query inputs into an editor selection. */
export function resolveWsCommerceView(value: unknown): WsCommerceView {
  return value === 'manage' ? 'manage' : value === 'catalog' ? 'catalog' : 'orders';
}

/** Native catalog mutations require Admin on the server; mirror this in WS. */
export function canManageWsCatalog(role: string, loading: boolean): boolean {
  return !loading && role === 'Admin';
}
