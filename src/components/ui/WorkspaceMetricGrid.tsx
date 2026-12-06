import React from 'react';

interface Metric { label: string; value: React.ReactNode; }

/** Present authoritative supplied values as definition pairs. No aggregation or formatting. */
export default function WorkspaceMetricGrid({ ariaLabel, metrics }: { ariaLabel: string; metrics: readonly Metric[] }) {
  return (
    <dl data-workspace-metric-grid="" aria-label={ariaLabel}>
      {metrics.map(({ label, value }) => (
        <div data-workspace-metric-card="" key={label}>
          <dt data-workspace-metric-label="">{label}</dt>
          <dd data-workspace-metric-value="">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
