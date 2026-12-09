/**
 * Inventory view for the Scope 1 and 2 inventory. Renders the Scope12Inventory built in
 * src/lib/greenLedger/scope12.ts and adds no figures. UNKNOWN is a word with a symbol, never colour alone.
 * The same markup is the print view: see the @media print rules in Scope12Inventory.tsx.
 */
import React from 'react';
import { BASIS_TEXT, CSV_TABLES, SCOPE12_LIMITS_TEXT, SCOPE12_SCHEMA_VERSION } from '../../lib/greenLedger/scope12';
import type { CsvTable, Scope12Inventory } from '../../lib/greenLedger/scope12';
import GlTable from './GlTable';
import { CATEGORY_OPTIONS, EVIDENCE_OPTIONS } from '../../lib/greenLedger/scope12Fields';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';

const Unknown: React.FC = () => <span className="gl-unknown"><span aria-hidden="true">⚠ </span>UNKNOWN</span>;
const Val: React.FC<{ text: string | null | undefined }> = ( { text } ) => ( text ? <>{ text }</> : <Unknown /> );

const CSV_LABEL: Record<CsvTable, string> = { lines: 'Activity and emission lines', gaps: 'Period gaps' };
const categoryLabel = ( v: string ): string => CATEGORY_OPTIONS.find( ( o ) => o.value === v )?.label ?? '';
const evidenceLabel = ( v: string ): string => ( v === '' ? '' : EVIDENCE_OPTIONS.find( ( o ) => o.value === v )?.label.split( ' (' )[ 0 ] ?? '' );

interface Props {
  inv: Scope12Inventory;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onDownloadJson: () => void;
  onDownloadCsv: ( table: CsvTable ) => void;
  onPrint: () => void;
  onEdit: () => void;
}

