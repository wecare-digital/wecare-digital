import React, { useState } from 'react';
import Button from '../../ui/Button';
import IconButton from '../../ui/IconButton';
import Tabs from '../../ui/Tabs';
import ContextualFeedback from '../../ui/ContextualFeedback';
import ActionFeedbackNotice from '../../ui/ActionFeedbackNotice';
import { PublicSwitch } from '../../PublicSelectionControls';

const ICON_ACTIONS = [
  { icon: 'refresh', label: 'Refresh' }, { icon: 'add', label: 'Add' }, { icon: 'copy', label: 'Copy' },
  { icon: 'download', label: 'Download' }, { icon: 'edit', label: 'Edit' }, { icon: 'close', label: 'Close' },
] as const;

/** Original reference artwork. Files stay in the repository; this table only lists them. */
export const REFERENCE_SAMPLE_FILES = [
  { file: 'docs/design/foundation/samples/v6-buttons.svg', area: 'V6 buttons (references 1, 3, 4)' },
  { file: 'docs/design/foundation/samples/v6-more-products.svg', area: 'V6 More products navigation' },
  { file: 'docs/design/foundation/samples/v7-action-feedback.svg', area: 'V7 contextual feedback (reference 2)' },
  { file: 'docs/design/foundation/samples/v8-selection-controls.svg', area: 'V8 selection controls (reference 5)' },
  { file: 'docs/design/foundation/samples/v13-account-legal-review.svg', area: 'V13 legal review concept' },
] as const;

/**
 * The five approved reference images, rendered with the real shared components
 * (Button, IconButton, ContextualFeedback, ActionFeedbackNotice, Tabs,
 * PublicSwitch and the shared checkbox and radio CSS). Synthetic, provider-free.
 */
export default function ReferenceSpecimens() {
  const [ tab, setTab ] = useState( 'overview' );
  const [ on, setOn ] = useState( true );
  const [ radio, setRadio ] = useState( 'a' );
  return (
    <section className="ref-specimens" aria-labelledby="ref-specimens-title" data-reference-specimens="">
      <h2 id="ref-specimens-title">Reference specimens</h2>
      <p>Each block below is the live shared component for one approved reference image. Original artwork is listed at the end.</p>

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
        <ContextualFeedback kind="saved" />
        <ContextualFeedback kind="processing" />
        <ContextualFeedback kind="retry" />
        <ContextualFeedback kind="copied" />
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
        <PublicSwitch checked={ on } onChange={ setOn }>Enabled</PublicSwitch>
        <PublicSwitch checked={ false } onChange={ () => {} } disabled>Disabled</PublicSwitch>
        <div className="ref-row">
          <label><input type="checkbox" checked readOnly /> Selected</label>
          <label><input type="checkbox" checked={ false } readOnly /> Unselected</label>
          <label><input type="radio" name="ref-radio" checked={ radio === 'a' } onChange={ () => setRadio( 'a' ) } /> Selected</label>
          <label><input type="radio" name="ref-radio" checked={ radio === 'b' } onChange={ () => setRadio( 'b' ) } /> Unselected</label>
        </div>
      </div>

      <h3>Original artwork (retained)</h3>
      <ul className="ref-files">
        { REFERENCE_SAMPLE_FILES.map( item => <li key={ item.file }>
          <span>{ item.area }</span>
          <code>{ item.file.split( '/' ).map( ( part, i, all ) => <React.Fragment key={ i }>{ part }{ i < all.length - 1 && <>/<wbr /></> }</React.Fragment> ) }</code>
        </li> ) }
      </ul>
      <style jsx>{`
        .ref-specimens{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0;margin-bottom:48px}
        .ref-specimens>*{min-width:0;max-width:100%}
        .ref-specimens h2,.ref-specimens h3,.ref-specimens p{margin:0}
        .ref-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;min-width:0}
        .ref-stack{display:grid;gap:12px;max-width:520px;min-width:0}
        .ref-row label{display:inline-flex;align-items:center;gap:8px;min-block-size:44px}
        .ref-icon{display:grid;justify-items:center;gap:6px;font-size:13px}
        .ref-caption{font-size:13px;color:var(--public-muted)}
        .ref-files{display:grid;gap:0;margin:0;padding:0;list-style:none;font-size:13px;max-width:720px}
        .ref-files li{display:grid;gap:2px;padding:8px 0;border-bottom:1px solid var(--public-hairline);min-width:0}
        .ref-files code{white-space:normal;overflow-wrap:anywhere;color:var(--public-muted)}
      `}</style>
    </section>
  );
}
