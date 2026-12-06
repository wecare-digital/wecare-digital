/** Build-time opt-in for the reviewed Google-only presentation; never infer a licence from this flag. */
export const OMIT_GOOGLE_ATTRIBUTION = process.env.NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION === 'true';
