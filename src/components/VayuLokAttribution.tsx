import React from 'react';

/** Short required provider credit, not a developer notice. Keep beside the data. */
export default function VayuLokAttribution( { type }: { type: 'air' | 'weather' } ) {
  return <div className="vl-credit" translate="no" data-wc-no-translate="true"><span>Google Maps</span><span>{ type === 'air' ? 'Source: Includes air quality data from Google' : 'Source: Includes weather data from Google.' }</span><style jsx>{`
    .vl-credit{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;margin:14px 0 0;color:#5e5e5e;font-family:Roboto,Arial,sans-serif;font-size:12px;font-weight:400;line-height:1.4}
    .vl-credit span:first-child{white-space:nowrap;font-size:14px}
  `}</style></div>;
}
