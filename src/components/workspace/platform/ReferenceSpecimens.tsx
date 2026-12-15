import React, { useState } from 'react';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import Tabs from '../../ui/Tabs';
import Checkbox from '../../ui/Checkbox';
import ContextualFeedback from '../../ui/ContextualFeedback';
import ActionFeedbackNotice from '../../ui/ActionFeedbackNotice';
import Switch from '../../ui/Switch';
import Radio from '../../ui/Radio';
import StatusBadge from '../../ui/StatusBadge';
import WorkspaceMetricGrid from '../../ui/WorkspaceMetricGrid';

const ICON_ACTIONS = [
  { icon: 'refresh', label: 'Refresh' }, { icon: 'add', label: 'Add' }, { icon: 'copy', label: 'Copy' },
  { icon: 'download', label: 'Download' }, { icon: 'edit', label: 'Edit' }, { icon: 'close', label: 'Close' },
] as const;

/** Original reference artwork. Files stay in the repository; this table only lists them. */
export const REFERENCE_SAMPLE_FILES = [
  { file: 'docs/design/foundation/samples/v6-buttons.svg', area: 'V6 buttons (references 1, 3, 4)' },
  { file: 'docs/design/foundation/concepts/v6-more-products.svg', area: 'V6 More products navigation' },
  { file: 'docs/design/foundation/samples/v7-action-feedback.svg', area: 'V7 contextual feedback (reference 2)' },
  { file: 'docs/design/foundation/samples/v8-selection-controls.svg', area: 'V8 selection controls (reference 5)' },
  { file: 'docs/design/foundation/concepts/v13-account-legal-review.svg', area: 'V13 legal review concept' },
] as const;

/**
 * The five approved reference images, rendered with the real shared components
 * (Button, IconButton, ContextualFeedback, ActionFeedbackNotice, Tabs,
 * ui Switch and the shared checkbox and radio CSS). Synthetic, provider-free.
 */
