export type WsRequestView = 'requests' | 'flow-docs' | 'shipments' | 'whatsapp-logs';
export function resolveWsRequestView(raw: string | string[] | undefined): WsRequestView {
  return raw === 'flow-docs' || raw === 'shipments' || raw === 'whatsapp-logs' ? raw : 'requests';
}
// Preserve the existing Admin-only Request boundary; no wider service role access is granted.
export function canAccessWsRequestTools(role: string, loading: boolean): boolean {
  return !loading && role === 'Admin';
}
