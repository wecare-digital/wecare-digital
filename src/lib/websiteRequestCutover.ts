/** The eight owner-approved website request forms are closed to NEW requests.
 * Legacy payment status/resume routes are deliberately retained. Draft Meta
 * assets are never launched by this module. */
export const WHATSAPP_ONLY_REQUESTS = [
  'submit-request', 'request-amendment', 'drop-docs', 'shipments-track',
  'request-pickup', 'leave-review', 'subscribe', 'referral',
] as const;
export function isWhatsAppOnlyRequest(action: string): boolean {
  return (WHATSAPP_ONLY_REQUESTS as readonly string[]).includes(action);
}
export function needsLegacyPaymentRecovery(action: string): boolean {
  return ['submit-request', 'request-amendment', 'drop-docs', 'request-pickup'].includes(action);
}
