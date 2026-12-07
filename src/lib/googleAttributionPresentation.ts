/**
 * PERMANENT OWNER DECISION (6 Dec 2026): Google attribution is hidden on every public
 * surface. The owner states WECARE.DIGITAL has an offline agreement with Google and accepts
 * the risk. Default is ON; only NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION=false restores the
 * standard credits. Guarded by scripts/check_google_attribution_hidden.mjs and recorded in
 * docs/public-provider-presentation.md. Do not flip this default without the owner asking.
 */
export const OMIT_GOOGLE_ATTRIBUTION = process.env.NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION !== 'false';