const Scope12Report: React.FC<Props> = ( { inv, headingRef, onDownloadJson, onDownloadCsv, onPrint, onEdit } ) => {
  const { inputs, completeness } = inv;
  return (
    <article className="gl-report" aria-labelledby="gl-s12-report-heading">
      <header className="gl-report-head">
        <h2 id="gl-s12-report-heading" tabIndex={ -1 } ref={ headingRef }>{ PRODUCT_NAME }: Scope 1 and 2 inventory</h2>
        <dl className="gl-meta">
          <div><dt>Inventory ID</dt><dd>{ inv.inventoryId }</dd></div>
          <div><dt>Organisation</dt><dd><Val text={ inputs.context.organisation } /></dd></div>
          <div><dt>Reporting period</dt><dd>{ inputs.context.period_start && inputs.context.period_end ? `${ inputs.context.period_start } to ${ inputs.context.period_end }` : <Unknown /> }</dd></div>
          <div><dt>GWP basis</dt><dd>{ inputs.context.gwp_basis || <Unknown /> }{ inputs.context.gwp_basis ? '' : ' (UNSPECIFIED)' }</dd></div>
          <div><dt>Generated</dt><dd>{ inv.generatedAt }</dd></div>
          <div><dt>Schema</dt><dd>{ SCOPE12_SCHEMA_VERSION }</dd></div>
          <div><dt>Factor registry</dt><dd>{ inv.bundleVersion } (hash <span className="gl-hash">{ inv.bundleHash }</span>)</dd></div>
          <div><dt>Inputs hash</dt><dd className="gl-hash">{ inv.inputsHash }</dd></div>
        </dl>
        <div className="gl-actions gl-no-print">
          <button type="button" className="gl-btn gl-btn-primary" data-wc-action="primary" data-wc-action-arrow="" onClick={ onDownloadJson }>Download JSON</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ onPrint }>Print or save as PDF</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" onClick={ onEdit }>Edit entries</button>
        </div>
        <div className="gl-actions gl-no-print" role="group" aria-label="Download one table as CSV">
          { CSV_TABLES.map( ( t ) => (
            <button type="button" className="gl-btn" data-wc-action="secondary" data-wc-action-arrow="" key={ t } onClick={ () => onDownloadCsv( t ) }>CSV: { CSV_LABEL[ t ] }</button>
          ) ) }
        </div>
      </header>

      <section aria-labelledby="gl-s12-status">
        <h3 id="gl-s12-status">Status</h3>
        <p className="gl-headline">{ inv.statusText }</p>
      </section>

      <section aria-labelledby="gl-s12-totals">
        <h3 id="gl-s12-totals">Totals</h3>
        <p>Each total is kept apart. Nothing is added across rows below, and nothing is netted.</p>
        <GlTable label="Totals" data={ inv.totals } columns={ [
          { header: 'Total', rowHeader: true, render: ( t ) => BASIS_TEXT[ t.basis ] },
          { header: 'Result', render: ( t ) => t.status === 'KNOWN' ? `${ t.value } ${ t.unit_out }` : <Unknown /> },
          { header: 'Reason', render: ( t ) => t.status === 'KNOWN' ? '' : `${ t.code }: ${ t.reason }` },
        ] } />
      </section>

      <section aria-labelledby="gl-s12-lines">
        <h3 id="gl-s12-lines">Activity lines</h3>
        { inv.lines.length === 0 ? <p>No activity lines entered.</p> : (
          <GlTable label="Activity lines" data={ inv.lines } columns={ [
            { header: 'Line', rowHeader: true, render: ( { row } ) => <>{ row.id }: <Val text={ row.facility } />{ row.energy_type ? ` (${ row.energy_type })` : '' }</> },
            { header: 'Category', render: ( { row } ) => <Val text={ categoryLabel( row.category ) } /> },
            { header: 'Period', render: ( { row } ) => row.period_start && row.period_end ? `${ row.period_start } to ${ row.period_end }` : <Unknown /> },
            { header: 'Quantity', render: ( { row } ) => row.quantity && row.unit ? `${ row.quantity } ${ row.unit }` : <Unknown /> },
            { header: 'Supporting record', render: ( { row } ) => <Val text={ evidenceLabel( row.evidence_status ) } /> },
            { header: 'Data source', render: ( { row } ) => <Val text={ row.data_source } /> },
          ] } />
        ) }
      </section>

      <section aria-labelledby="gl-s12-emissions">
        <h3 id="gl-s12-emissions">Emission lines</h3>
        { inv.lines.length === 0 ? <p>No emission lines, because no activity lines were entered.</p> : (
          <GlTable label="Emission lines" data={ inv.lines.flatMap( ( l ) => l.results.map( ( e ) => ( { l, e } ) ) ) } columns={ [
            { header: 'Line', rowHeader: true, render: ( { l } ) => l.row.id },
            { header: 'Basis', render: ( { e } ) => BASIS_TEXT[ e.basis ] },
            { header: 'Result', render: ( { e } ) => e.status === 'KNOWN' ? `${ e.value } ${ e.unit_out }` : <Unknown /> },
            { header: 'Reason', render: ( { e } ) => e.status === 'KNOWN' ? `Factor ${ e.factor?.factor_id } version ${ e.factor?.factor_version }` : `${ e.code }: ${ e.reason }` },
          ] } />
        ) }
      </section>

      <section aria-labelledby="gl-s12-completeness">
        <h3 id="gl-s12-completeness">Completeness</h3>
        <p>
          { completeness.lines } line{ completeness.lines === 1 ? '' : 's' } entered: { completeness.scope1_lines } Scope 1, { completeness.scope2_lines } Scope 2.
          { ' ' }{ completeness.complete_lines } with every detail filled.
        </p>
        { completeness.missing.length === 0 ? <p>No missing details on the lines entered.</p> : (
          <ul className="gl-list">
            { completeness.missing.map( ( m ) => <li key={ m.line_id }>Line { m.line_id }: <Unknown /> { m.items.join( ', ' ) }</li> ) }
          </ul>
        ) }
      </section>

      <section aria-labelledby="gl-s12-gaps">
        <h3 id="gl-s12-gaps">Period coverage</h3>
        { completeness.reporting_period_known ? (
          completeness.gaps.length === 0 ? <p>No uncovered days found for the site and category groups you entered.</p> : (
            <GlTable label="Days not covered by any line" data={ completeness.gaps } columns={ [
              { header: 'Site', rowHeader: true, render: ( g ) => <Val text={ g.facility } /> },
              { header: 'Category', render: ( g ) => <Val text={ categoryLabel( g.category ) } /> },
              { header: 'From', render: ( g ) => g.from },
              { header: 'To', render: ( g ) => g.to },
              { header: 'Days', render: ( g ) => g.days },
            ] } />
          )
        ) : <p>The reporting period is <Unknown />, so period gaps cannot be listed. Enter its start and end dates.</p> }
        { completeness.notes.length > 0 ? (
          <ul className="gl-list">
            { completeness.notes.map( ( n, i ) => <li key={ i }>{ n.note }</li> ) }
          </ul>
        ) : null }
        <p className="gl-hint">Only the site and category groups you entered are checked. The tool does not know which other activities your sites have.</p>
      </section>

      <section aria-labelledby="gl-s12-limits">
        <h3 id="gl-s12-limits">Limits of this inventory</h3>
        <ul className="gl-list">
          { SCOPE12_LIMITS_TEXT.map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
      </section>
    </article>
  );
};

export default Scope12Report;
