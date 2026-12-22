import React from 'react';
/** Anchor on the product page's existing Checkout action (ProductBuyBox, unchanged). */
export const PLAN_TRIP_ANCHOR = 'plan-this-trip';
/**
 * Optional, separate from the fare results. Carries no search data or prices: the existing checkout
 * and request flows have no prefill entry point, so this only points at the unchanged Checkout action.
 */
export default function PlanTripCard ( { href = `#${ PLAN_TRIP_ANCHOR }` }: { href?: string } = {} ) {
  return (
    <aside className="plan-card" aria-labelledby="plan-card-title" data-wcs="components-flight-plan-card">
      <h3 id="plan-card-title">Plan this trip with us</h3>
      <p>Optional. We plan your trip with you under the flight planning service. Fares and third-party bookings are not included.</p>
      <a className="plan-card-link" href={ href }>See flight planning</a>
      <style jsx>{`
        .plan-card{display:grid;gap:8px;padding:16px;border:1px dashed var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px)}
        .plan-card h3,.plan-card p{margin:0}
        .plan-card p{font-size:var(--public-meta-size,14px)}
        .plan-card-link{justify-self:start;min-height:44px;display:inline-flex;align-items:center;font-weight:600;color:var(--public-brand-green,#1a1a1a)}
        .plan-card-link:focus-visible{outline:3px solid var(--public-brand-green,#1a1a1a);outline-offset:2px}
      `}</style>
    </aside>
  );
}
