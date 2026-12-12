import React from 'react';
import ActionLink from '../ui/ActionLink';
import ActionDisclosure from '../ui/ActionDisclosure';

/** Preview only: no cart or checkout until data rights and fulfilment are ready. */
export default function NanoClimateHistoryOffer({placeName}:{placeName:string}) {
  return <section className="nc-history-offer" aria-labelledby="nc-historical-title">
    <p className="nc-history-kicker">Nano Climate</p>
    <h2 id="nc-historical-title">Historical Climate Report</h2>
    <p>One location, one historical period, a combined air and weather report.</p>
    <div className="nc-history-price"><strong>₹299</strong><span>Proposed base price per report</span></div>
    <p role="status">Report preview only — purchasing is not available yet.</p>
    <dl><div><dt>Location</dt><dd>{placeName}</dd></div><div><dt>Proposed scope</dt><dd>Up to 30 days, subject to licensed data coverage</dd></div><div><dt>Format</dt><dd>PDF and daily data, where permitted</dd></div></dl>
    <ActionLink href="/samples/nano-climate-historical-report.html" variant="secondary">View sample report</ActionLink>
    <ActionDisclosure summary="Report contents and availability" size="sm">
      <p>Daily air-quality and weather summaries, coverage, sources and historical trends. Purchasing is not available yet. The final payable amount will follow the existing checkout pricing engine when the product launches.</p>
    </ActionDisclosure>
    <style jsx>{`
      .nc-history-offer{min-width:0;box-sizing:border-box;padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-bg);color:var(--public-heading);display:flex;flex-direction:column;gap:var(--space-3)}
      h2,p,dl,dd{margin:0}h2{font-size:var(--public-card-size);line-height:var(--public-card-leading)}
      p,dt,dd,.nc-history-price span{font-size:var(--public-supporting-size);line-height:1.5;overflow-wrap:anywhere}
      .nc-history-kicker{color:var(--public-muted);font-weight:600}
      .nc-history-price{background:var(--public-search-field-surface);border-radius:var(--public-cta-radius);padding:var(--space-3);display:flex;align-items:baseline;flex-wrap:wrap;gap:var(--space-3)}
      .nc-history-price strong{font-size:var(--public-section-size);line-height:1.1}
      dl>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:var(--space-2);padding-block:var(--space-2);border-block-end:1px solid var(--public-card-hairline)}
      dt{color:var(--public-muted)}dd{font-weight:550}
    `}</style>
  </section>;
}
