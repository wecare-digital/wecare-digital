/**
 * Draft data list view for the CBAM supplier pack. Renders the CbamPack built in
 * src/lib/greenLedger/cbam.ts and adds no figures. UNKNOWN is a word with a symbol, never colour alone.
 * The same markup is the print view: see the @media print rules in CbamPack.tsx.
 */
import React from 'react';
import { CBAM_LIMITS_TEXT, CBAM_SCHEMA_VERSION, O3CI_GUIDE, O3CI_PAGE_URL, TEMPLATE_REFERENCE } from '../../lib/greenLedger/cbam';
import type { CbamPack, ChecklistItem } from '../../lib/greenLedger/cbam';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';

const ValueView: React.FC<{ item: ChecklistItem }> = ( { item } ) =>
  item.status === 'UNKNOWN'
    ? <span className="gl-unknown"><span aria-hidden="true">⚠ </span>UNKNOWN</span>
    : <>{ item.value }</>;

interface Props {
  pack: CbamPack;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onDownloadJson: () => void;
  onDownloadCsv: () => void;
  onPrint: () => void;
  onEdit: () => void;
}

const CbamReport: React.FC<Props> = ( { pack, headingRef, onDownloadJson, onDownloadCsv, onPrint, onEdit } ) => {
  const groups = [ ...new Set( pack.items.map( ( i ) => i.group ) ) ];
  const missing = pack.items.filter( ( i ) => i.status === 'UNKNOWN' );
  return (
    <article className="gl-report" aria-labelledby="gl-cbam-report-heading">
      <header className="gl-report-head">
        <h2 id="gl-cbam-report-heading" tabIndex={ -1 } ref={ headingRef }>{ PRODUCT_NAME }: CBAM supplier data list (draft)</h2>
        <dl className="gl-meta">
          <div><dt>Data list ID</dt><dd>{ pack.reportId }</dd></div>
          <div><dt>Generated</dt><dd>{ pack.generatedAt }</dd></div>
          <div><dt>Schema</dt><dd>{ CBAM_SCHEMA_VERSION }</dd></div>
          <div><dt>Inputs hash</dt><dd className="gl-hash">{ pack.inputsHash }</dd></div>
        </dl>
        <div className="gl-actions gl-no-print">
          <button type="button" className="gl-btn gl-btn-primary" data-wc-action="primary" onClick={ onDownloadJson }>Download JSON</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onDownloadCsv }>Download CSV</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onPrint }>Print or save as PDF</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onEdit }>Edit entries</button>
        </div>
      </header>

      <section aria-labelledby="gl-cbam-status">
        <h3 id="gl-cbam-status">Status</h3>
        <p className="gl-headline">{ pack.statusText }</p>
        <p className="gl-hint">{ TEMPLATE_REFERENCE }</p>
      </section>

      <section aria-labelledby="gl-cbam-checklist">
        <h3 id="gl-cbam-checklist">Completeness checklist</h3>
        { groups.map( ( g ) => (
          <div className="gl-table-wrap" role="region" aria-label={ `${ g } entries` } tabIndex={ 0 } key={ g }>
            <table className="gl-table">
              <caption className="gl-sr">{ g }</caption>
              <thead><tr><th scope="col">{ g }</th><th scope="col">Entry</th><th scope="col">Status</th></tr></thead>
              <tbody>
                { pack.items.filter( ( i ) => i.group === g ).map( ( i ) => (
                  <tr key={ i.id }><th scope="row">{ i.label }</th><td><ValueView item={ i } /></td><td>{ i.status === 'ENTERED' ? 'Entered' : 'UNKNOWN' }</td></tr>
                ) ) }
              </tbody>
            </table>
          </div>
        ) ) }
      </section>

      <section aria-labelledby="gl-cbam-missing">
        <h3 id="gl-cbam-missing">Missing data</h3>
        { missing.length === 0 ? (
          <p>Every item in the list has an entry. Nothing here has been checked by anyone.</p>
        ) : (
          <ul className="gl-list">
            { missing.map( ( i ) => <li key={ i.id }><strong>{ i.label }</strong>: UNKNOWN. Collect: { i.collect }</li> ) }
          </ul>
        ) }
      </section>

      <section aria-labelledby="gl-cbam-next">
        <h3 id="gl-cbam-next">Free official registration path</h3>
        <ul className="gl-list">
          { O3CI_GUIDE.map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
        <p className="gl-no-print"><a href={ O3CI_PAGE_URL } rel="noopener noreferrer" target="_blank">European Commission CBAM Registry and reporting page (opens in a new tab)</a></p>
        <p className="gl-print-only">European Commission CBAM Registry and reporting page: { O3CI_PAGE_URL }</p>
      </section>

      <section aria-labelledby="gl-cbam-limits">
        <h3 id="gl-cbam-limits">Limits of this data list</h3>
        <ul className="gl-list">
          { CBAM_LIMITS_TEXT.map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
      </section>
    </article>
  );
};

export default CbamReport;
