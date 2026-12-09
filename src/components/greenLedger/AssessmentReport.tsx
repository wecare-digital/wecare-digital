/**
 * Report view for the energy assessment. Renders the ReportModel built in
 * src/lib/greenLedger/report.ts; it adds no figures or wording of its own beyond headings.
 * UNKNOWN and NOT ACHIEVED are words with a symbol, never colour alone.
 * The same markup is the print view: see the @media print rules in EnergyCalculator.tsx.
 */
import React from 'react';
import type { Cell, ReportModel, TextRow } from '../../lib/greenLedger/report';

const CellView: React.FC<{ cell: Cell }> = ( { cell } ) => {
  if ( cell.kind === 'UNKNOWN' ) {
    return <span className="gl-unknown"><span aria-hidden="true">⚠ </span>{ cell.text }</span>;
  }
  if ( cell.kind === 'NOT_ACHIEVED' ) {
    return <span className="gl-notachieved"><span aria-hidden="true">◇ </span>{ cell.text }</span>;
  }
  return <>{ cell.text }</>;
};

const TextTable: React.FC<{ caption: string; rows: TextRow[] }> = ( { caption, rows } ) => (
  <div className="gl-table-wrap" data-public-table-region="" role="region" aria-label={ caption } tabIndex={ 0 }>
    <table className="gl-table">
      <caption className="gl-sr">{ caption }</caption>
      <tbody>
        { rows.map( ( r, i ) => (
          <tr key={ `${ r.label }-${ i }` }><th scope="row">{ r.label }</th><td>{ r.value }</td></tr>
        ) ) }
      </tbody>
    </table>
  </div>
);

interface Props {
  model: ReportModel;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onDownloadJson: () => void;
  onDownloadCsv: () => void;
  onPrint: () => void;
  onEdit: () => void;
}

