/**
 * Register view for the permit and renewal tracker. Renders the PermitRegister built in
 * src/lib/greenLedger/permits.ts and adds no figures. UNKNOWN is a word with a symbol, never colour alone.
 * The same markup is the print view: see the @media print rules in PermitTracker.tsx.
 */
import React from 'react';
import { CSV_TABLES, PERMIT_LIMITS_TEXT, PERMIT_SCHEMA_VERSION, RENEWAL_STATE_TEXT } from '../../lib/greenLedger/permits';
import type { CsvTable, PermitRegister } from '../../lib/greenLedger/permits';
import { PRODUCT_NAME } from '../../lib/greenLedger/productName';

const Unknown: React.FC = () => <span className="gl-unknown"><span aria-hidden="true">⚠ </span>UNKNOWN</span>;
const Val: React.FC<{ text: string | null | undefined }> = ( { text } ) => ( text ? <>{ text }</> : <Unknown /> );

const LIMIT_TEXT = { EXCEEDS: 'Over your entered limit', NOT_EXCEEDED: 'Not over your entered limit', UNKNOWN: 'UNKNOWN' } as const;
const MONITOR_TEXT = { UNKNOWN: 'UNKNOWN', NO_MEASUREMENT: 'No measurement entered', ON_TIME: 'Next date not passed', OVERDUE: 'Next date passed' } as const;
const EVIDENCE_TEXT: Record<string, string> = { held: 'Held', missing: 'Missing', none: 'None exists' };
const KIND_TEXT: Record<string, string> = {
  RENEWAL_START: 'Renewal window starts',
  RENEWAL_TARGET: 'Planned renewal date',
  EXPIRY: 'End date',
  ACTION_DUE: 'Action due',
  MONITORING_DUE: 'Next measurement',
};
const CSV_LABEL: Record<CsvTable, string> = {
  permits: 'Permits',
  conditions: 'Conditions',
  parameters: 'Parameters',
  measurements: 'Measurements',
  actions: 'Actions',
  checklist: 'Renewal steps',
  reminders: 'Reminders',
};

interface Props {
  reg: PermitRegister;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onDownloadJson: () => void;
  onDownloadCsv: ( table: CsvTable ) => void;
  onDownloadIcs: () => void;
  onPrint: () => void;
  onEdit: () => void;
  onNotify?: () => void;
  notifyText?: string;
}

const Table: React.FC<{ label: string; head: string[]; children: React.ReactNode }> = ( { label, head, children } ) => (
  <div className="gl-table-wrap" role="region" aria-label={ label } tabIndex={ 0 }>
    <table className="gl-table">
      <caption className="gl-sr">{ label }</caption>
      <thead><tr>{ head.map( ( h ) => <th scope="col" key={ h }>{ h }</th> ) }</tr></thead>
      <tbody>{ children }</tbody>
    </table>
  </div>
);

