/**
 * WS UI boundary only. API authorization and tenant isolation remain server-owned.
 * Pending/unknown claims fail closed; Partner never enters staff-wide WS views.
 */
export const LEGACY_PARTNER_ACCOUNT_PATH = '/workspace/engage/whatsapp/my-account';

export type WsStaffAccess = 'loading' | 'staff' | 'partner' | 'denied';

export function getWsStaffAccess(role: string, loading: boolean): WsStaffAccess {
  if (loading) return 'loading';
  if (role === 'Admin' || role === 'Operator' || role === 'Viewer') return 'staff';
  if (role === 'Partner') return 'partner';
  return 'denied';
}
