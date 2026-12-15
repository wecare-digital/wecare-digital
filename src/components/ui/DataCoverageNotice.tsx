import React from 'react';
export default function DataCoverageNotice({label,message}:{label?:string;message:string}) {
  return <div role="status" className="coverage-notice">{label&&<strong>{label}</strong>}<span>{message}</span><style jsx>{`
    .coverage-notice{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2);padding:var(--space-3);border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);color:var(--public-muted);font-size:var(--public-meta-size);overflow-wrap:anywhere}
    @media(forced-colors:active){.coverage-notice{border-color:CanvasText;color:CanvasText}}
  `}</style></div>;
}
