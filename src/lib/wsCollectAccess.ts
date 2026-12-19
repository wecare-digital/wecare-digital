export type WsCollectView = 'create' | 'log' | 'vault' | 'records' | 'framework' | 'gst' | 'timing';
export type WsPaymentSection = 'collect' | 'vault' | 'contribute';

export function resolveWsCollectView(raw: string | string[] | undefined): WsCollectView {
  if (raw === 'log' || raw === 'vault' || raw === 'records' || raw === 'framework' || raw === 'gst' || raw === 'timing') return raw;
  return 'create';
}

export function resolveWsPaymentSection(raw: string | string[] | undefined): WsPaymentSection {
  return raw === 'vault' || raw === 'contribute' ? raw : 'collect';
}

/** GST is backend Admin-only. Timing is conservatively Admin-only in WS until
 * the existing config-write role matrix is verified with approved fixtures. */
export function canAccessWsCollectView(role: string, loading: boolean, view: WsCollectView): boolean {
  if (loading || !['Admin','Operator','Viewer'].includes(role)) return false;
  return view === 'gst' || view === 'timing' ? role === 'Admin' : true;
}
