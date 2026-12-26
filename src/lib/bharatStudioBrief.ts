/** Website inquiry only: no persistence, automatic submission, pricing or checkout. */
export const STUDIO_SERVICES = ['Branding & design', 'Custom software', 'AI & automation', 'Cloud & integrations', 'Multiple services / not sure'] as const;
export const STUDIO_BUDGETS = ['Not decided', 'Under ₹25,000', '₹25,000–₹1 lakh', '₹1 lakh–₹5 lakh', '₹5 lakh+'] as const;
export const STUDIO_TIMELINES = ['Flexible', 'Within 1 month', '1–3 months', '3+ months'] as const;
export type StudioBrief = { service: string; business: string; brief: string; budget: string; timeline: string };
export const EMPTY_STUDIO_BRIEF: StudioBrief = { service: '', business: '', brief: '', budget: 'Not decided', timeline: 'Flexible' };
export function formatBharatStudioBrief(input: StudioBrief): string | null {
  const business = input.business.trim();
  const brief = input.brief.trim();
  if (!STUDIO_SERVICES.some(value => value === input.service) || !business || business.length > 100 || !brief || brief.length > 500
    || !STUDIO_BUDGETS.some(value => value === input.budget) || !STUDIO_TIMELINES.some(value => value === input.timeline)) return null;
  return ['Bharat Studio project inquiry', 'Service: ' + input.service, 'Business or project: ' + business, 'Requirements: ' + brief, 'Budget: ' + input.budget, 'Timeline: ' + input.timeline].join('\n');
}
