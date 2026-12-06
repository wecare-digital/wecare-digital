/** Display-only projection of the canonical F008 submission. Never infer contact permission. */
export type StaffReferralResponse = {
  name: string;
  whatsapp: string;
  details: string;
  permissionConfirmed: true;
};

export function staffReferralResponse ( submission: { flowCode?: string; formData?: unknown } ): StaffReferralResponse | null {
  if ( submission.flowCode !== 'WD-F008-REFERRAL' || typeof submission.formData !== 'string' || submission.formData.length > 16384 ) return null;
  try {
    const data: unknown = JSON.parse( submission.formData );
    if ( !data || typeof data !== 'object' || Array.isArray( data ) ) return null;
    const fields = data as Record<string, unknown>;
    const name = fields.referred_name, whatsapp = fields.referred_whatsapp, details = fields.referral_details;
    if ( typeof name !== 'string' || !name.trim() || name.length > 120 ||
      typeof whatsapp !== 'string' || !/^\+?[1-9][0-9]{6,14}$/.test( whatsapp ) ||
      typeof details !== 'string' || !details.trim() || details.length > 300 ||
      fields.permission_confirmed !== true ) return null;
    return { name, whatsapp, details, permissionConfirmed: true };
  } catch { return null; }
}
