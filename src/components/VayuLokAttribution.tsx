import React from 'react';

/** Short required provider credit, not a developer notice. Keep beside the data. */
export default function VayuLokAttribution( { type }: { type: 'air' | 'weather' } ) {
  return <div className="vl-credit" translate="no" data-wc-no-translate="true"><span>Google Maps</span><span>{ type === 'air' ? 'Air data: Google' : 'Weather data: Google' }</span><style jsx>{`
    .vl-credit{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;min-width:0;max-width:100%;margin:12px 0 0;color:var(--public-muted,#5e5e5e);font-family:Roboto,Arial,sans-serif;font-size:var(--public-meta-size,14px);font-weight:400;line-height:1.4;overflow-wrap:break-word}
    .vl-credit span:first-child{white-space:nowrap}
  `}</style></div>;
}
