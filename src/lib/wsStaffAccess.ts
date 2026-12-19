/**
 * WS UI boundary only. API authorization and tenant isolation remain server-owned.
 * Pending/unknown claims fail closed; Partner never enters staff-wide WS views.
 */
export const PARTNER_WS_HOME = '/ws/account/';

export type WsStaffAccess = 'loading' | 'staff' | 'partner' | 'denied';
export type WsRouteAccess = WsStaffAccess | 'partner-redirect';

export function getWsStaffAccess(role: string, loading: boolean): WsStaffAccess {
  if (loading) return 'loading';
  if (role === 'Admin' || role === 'Operator' || role === 'Viewer') return 'staff';
  if (role === 'Partner') return 'partner';
  return 'denied';
}

/** Uses Next's route pathname, not an untrusted return URL. Match only the
 * concrete account route (with optional trailing slash), never a prefix. */
export function getWsRouteAccess(role: string, loading: boolean, pathname: string): WsRouteAccess {
  const access = getWsStaffAccess(role, loading);
  if (access !== 'partner') return access;
  return pathname === '/ws/account' || pathname === PARTNER_WS_HOME
    ? 'partner'
    : 'partner-redirect';
}