const PermitReport: React.FC<Props> = ( { reg, headingRef, onDownloadJson, onDownloadCsv, onDownloadIcs, onPrint, onEdit, onNotify, notifyText } ) => {
  const { inputs } = reg;
  const permitName = ( id: string ): string => {
    const p = inputs.permits.find( ( x ) => x.id === id );
    return p ? p.reference || p.permit_type || `Permit ${ id }` : '';
  };
  return (
    <article className="gl-report" aria-labelledby="gl-permit-report-heading">
      <header className="gl-report-head">
        <h2 id="gl-permit-report-heading" tabIndex={ -1 } ref={ headingRef }>{ PRODUCT_NAME }: Permit and renewal register</h2>
        <dl className="gl-meta">
          <div><dt>Register ID</dt><dd>{ reg.registerId }</dd></div>
          <div><dt>Counted from</dt><dd>{ reg.today }</dd></div>
          <div><dt>Generated</dt><dd>{ reg.generatedAt }</dd></div>
          <div><dt>Schema</dt><dd>{ PERMIT_SCHEMA_VERSION }</dd></div>
          <div><dt>Inputs hash</dt><dd className="gl-hash">{ reg.inputsHash }</dd></div>
        </dl>
        <div className="gl-actions gl-no-print">
          <button type="button" className="gl-btn gl-btn-primary" data-wc-action="primary" onClick={ onDownloadJson }>Download JSON</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onDownloadIcs }>Download calendar file (.ics)</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onPrint }>Print or save as PDF</button>
          <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onEdit }>Edit entries</button>
        </div>
        <div className="gl-actions gl-no-print" role="group" aria-label="Download one table as CSV">
          { CSV_TABLES.map( ( t ) => (
            <button type="button" className="gl-btn" data-wc-action="secondary" key={ t } onClick={ () => onDownloadCsv( t ) }>CSV: { CSV_LABEL[ t ] }</button>
          ) ) }
        </div>
        { onNotify ? (
          <div className="gl-no-print">
            <button type="button" className="gl-btn" data-wc-action="secondary" onClick={ onNotify }>Turn on browser notifications</button>
            <p className="gl-hint">{ notifyText ?? 'Optional. Your browser will ask first. The notice only counts items from your entries. Nothing is sent anywhere.' }</p>
          </div>
        ) : null }
      </header>

      <section aria-labelledby="gl-permit-status">
        <h3 id="gl-permit-status">Status</h3>
        <p className="gl-headline">{ reg.statusText }</p>
      </section>

      <section aria-labelledby="gl-permit-renewals">
        <h3 id="gl-permit-renewals">Permits and renewal dates</h3>
        { reg.permits.length === 0 ? <p>No permits entered.</p> : (
          <Table label="Permits and renewal dates" head={ [ 'Permit', 'Valid to', 'Days to end date', 'Renewal window starts', 'State', 'Permit document' ] }>
            { reg.permits.map( ( { row, renewal } ) => (
              <tr key={ row.id }>
                <th scope="row">{ row.id }: <Val text={ row.reference || row.permit_type } />{ row.authority ? ` (${ row.authority })` : '' }</th>
                <td><Val text={ row.valid_to } /></td>
                <td><Val text={ renewal.days_to_expiry === null ? null : String( renewal.days_to_expiry ) } /></td>
                <td><Val text={ renewal.renewal_start } /></td>
                <td>{ renewal.state === 'UNKNOWN' ? <Unknown /> : RENEWAL_STATE_TEXT[ renewal.state ] }</td>
                <td><Val text={ EVIDENCE_TEXT[ row.evidence_status ] } /></td>
              </tr>
            ) ) }
          </Table>
        ) }
      </section>

      <section aria-labelledby="gl-permit-measurements">
        <h3 id="gl-permit-measurements">Measurements against your limits</h3>
        { reg.measurements.length === 0 ? <p>No measurements entered.</p> : (
          <Table label="Measurements against your limits" head={ [ 'Measurement', 'Date', 'Value', 'Your limit', 'Result', 'Why', 'Actions' ] }>
            { reg.measurements.map( ( { row, parameter_name, limit, action_ids } ) => {
              const p = inputs.parameters.find( ( x ) => x.id === row.parameter_id );
              return (
                <tr key={ row.id }>
                  <th scope="row">{ row.id }: { parameter_name }</th>
                  <td><Val text={ row.date } /></td>
                  <td>{ row.value ? `${ row.value } ${ row.unit }` : <Unknown /> }</td>
                  <td>{ p && p.limit ? `${ p.limit_type || 'kind not stated' } ${ p.limit } ${ p.unit }` : <Unknown /> }</td>
                  <td>{ limit.result === 'UNKNOWN' ? <Unknown /> : LIMIT_TEXT[ limit.result ] }</td>
                  <td>{ limit.reason }</td>
                  <td>{ action_ids.length > 0 ? action_ids.join( ', ' ) : limit.result === 'EXCEEDS' ? 'None recorded' : '' }</td>
                </tr>
              );
            } ) }
          </Table>
        ) }
      </section>

      <section aria-labelledby="gl-permit-monitoring">
        <h3 id="gl-permit-monitoring">Monitoring dates</h3>
        { reg.parameters.length === 0 ? <p>No parameters entered.</p> : (
          <Table label="Monitoring dates" head={ [ 'Parameter', 'Interval (days)', 'Last measurement', 'Next measurement', 'State' ] }>
            { reg.parameters.map( ( { row, monitoring } ) => (
              <tr key={ row.id }>
                <th scope="row">{ row.id }: <Val text={ row.name } /> ({ permitName( row.permit_id ) })</th>
                <td><Val text={ row.monitoring_days } /></td>
                <td><Val text={ monitoring.last_date } /></td>
                <td><Val text={ monitoring.next_due } /></td>
                <td>{ monitoring.state === 'UNKNOWN' ? <Unknown /> : MONITOR_TEXT[ monitoring.state ] }</td>
              </tr>
            ) ) }
          </Table>
        ) }
      </section>

      <section aria-labelledby="gl-permit-actions">
        <h3 id="gl-permit-actions">Corrective actions</h3>
        { reg.summary.exceedances_without_action > 0 ? (
          <p className="gl-banner">{ reg.summary.exceedances_without_action } measurement{ reg.summary.exceedances_without_action === 1 ? '' : 's' } over a limit you entered ha{ reg.summary.exceedances_without_action === 1 ? 's' : 've' } no action recorded.</p>
        ) : null }
        { reg.actions.length === 0 ? <p>No actions entered.</p> : (
          <Table label="Corrective actions" head={ [ 'Action', 'For measurement', 'Owner', 'Due', 'Status', 'Past due' ] }>
            { reg.actions.map( ( { row, status_text, overdue } ) => (
              <tr key={ row.id }>
                <th scope="row">{ row.id }: <Val text={ row.description } /></th>
                <td>{ row.measurement_id }</td>
                <td><Val text={ row.owner } /></td>
                <td><Val text={ row.due_date } /></td>
                <td>{ status_text === 'UNKNOWN' ? <Unknown /> : status_text }</td>
                <td>{ overdue === null ? <Unknown /> : overdue ? 'Yes' : 'No' }</td>
              </tr>
            ) ) }
          </Table>
        ) }
      </section>

      <section aria-labelledby="gl-permit-conditions">
        <h3 id="gl-permit-conditions">Conditions and renewal steps</h3>
        { inputs.conditions.length === 0 && inputs.checklist.length === 0 ? <p>No conditions or renewal steps entered.</p> : (
          <>
            { inputs.conditions.length > 0 ? (
              <ul className="gl-list">
                { inputs.conditions.map( ( c ) => (
                  <li key={ c.id }>{ c.id } ({ permitName( c.permit_id ) }): <Val text={ c.text } />. Record: <Val text={ EVIDENCE_TEXT[ c.evidence_status ] } />.</li>
                ) ) }
              </ul>
            ) : null }
            { inputs.checklist.length > 0 ? (
              <ul className="gl-list">
                { inputs.checklist.map( ( c ) => (
                  <li key={ c.id }>{ c.done ? 'Done' : 'Not done' }: <Val text={ c.text } /> ({ permitName( c.permit_id ) })</li>
                ) ) }
              </ul>
            ) : null }
          </>
        ) }
      </section>

      <section aria-labelledby="gl-permit-reminders">
        <h3 id="gl-permit-reminders">Reminders from today</h3>
        { reg.reminders.length === 0 ? <p>No upcoming dates from your entries.</p> : (
          <ul className="gl-list">
            { reg.reminders.map( ( r ) => <li key={ `${ r.kind }-${ r.ref_id }` }>{ r.date }: { KIND_TEXT[ r.kind ] }. { r.title }</li> ) }
          </ul>
        ) }
      </section>

      <section aria-labelledby="gl-permit-limits">
        <h3 id="gl-permit-limits">Limits of this register</h3>
        <ul className="gl-list">
          { PERMIT_LIMITS_TEXT.map( ( t ) => <li key={ t }>{ t }</li> ) }
        </ul>
      </section>
    </article>
  );
};

export default PermitReport;