export default function ReferenceSpecimens() {
  const [ tab, setTab ] = useState( 'overview' );
  const [ on, setOn ] = useState( true );
  const [ radio, setRadio ] = useState( 'a' );
  const [ checkedExample, setCheckedExample ] = useState( true );
  const [ uncheckedExample, setUncheckedExample ] = useState( false );
  return (
    <section className="ref-specimens" aria-labelledby="ref-specimens-title" data-reference-specimens="">
      <h2 id="ref-specimens-title">Reference specimens</h2>
      <p>Each block below is the live shared component for one approved reference image. Reference assets and concepts are listed at the end.</p>

      <h3 id="ref-1">Reference 1 and 3: action buttons</h3>
      <div className="ref-row" data-reference="buttons">
        <Button variant="primary">Save &amp; continue</Button>
        <Button variant="secondary" icon="refresh">Refresh</Button>
        <Button variant="ghost" icon="close">Cancel</Button>
        <Button variant="primary" loading>Processing</Button>
        <Button variant="primary" disabled>Continue</Button>
        <Button variant="danger" icon="delete">Delete</Button>
      </div>
      <p className="ref-caption">54px height · 13px radius · circular action glyph</p>

      <h3 id="ref-2">Reference 2: contextual feedback</h3>
      <div className="ref-stack" data-reference="feedback">
        <ContextualFeedback kind="saved" title="Saved successfully" subtitle="Success" />
        <ContextualFeedback kind="processing" title="Processing request" subtitle="In progress" />
        <ContextualFeedback kind="retry" title="Retry request" subtitle="Action required" />
        <ContextualFeedback kind="copied" title="Copy order number" subtitle="Copied" />
      </div>
      <p className="ref-caption">Notification renderer used by every action (ActionNotificationProvider)</p>
      <div className="ref-stack" data-reference="feedback-notice">
        <ActionFeedbackNotice type="success" message="Saved successfully" />
        <ActionFeedbackNotice type="info" message="Processing…" />
        <ActionFeedbackNotice type="error" message="Retry request" />
        <ActionFeedbackNotice type="success" message="Copy order number" subtitle="Copied" />
      </div>

      <h3 id="ref-4">Reference 4: icon actions</h3>
      <div className="ref-row" data-reference="icons">
        { ICON_ACTIONS.map( item => <div className="ref-icon" key={ item.icon }>
          <IconButton icon={ item.icon } ariaLabel={ item.label } />
          <span>{ item.label }</span>
        </div> ) }
      </div>

      <h3 id="ref-5">Reference 5: selection controls</h3>
      <div className="ref-stack" data-reference="selection">
        <Tabs items={ [ { id: 'overview', label: 'Overview' }, { id: 'orders', label: 'Orders' }, { id: 'activity', label: 'Activity' } ] } activeTab={ tab } onChange={ setTab } />
        <Switch checked={ on } onChange={ setOn }>Enabled</Switch>
        <Switch checked={ false } onChange={ () => {} } disabled>Disabled</Switch>
        <div className="ref-row">
          <label><Checkbox checked={ checkedExample } onChange={ event => setCheckedExample( event.target.checked ) } /> Selected</label>
          <label><Checkbox checked={ uncheckedExample } onChange={ event => setUncheckedExample( event.target.checked ) } /> Unselected</label>
          <label><Radio name="ref-radio" checked={ radio === 'a' } onChange={ () => setRadio( 'a' ) } /> Selected</label>
          <label><Radio name="ref-radio" checked={ radio === 'b' } onChange={ () => setRadio( 'b' ) } /> Unselected</label>
        </div>
      </div>

      <h3>Shared data presentation and status (synthetic)</h3>
      <div className="ref-row" data-reference="status-badges">
        <StatusBadge tone="success">Confirmed</StatusBadge>
        <StatusBadge tone="pending">Pending</StatusBadge>
        <StatusBadge tone="info">Processing</StatusBadge>
        <StatusBadge tone="failed">Failed</StatusBadge>
        <StatusBadge>Unknown</StatusBadge>
        <StatusBadge tone="critical">Critical</StatusBadge>
      </div>
      <WorkspaceMetricGrid ariaLabel="Synthetic data states" metrics={[{label:'Reported amount',value:'0'},{label:'Unavailable amount',value:'—'}]} />
      <h3>Reference artwork and concepts</h3>
      <dl className="ref-files">
        { REFERENCE_SAMPLE_FILES.map( item => <div key={ item.file }><dt>{ item.area }</dt><dd><code>{ item.file }</code></dd></div> ) }
      </dl>
      <style jsx>{`
        .ref-specimens{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-inline-size:0;max-inline-size:100%;margin-bottom:48px;overflow-wrap:anywhere}
        .ref-specimens h2,.ref-specimens h3,.ref-specimens p{margin:0}
        .ref-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;min-inline-size:0;max-inline-size:100%}
        .ref-row label{display:inline-flex;align-items:center;gap:8px;min-inline-size:0;max-inline-size:100%}
        .ref-stack{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;inline-size:100%;max-inline-size:520px;min-inline-size:0}
        .ref-stack :global(.tabs[data-wc-tabs]){min-inline-size:0;max-inline-size:100%;flex-wrap:wrap}
        .ref-stack :global(.tabs[data-wc-tabs] > .tab-btn){min-inline-size:0;flex:1 1 auto;white-space:normal}
        .ref-row :global([data-wc-action]){max-inline-size:100%;min-inline-size:0}
        .ref-icon{display:grid;justify-items:center;gap:6px;font-size:13px;min-inline-size:0}
        .ref-caption{font-size:13px;color:var(--public-muted)}
        .ref-files{display:grid;grid-template-columns:minmax(0,1fr);gap:0;margin:0;font-size:13px;min-inline-size:0}
        .ref-files > div{padding:10px 0;border-bottom:1px solid var(--public-hairline)}
        .ref-files dt{font-weight:600}
        .ref-files dd{margin:4px 0 0;overflow-wrap:anywhere}
        .ref-files code{white-space:normal;overflow-wrap:anywhere}
      `}</style>
    </section>
  );
}
