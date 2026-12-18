import { homeHeroWords } from '../lib/publicHeroRotation.ts';

/**
 * Four catalogue-specific cues from existing product and policy copy.
 * These describe the surface, not additional offers or entitlements.
 */
const LABELS: Readonly<Partial<Record<string, readonly [string, string, string, string]>>> = {
  'hilos': ['Channels', 'Workflow', 'Consultation', 'Automation'],
  'elsewhere-arogya-yatra': ['Appointments', 'Booking', 'Coordination', 'Care'],
  'elsewhere-visa': ['Preparation', 'Documents', 'Tracking', 'Requirements'],
  'elsewhere-trip': ['Planning', 'Itinerary', 'Travel', 'Stays'],
  'expo-week': ['Destinations', 'Discovery', 'Expo access', 'Experiences'],
  'dastavez-drafting': ['Drafts', 'Documents', 'Preparation', 'Review'],
  'dastavez-registration': ['Paperwork', 'Filing', 'Requirements', 'Status'],
  'dastavez-legal-reference': ['Research', 'References', 'Context', 'Sources'],
  'guided-resolution': ['Preparation', 'Guidance', 'Coordination', 'Support'],
  'case-submission': ['Case materials', 'Organisation', 'Submission', 'Requirements'],
  'paperwork': ['Documents', 'Preparation', 'Format', 'Delivery'],
  'anew': ['Reflection', 'Perspective', 'Reading', 'Clarity'],
  'hunar-kaushal': ['Skills', 'Learning', 'Practice', 'Progress'],
  'hunar-prastuti': ['CV', 'Profile', 'Pitch deck', 'Experience'],
  'merchandise': ['Merchandise', 'Fit', 'Delivery', 'Variants'],
  'kiosk': ['Kiosk', 'Specifications', 'Delivery', 'Hardware'],
  'contribute': ['Contribution', 'Review', 'Receipt', 'Editorial work'],
};

export function shopHeroWords( slug: string ) {
  const labels = Object.hasOwn( LABELS, slug ) ? LABELS[ slug ] : undefined;
  // Unmapped products use the existing purchase journey, not invented capabilities.
  return homeHeroWords( labels ?? ['Details', 'Price', 'Checkout', 'Review'] );
}
