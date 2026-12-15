import React from 'react';
import {recordSurfaceStyle} from '../../lib/recordPresentation';

interface Metric { label: string; value: React.ReactNode; detail?: React.ReactNode; }

/** Present authoritative supplied values as definition pairs. No aggregation or formatting. */
export default function WorkspaceMetricGrid({ ariaLabel, metrics }: { ariaLabel: string; metrics: readonly Metric[] }) {
  return (
    <>
    <dl data-workspace-metric-grid="" aria-label={ariaLabel}>
      {metrics.map(({ label, value, detail }) => (
        <div data-workspace-metric-card="" data-record-surface="metric" style={recordSurfaceStyle("metric")} key={label}>
          <dt data-workspace-metric-label="">{label}</dt>
          <dd data-workspace-metric-value="">{value}</dd>
          {detail !== undefined && <dd data-workspace-metric-detail="">{detail}</dd>}
        </div>
      ))}
    </dl>
    <style jsx>{`
[data-workspace-metric-grid]{
  display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:var(--space-4);
  max-inline-size:100%;min-inline-size:0;margin:0 0 var(--space-5);padding:0;
}
[data-workspace-metric-card]{
  display:flex;flex-direction:column;gap:var(--space-1);min-inline-size:0;
  box-sizing:border-box;border:1px solid var(--public-hairline);
  border-radius:var(--public-card-radius);background:var(--public-bg);
  padding:var(--space-4);overflow-wrap:anywhere;box-shadow:none;
}
[data-workspace-metric-value]{
  order:-1;margin:0;color:var(--public-text);font-size:var(--public-card-size);
  font-weight:var(--public-card-weight);line-height:var(--public-card-leading);
  letter-spacing:var(--public-card-tracking);font-variant-numeric:tabular-nums;
}
[data-workspace-metric-label]{
  color:var(--public-muted);font-size:var(--public-meta-size);line-height:1.4;
}
[data-workspace-metric-detail]{
  margin:0;color:var(--public-muted);font-size:var(--public-meta-size);line-height:1.4;
}
@media(max-width:480px){
  [data-workspace-metric-grid]{gap:var(--space-2)}
  [data-workspace-metric-card]{padding:var(--space-3)}
}
    `}</style>
    </>
  );
}