const AssessmentReport: React.FC<Props> = ( { model, headingRef, onDownloadJson, onDownloadCsv, onPrint, onEdit } ) => {
  const h = model.header;
  return (
    <section className="gl-report" aria-labelledby="gl-report-heading">
      { h.synthetic ? <div className="gl-watermark" aria-hidden="true">SYNTHETIC</div> : null }

      {/* 1. Header */}
      <header className="gl-report-head">
        <h2 id="gl-report-heading" tabIndex={ -1 } ref={ headingRef }>{ h.productName }: { h.title }</h2>
        { h.synthetic ? <p className="gl-banner"><strong>SYNTHETIC:</strong> this record is test data, not a real assessment.</p> : null }
        <dl className="gl-meta">
          <div><dt>Project</dt><dd>{ h.projectName }</dd></div>
          <div><dt>Site</dt><dd>{ h.siteLabel }</dd></div>
          <div><dt>Generated</dt><dd>{ h.generatedAt }</dd></div>
          <div><dt>Report ID</dt><dd>{ h.reportId }</dd></div>
          <div><dt>Engine version</dt><dd>{ h.engineVersion }</dd></div>
          <div><dt>Inputs hash</dt><dd className="gl-hash">{ h.inputsHash }</dd></div>
        </dl>
        <p>{ h.registryText }</p>
        <div className="gl-actions gl-no-print">
          <button type="button" className="gl-btn gl-btn-primary" data-wc-action="primary" onClick={ onDownloadJson }>Download JSON</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onDownloadCsv }>Download CSV</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onPrint }>Print view</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onEdit }>Edit inputs and rerun</button>
        </div>
      </header>

      {/* 2. Status line */}
      <section aria-labelledby="gl-r-status">
        <h3 id="gl-r-status">Status</h3>
        <p className="gl-status"><strong>{ model.status.text }</strong>. Label: <strong>{ model.status.label }</strong>.</p>
        <p>{ model.status.sentence }</p>
      </section>

      {/* 3. Result summary and headline */}
      <section aria-labelledby="gl-r-summary">
        <h3 id="gl-r-summary">Result summary</h3>
        <p className="gl-headline">{ model.headline }</p>
        <div className="gl-table-wrap" data-public-table-region="" role="region" aria-label="Result summary table" tabIndex={ 0 }>
          <table className="gl-table">
            <caption className="gl-sr">Result summary</caption>
            <tbody>
              { model.summary.map( ( r, i ) => (
                <tr key={ `${ r.label }-${ i }` }><th scope="row">{ r.label }</th><td><CellView cell={ r.cell } /></td></tr>
              ) ) }
            </tbody>
          </table>
        </div>
      </section>

      {/* Inputs as entered */}
      <section aria-labelledby="gl-r-inputs">
        <h3 id="gl-r-inputs">Inputs as entered</h3>
        <TextTable caption="Project inputs" rows={ model.inputs.project } />
        { model.inputs.lines.map( ( l ) => <TextTable key={ l.title } caption={ `${ l.title } inputs` } rows={ l.rows } /> ) }
      </section>

      {/* 4. Line detail */}
      <section aria-labelledby="gl-r-lines">
        <h3 id="gl-r-lines">Line detail</h3>
        { model.lineDetail.map( ( l ) => (
          <div key={ l.title } className="gl-line-detail">
            <h4>{ l.title }</h4>
            <div className="gl-table-wrap" data-public-table-region="" role="region" aria-label={ `${ l.title } detail table` } tabIndex={ 0 }>
              <table className="gl-table">
                <caption className="gl-sr">{ l.title }</caption>
                <tbody>
                  { l.rows.map( ( r ) => <tr key={ r.label }><th scope="row">{ r.label }</th><td><CellView cell={ r.cell } /></td></tr> ) }
                </tbody>
              </table>
            </div>
            { l.warnings.length > 0 ? (
              <ul className="gl-warnings">{ l.warnings.map( ( w ) => <li key={ w }><span aria-hidden="true">⚠ </span>{ w }</li> ) }</ul>
            ) : null }
          </div>
        ) ) }
      </section>

      {/* 5. Calculation trace */}
      <section aria-labelledby="gl-r-trace">
        <h3 id="gl-r-trace">Calculation steps</h3>
        <p>Each step shows the formula with your numbers, so you can redo it by hand. Steps use full precision. Rounding is applied only for display.</p>
        { model.trace.map( ( t ) => (
          <div key={ t.title }>
            <h4>{ t.title }</h4>
            <ol className="gl-steps">{ t.steps.map( ( s, i ) => <li key={ i }>{ s }</li> ) }</ol>
          </div>
        ) ) }
      </section>

      {/* 6. Emissions */}
      <section aria-labelledby="gl-r-emissions">
        <h3 id="gl-r-emissions">Emissions</h3>
        <p className={ model.emissions.status === 'UNKNOWN' ? 'gl-unknown' : '' }>
          { model.emissions.status === 'UNKNOWN' ? <span aria-hidden="true">⚠ </span> : null }
          <strong>{ model.emissions.heading }</strong>
        </p>
        { model.emissions.lines.map( ( l, i ) => <p key={ i }>{ l }</p> ) }
      </section>

      {/* What-if (sensitivity) */}
      { model.sensitivity ? (
        <section aria-labelledby="gl-r-whatif">
          <h3 id="gl-r-whatif">What-if table</h3>
          { model.sensitivity.notes.map( ( n ) => <p key={ n }>{ n }</p> ) }
          { model.sensitivity.errors.map( ( n ) => <p key={ n } className="gl-error-text"><span aria-hidden="true">⚠ </span><strong>Error:</strong> { n }</p> ) }
          <div className="gl-table-wrap" data-public-table-region="" role="region" aria-label="What-if table" tabIndex={ 0 }>
            <table className="gl-table gl-grid-table">
              <caption className="gl-sr">What-if results by percent change in price and operating hours</caption>
              <thead>
                <tr>
                  <th scope="col">Price change (percent)</th>
                  <th scope="col">Hours change (percent)</th>
                  <th scope="col">Net annual saving</th>
                  <th scope="col">Simple payback</th>
                  <th scope="col">NPV</th>
                </tr>
              </thead>
              <tbody>
                { model.sensitivity.rows.map( ( r ) => (
                  <tr key={ `${ r.tariff_pct }|${ r.hours_pct }` }>
                    <th scope="row">{ r.tariff_pct }</th>
                    <td>{ r.hours_pct }</td>
                    <td><CellView cell={ r.net } /></td>
                    <td><CellView cell={ r.payback } /></td>
                    <td><CellView cell={ r.npv } /></td>
                  </tr>
                ) ) }
              </tbody>
            </table>
          </div>
        </section>
      ) : null }

      {/* 7. Assumptions */}
      <section aria-labelledby="gl-r-assumptions">
        <h3 id="gl-r-assumptions">Assumptions</h3>
        <ul>{ model.assumptions.map( ( a ) => <li key={ a }>{ a }</li> ) }</ul>
      </section>

      {/* 8. Missing data */}
      <section aria-labelledby="gl-r-missing">
        <h3 id="gl-r-missing">Missing data</h3>
        { model.inputProblems.length > 0 ? (
          <ul>{ model.inputProblems.map( ( p ) => <li key={ p }>{ p }</li> ) }</ul>
        ) : null }
        { model.missing.length === 0 ? <p>None. Every field needed for these results was entered.</p> : (
          <div className="gl-table-wrap" data-public-table-region="" role="region" aria-label="Missing data table" tabIndex={ 0 }>
            <table className="gl-table">
              <caption className="gl-sr">Missing data</caption>
              <thead>
                <tr><th scope="col">Field</th><th scope="col">Results it blocks</th><th scope="col">What to collect</th></tr>
              </thead>
              <tbody>
                { model.missing.map( ( m ) => (
                  <tr key={ m.field }>
                    <th scope="row">{ m.label }</th>
                    <td>{ m.blocks.join( '; ' ) }</td>
                    <td>{ m.collect }</td>
                  </tr>
                ) ) }
              </tbody>
            </table>
          </div>
        ) }
      </section>

      {/* 9. Next actions */}
      <section aria-labelledby="gl-r-next">
        <h3 id="gl-r-next">Next actions</h3>
        <ul>{ model.nextActions.map( ( a ) => <li key={ a }>{ a }</li> ) }</ul>
        <p className="gl-no-print">{ model.optionalHelp.text } <a href={ model.optionalHelp.href }>Contact us</a></p>
      </section>

      {/* 10. Limits and disclaimer */}
      <section aria-labelledby="gl-r-limits">
        <h3 id="gl-r-limits">Limits of this report</h3>
        { model.limits.map( ( l ) => <p key={ l }>{ l }</p> ) }
      </section>

      {/* Reproduction block */}
      <section aria-labelledby="gl-r-repro">
        <h3 id="gl-r-repro">Reproduction block</h3>
        <ul className="gl-repro">{ model.reproduction.map( ( r ) => <li key={ r }>{ r }</li> ) }</ul>
      </section>
    </section>
  );
};

export default AssessmentReport;
