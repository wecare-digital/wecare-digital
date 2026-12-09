import React from 'react';

export interface PolicyTableRow {
  label: React.ReactNode;
  content: React.ReactNode;
  /** Quiet note row (neutral edge and surface) instead of a topic accent. */
  note?: boolean;
}

export interface PolicyTableProps {
  rows: readonly PolicyTableRow[];
  /** Unlabelled closing copy spanning both columns. */
  footer?: React.ReactNode;
  ariaLabel: string;
  className?: string;
}

/**
 * Responsive policy table: labelled rows (th scope="row") with Home body typography. Phones keep
 * the 22px body size and stack each label above its text instead of shrinking type to fit two
 * columns. The first three rows carry the green, blue and purple topic accents. Adds no copy.
 */
export default function PolicyTable( { rows, footer, ariaLabel, className }: PolicyTableProps ) {
  return (
    <table className={ [ 'wc-policy-table', className ].filter( Boolean ).join( ' ' ) } aria-label={ ariaLabel }>
      <tbody>
        { rows.map( ( row, index ) => (
          <tr key={ index } className={ row.note ? 'wc-policy-note' : undefined }><th scope="row">{ row.label }</th><td>{ row.content }</td></tr>
        ) ) }
      </tbody>
      { footer != null && <tfoot><tr><td colSpan={ 2 }>{ footer }</td></tr></tfoot> }
      <style jsx global>{`
        .wc-policy-table{width:100%;table-layout:fixed;border-collapse:collapse;font-family:var(--font-sans)}
        .wc-policy-table :is(th,td){
          padding:14px var(--public-table-cell-inline);text-align:start;vertical-align:top;
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);
          line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
          color:var(--public-forest-ink);overflow-wrap:anywhere;text-wrap:pretty;
          border:0;border-block-end:1px solid var(--public-card-hairline);
        }
        .wc-policy-table th{width:34%;font-weight:var(--public-card-weight);background:var(--policy-tint);border-inline-start:3px solid var(--policy-accent)}
        .wc-policy-table tbody tr:nth-child(1){--policy-accent:var(--public-accent-green);--policy-tint:var(--public-accent-green-tint)}
        .wc-policy-table tbody tr:nth-child(2){--policy-accent:var(--public-accent-blue);--policy-tint:var(--public-accent-blue-tint)}
        .wc-policy-table tbody tr:nth-child(3){--policy-accent:var(--public-accent-purple);--policy-tint:var(--public-accent-purple-tint)}
        .wc-policy-table .wc-policy-note{--policy-accent:var(--public-policy-note-edge);--policy-tint:var(--public-policy-note-surface)}
        .wc-policy-table .wc-policy-note td,.wc-policy-table tfoot td{background:var(--public-policy-note-surface);border-block-end:0}
        .wc-policy-table p{margin:0;font:inherit;letter-spacing:inherit;color:inherit}
        .wc-policy-table p+p{margin-block-start:10px}
        /* Phones keep Home's body size: rows stack (label above text) instead of shrinking type to fit two columns. */
        @media(max-width:767px){.wc-policy-table,.wc-policy-table :is(tbody,tfoot,tr){display:block}.wc-policy-table :is(th,td){display:block;width:auto;padding:12px 14px}.wc-policy-table tbody th{border-block-end:0;padding-block-end:6px}}
        @media(forced-colors:active){.wc-policy-table :is(th,td){background:Canvas;color:CanvasText;border-block-end-color:CanvasText}.wc-policy-table th{border-inline-start-color:CanvasText}}
      `}</style>
    </table>
  );
}
