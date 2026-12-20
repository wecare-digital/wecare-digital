import React, { useCallback, useState } from 'react';
import FieldFeedbackFrame from '../../ui/FieldFeedback';
import IconButton from '../../ui/IconButton';
import Button from '../../ui/Button';
import Modal from '../../ui/Modal';
import InfoTooltip from '../../ui/InfoTooltip';
import Table from '../../ui/Table';
import PublicSearchDropdown from '../../PublicSearchDropdown';
import { PublicSearchAccessories, PublicSearchLabel } from '../../PublicSearchControls';
import { PublicSegmentedControl } from '../../PublicSelectionControls';
import Switch from '../../ui/Switch';
import { PublicProgressIndicator, PublicProgressSlider } from '../../PublicProgress';
import PublicNotice from '../../public/PublicNotice';
import PublicControlShelf from '../../public/PublicControlShelf';
import BrandBadge from '../../BrandBadge';
import RotatingPill from '../../RotatingPill';
import { homeHeroWords } from '../../../lib/publicHeroRotation';
import { BharatNationalProfile } from '../../public/BharatStateProfile';
import { NanoClimateCompactPill, NanoClimateDataCard, NanoClimateFreshnessStamp, NanoClimateIconAction, NanoClimateUiStyles } from '../../NanoClimateUiPrimitives';
import { formatClimateMeasure } from '../../NanoClimatePresentation';
import { MATERIAL_SYMBOL_PATHS } from '../../NanoClimateLive.helpers';

const MEASUREMENTS = [
  { key: 'temperature', label: 'Temperature', unit: '°C' },
  { key: 'humidity', label: 'Humidity', unit: '%' },
  { key: 'wind', label: 'Wind speed', unit: 'km/h' },
  { key: 'pressure', label: 'Pressure', unit: 'hPa' },
] as const;
const PALETTE = [
  { name: 'Visa · Butter', token: '--public-accent-amber-tint', ink: '--public-brand-green' },
  { name: 'Lilac', token: '--public-accent-purple-tint', ink: '--public-brand-green' },
  { name: 'Mint', token: '--public-accent-green-tint', ink: '--public-brand-green' },
  { name: 'Sky', token: '--public-accent-blue-tint', ink: '--public-brand-green' },
  { name: 'Search', token: '--public-search-field-surface', ink: '--public-brand-green' },
  { name: 'Search focus', token: '--public-search-active-surface', ink: '--public-brand-green' },
  { name: 'Forest', token: '--public-brand-green', ink: '--public-bg' },
  { name: 'Lime', token: '--public-brand-lime', ink: '--public-brand-green' },
  { name: 'Canvas', token: '--public-bg', ink: '--public-brand-green' },
  { name: 'Neutral', token: '--public-control-surface', ink: '--public-brand-green' },
  { name: 'Charcoal', token: '--danger', ink: '--public-bg' },
  { name: 'Weather', token: '--public-weather-surface', ink: '--public-brand-green' },
] as const;

const EQUITYLENS_SAMPLE_TABS = [
  { id: 'overview', contextLabel: 'Workspace', label: 'Overview', description: 'Research summary', keywords: ['dashboard'], icon: 'assignment' },
  { id: 'markets', contextLabel: 'Discover', label: 'Markets', description: 'Market information', keywords: ['indices', 'nifty', 'sensex'], icon: 'inventory_2' },
  { id: 'companies', contextLabel: 'Research', label: 'Companies', description: 'Company profiles', keywords: ['stocks', 'ticker'], icon: 'description' },
  { id: 'sectors', contextLabel: 'Compare', label: 'Sectors', description: 'Industry comparisons', keywords: ['industry'], icon: 'group' },
  { id: 'financials', contextLabel: 'Analyze', label: 'Financials', description: 'Reported results', keywords: ['earnings', 'revenue'], icon: 'assignment' },
  { id: 'screener', contextLabel: 'Discover', label: 'Screener', description: 'Screen public company metrics', keywords: ['filters', 'ratios'], icon: 'inventory_2' },
  { id: 'earnings', contextLabel: 'Review', label: 'Earnings', description: 'Reported earnings and results', keywords: ['calendar', 'quarterly'], icon: 'assignment' },
  { id: 'economy', contextLabel: 'Discover', label: 'Economy', description: 'Economic indicators', keywords: ['GDP', 'inflation'], icon: 'inventory_2' },
  { id: 'reports', contextLabel: 'Review', label: 'Reports', description: 'Research documents', keywords: ['sources', 'methods'], icon: 'description' },
  { id: 'methods', contextLabel: 'Reference', label: 'Methods', description: 'Research methods and disclosures', keywords: ['sources', 'methodology'], icon: 'description' },
].map(item => ({ ...item, tabId: 'ref-v14-tab-' + item.id, panelId: 'ref-v14-panel-' + item.id, icon: <span className="pcs-material" aria-hidden="true">{item.icon}</span> }));

/** Internal, provider-free live specimens. Do not render a second public route,
 * copy the production controls, or connect sample actions to real services. */
export default function PublicDesignReference() {
  const [ query, setQuery ] = useState( '' );
  const [ controlTab, setControlTab ] = useState('overview');
  const [ measurement, setMeasurement ] = useState( 'temperature' );
  const [ mode, setMode ] = useState<'air' | 'weather'>( 'air' );
  const [ enabled, setEnabled ] = useState( false );
  const [ amount, setAmount ] = useState( 64 );
  const [ units, setUnits ] = useState<'metric' | 'imperial'>( 'metric' );
  const [ direction, setDirection ] = useState<'ltr' | 'rtl'>( 'ltr' );
  const [ width, setWidth ] = useState<'auto' | 'phone' | 'tablet'>( 'auto' );
  const [ sampleName, setSampleName ] = useState( '' );
  const [ sampleLastName, setSampleLastName ] = useState( '' );
  const [ sampleEmail, setSampleEmail ] = useState( '' );
  const [ sampleEmailTouched, setSampleEmailTouched ] = useState( false );
  const emailFormatValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test( sampleEmail.trim() );
  const [ sampleNote, setSampleNote ] = useState( '' );
  const [ sampleDialog, setSampleDialog ] = useState( false );
  const [ sampleFile, setSampleFile ] = useState( 0 );
  const closeSampleDialog = useCallback( () => setSampleDialog( false ), [] );
  const [ feedback, setFeedback ] = useState( 'No sample action taken.' );
  const results = MEASUREMENTS.filter( item => item.label.toLowerCase().includes( query.trim().toLowerCase() ) );
  function reset() {
    setQuery( '' ); setMeasurement( 'temperature' ); setMode( 'air' ); setEnabled( false );
    setAmount( 64 ); setUnits( 'metric' ); setDirection( 'ltr' ); setWidth( 'auto' );
    setSampleName( '' ); setSampleLastName( '' ); setSampleEmail( '' ); setSampleEmailTouched( false ); setSampleNote( '' ); setSampleDialog( false ); setSampleFile( value => value + 1 );
    setFeedback( 'No sample action taken.' );
  }
  return (
    <section className="public-reference" data-public-design-scope="" aria-label="Public component gallery">
      <NanoClimateUiStyles />
      <header className="reference-header">
        <h2>Public component gallery</h2>
        <p>Live shared components, CSS tokens and synthetic values. No provider calls, transactions, microphone access or account changes.</p>
        <div className="reference-toolbar">
          <PublicSegmentedControl<'auto' | 'phone' | 'tablet'> label="Preview width" value={ width } onChange={ setWidth } options={ [
            { key: 'auto', label: 'Available width' }, { key: 'phone', label: '390 px' }, { key: 'tablet', label: '768 px' },
          ] } />
          <PublicSegmentedControl<'ltr' | 'rtl'> label="Preview direction" value={ direction } onChange={ setDirection } options={ [
            { key: 'ltr', label: 'LTR' }, { key: 'rtl', label: 'RTL' },
          ] } />
          <NanoClimateCompactPill onClick={ reset }>Reset examples</NanoClimateCompactPill>
        </div>
        <p className="reference-meta">Width presets constrain the preview container; viewport media queries are verified in the browser runner at actual viewport sizes. Use Tab, Enter, Space and arrow keys for keyboard testing.</p>
      </header>
      <div className="reference-canvas" dir={ direction } data-preview-width={ width }>
        <section className="reference-section" aria-labelledby="ref-palette-title">
          <h3 id="ref-palette-title" data-wc-title-accent="">Colors, spacing and geometry</h3>
          <div className="reference-swatches">
            { PALETTE.map( item => <div className="reference-swatch" key={ item.token }>
              <div style={ { background: 'var(' + item.token + ')', color: 'var(' + item.ink + ')' } }>{ item.name }</div>
              <code>{ item.token }</code>
            </div> ) }
          </div>
          <p className="reference-meta">Use the four Visa tones for content grouping. Keep status labels explicit. Assign each card a stable colour when filtering or sorting.</p>
          <div className="reference-geometry">
            { [ [ 'Control', '--public-control-radius' ], [ 'Dropdown', '--public-picker-radius' ], [ 'Card', '--public-card-radius' ], [ 'Feature', '--public-feature-radius' ] ].map( ( [ name, token ] ) => <div key={ token } style={ { borderRadius: 'var(' + token + ')' } }><strong>{ name }</strong><code>{ token }</code></div> ) }
          </div>
          <p className="reference-meta">No red or amber for ordinary interface states. Scientific AQI, UV and weather-risk scales retain their own severity colors. Spacing uses the shared 4px-based scale.</p>
        </section>
        <section className="reference-section" aria-labelledby="ref-type-title">
          <h3 id="ref-type-title">Typography</h3>
          <div className="reference-type">
            <div className="reference-hero">Public hero</div>
            <div className="reference-heading">Section heading</div>
            <div className="reference-card-title">Card heading</div>
            <p>Body text — clear, readable and responsive.</p>
            <p className="reference-support">Supporting information</p>
            <p className="reference-meta">Metadata · Observation time</p>
          </div>
        </section>
        <section className="reference-section" aria-labelledby="ref-actions-title">
          <h3 id="ref-actions-title">Submit Request actions and icon controls</h3>
          <div className="reference-actions">
            <Button variant="primary" className="shop-card-action" data-public-action-kind="primary" onClick={ () => setFeedback( 'Sample action completed.' ) }>Continue (sample)</Button>
            <Button variant="secondary" icon="refresh" onClick={ () => setFeedback( 'Secondary sample action completed.' ) }>Secondary (sample)</Button>
            <NanoClimateCompactPill onClick={ () => setFeedback( 'Climate sample action completed.' ) }>Climate pill (sample)</NanoClimateCompactPill>
            <Button variant="primary" className="shop-card-action" disabled>Disabled action</Button>
            <Button variant="primary" className="shop-card-action" loading>Processing…</Button>
            <Button variant="ghost" icon="close">Cancel (quiet)</Button>
            <Button variant="danger" icon="delete">Delete (sample)</Button>
            <Button size="sm">Compact</Button>
            <Button size="lg">Large</Button>
            <NanoClimateIconAction aria-label="Refresh sample" onClick={ () => setFeedback( 'Sample refreshed.' ) }>
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" /></svg>
            </NanoClimateIconAction>
          </div>
          <p className="reference-meta" role="status">{ feedback }</p>
        </section>
        <section className="reference-section" aria-labelledby="ref-form-title">
          <h3 id="ref-form-title">Submit Request form foundation</h3>
          <p>Integrated V4 tonal labels and circular field accessories. Existing validation and provider states remain authoritative.</p>
          <div className="reference-form">
            <div className="reference-name-pair">
              <div className="public-outlined-field" data-public-integrated-field="">
                <label htmlFor="reference-name">First name</label>
                <input id="reference-name" placeholder="First name" data-public-neutral-placeholder="" data-public-form-field="" type="text" autoComplete="off" value={ sampleName } onChange={ e => setSampleName( e.currentTarget.value ) } />
              </div>
              <div className="public-outlined-field" data-public-integrated-field="">
                <label htmlFor="reference-last-name">Last name</label>
                <input id="reference-last-name" placeholder="Last name" data-public-neutral-placeholder="" data-public-form-field="" type="text" autoComplete="off" value={ sampleLastName } onChange={ e => setSampleLastName( e.currentTarget.value ) } />
              </div>
            </div>
            <div className="public-outlined-field" data-public-integrated-field="">
              <label htmlFor="reference-note">Sample note</label>
              <textarea id="reference-note" placeholder="Note" data-public-neutral-placeholder="" data-public-form-field="" maxLength={ 300 } aria-describedby="reference-note-count" value={ sampleNote } onChange={ e => setSampleNote( e.currentTarget.value ) } />
            </div>
            <FieldFeedbackFrame state={ sampleEmailTouched && sampleEmail ? emailFormatValid ? 'valid' : 'invalid' : undefined } message={ sampleEmailTouched && sampleEmail && !emailFormatValid ? 'Enter a valid email address.' : undefined } label={ emailFormatValid ? 'Email format valid' : undefined } id="reference-email-error">
              <div className="public-outlined-field" data-public-integrated-field="">
                <label htmlFor="reference-email">Sample email</label>
                <input id="reference-email" placeholder="Email" data-public-neutral-placeholder="" data-public-form-field="" type="email" autoComplete="off" value={ sampleEmail } aria-invalid={ sampleEmailTouched && !!sampleEmail && !emailFormatValid } aria-describedby={ sampleEmailTouched && sampleEmail && !emailFormatValid ? 'reference-email-error' : undefined } onChange={ e => { setSampleEmail( e.currentTarget.value ); setSampleEmailTouched( false ); } } onBlur={ () => setSampleEmailTouched( true ) } />
              </div>
            </FieldFeedbackFrame>
            <p className="reference-meta reference-count" id="reference-note-count"><bdi dir="ltr">{ sampleNote.length } / 300</bdi></p>
            <Button variant="secondary" glyph={ false } disabled={ !sampleName.trim() || !sampleNote.trim() } onClick={ () => setFeedback( 'Sample form completed.' ) }>Submit sample</Button>
          </div>
        </section>
        <section className="reference-section" aria-labelledby="ref-shared-title">
          <h3 id="ref-shared-title">Shared icons, overlays, disclosures and files</h3>
          <div className="reference-actions">
            <IconButton appearance="public" icon="refresh" ariaLabel="Refresh public example" onClick={ () => setFeedback( 'Public icon action completed.' ) } />
            <IconButton appearance="public" variant="ghost" icon="settings" ariaLabel="Disabled public settings" disabled />
            <IconButton appearance="public" variant="danger" icon="delete" ariaLabel="Delete public example" />
            <IconButton appearance="public" icon="copy" ariaLabel="Copy public example" />
            <IconButton appearance="public" icon="refresh" ariaLabel="Refreshing public example" loading />
            <InfoTooltip appearance="public" label="About this sample" content="This is a local sample. No request is sent." />
            <Button variant="secondary" glyph={ false } onClick={ () => setSampleDialog( true ) }>Open sample dialog</Button>
          </div>
          <Modal appearance="public" isOpen={ sampleDialog } onClose={ closeSampleDialog } title="Sample dialog"
            footer={ <Button variant="secondary" glyph={ false } onClick={ closeSampleDialog }>Done</Button> }>
            <p>Shared dialog, keyboard focus and scroll lock. This is not a real customer request.</p>
          </Modal>
          <details>
            <summary data-public-action="" data-public-disclosure="action" data-public-disclosure-chevron="">Sample details</summary>
            <p className="reference-meta">Native disclosure with no request or external service.</p>
          </details>
          <div className="reference-form">
            <div className="public-outlined-field" data-public-integrated-field="">
              <label htmlFor="reference-file">Sample file (local only)</label>
              <input key={ sampleFile } id="reference-file" type="file" accept=".txt" data-public-file-field="" />
            </div>
            <p className="reference-meta">Selection stays in this browser. This specimen never reads or uploads file contents.</p>
          </div>
          <Table appearance="public" ariaLabel="Synthetic request summary" keyField="id"
            columns={ [{ key: 'name', header: 'Request' }, { key: 'status', header: 'Status' }] }
            data={ [{ id: '1', name: 'Sample document', status: 'Received' }, { id: '2', name: 'Sample review', status: 'Pending' }] } />
        </section>
        <section className="reference-section" aria-labelledby="ref-search-title">
          <h3 id="ref-search-title">Search and dropdowns</h3>
          <div className="reference-search" data-public-search-field="standard">
              <PublicSearchLabel>{ 'Search sample measurements' }</PublicSearchLabel>
            <input id="reference-search" type="search" aria-label="Search sample measurements" autoComplete="off" placeholder="Search measurements" value={ query } onChange={ e => setQuery( e.currentTarget.value ) } onKeyDown={ e => { if ( e.key === 'Escape' && !e.nativeEvent.isComposing ) setQuery( '' ); } } />
            <PublicSearchAccessories query={ query } onClear={ () => setQuery( '' ) } previewVoice />
          </div>
          <p className="reference-meta" role="status" data-reference-search-results="">{ results.length } { results.length === 1 ? 'result' : 'results' }</p>
          <p className="reference-meta">The microphone specimen is disabled intentionally; no speech service can start in this gallery.</p>
          <PublicSearchDropdown previewVoice label="Measurement" options={ MEASUREMENTS } value={ measurement } onChange={ setMeasurement } />
        </section>
        <section className="reference-section" aria-labelledby="ref-selection-title">
          <h3 id="ref-selection-title">Selections and switches</h3>
          <PublicSegmentedControl<'air' | 'weather' | 'forecast'> label="Climate mode" value={ mode } onChange={ next => { if ( next !== 'forecast' ) setMode( next ); } } options={ [
            { key: 'air', label: 'Air' }, { key: 'weather', label: 'Weather' }, { key: 'forecast', label: 'Forecast (disabled)', disabled: true },
          ] } />
          <Switch checked={ enabled } onChange={ setEnabled }>Heatmap (sample)</Switch>
          <Switch checked={ false } onChange={ () => {} } disabled>Disabled switch</Switch>
        </section>
        <section className="reference-section" aria-labelledby="ref-v14-title">
          <h3 id="ref-v14-title">V14 Unified Contextual Control Shelf</h3>
          <p>EquityLens concept. Search and tab selection use real shared controls; no market data or provider calls.</p>
          <PublicControlShelf previewVoice items={EQUITYLENS_SAMPLE_TABS} activeTab={controlTab} onChange={setControlTab} searchLabel="Search research tools" placeholder="Find a feature" ariaLabel="Research tools" />
          {EQUITYLENS_SAMPLE_TABS.map(item => <div key={item.id} id={item.panelId} role="tabpanel" aria-labelledby={item.tabId} hidden={controlTab !== item.id}>{item.description}. Sample content only.</div>)}
        </section>

        <section className="reference-section" aria-labelledby="ref-brand-eyebrow-title">
          <h3 id="ref-brand-eyebrow-title">Unified eyebrow and hero identity</h3>
          <p>Existing BrandMark, dual-tone publisher attribution, finite entrance and Home&apos;s four-slot rotation.</p>
          <div><BrandBadge label="Geography by WECARE.DIGITAL" publisher /></div>
          <div><BrandBadge label="Jan Suvidha by WECARE.DIGITAL" publisher /></div>
          <div><BrandBadge label="Customer account" publisher /></div>
          <div><strong>Explore Bharat’s</strong><div><RotatingPill words={homeHeroWords(['Regions','Districts','Communities','Governance'])}/></div></div>
        </section>
        <section className="reference-section" aria-labelledby="ref-v15-title">
          <h3 id="ref-v15-title">V15 — Shared public data results</h3>
          <p>Historical Census reference data; no live data request.</p>
          <BharatNationalProfile/>
        </section>
        <section className="reference-section" aria-labelledby="ref-progress-title">
          <h3 id="ref-progress-title">Progress and sliders</h3>
          <p>Transactional form perimeter (synthetic examples). The thin border remains at rest; only pending work gets a moving accent. Field focus stays independent. Articles, search, navigation and read-only content do not use this frame.</p>
          <div className="reference-task-frames">
            <div data-public-task-frame="idle"><strong>Ready</strong><p className="reference-meta">Section ready for input.</p></div>
            <div data-public-task-frame="checking"><strong>Checking</strong><p className="reference-meta">Pending sample operation; no provider request.</p></div>
          </div>
          <div className="reference-progress"><span>Humidity</span><strong>64%</strong></div>
          <PublicProgressIndicator value={ 64 } label="Sample humidity" valueText="64 percent" />
          <div className="reference-progress"><span>Interactive opacity</span><strong>{ amount }%</strong></div>
          <PublicProgressSlider value={ amount } onChange={ setAmount } aria-label="Sample opacity" valueText={ amount + ' percent' } />
          <PublicProgressSlider value={ 25 } onChange={ () => {} } disabled aria-label="Disabled opacity" valueText="25 percent" />
          <p className="reference-meta">Read-only indicators have no handle; native range inputs retain keyboard access. Approved 8px track and 4px gap.</p>
        </section>
        <section className="reference-section" aria-labelledby="ref-data-title">
          <h3 id="ref-data-title">Data cards and measurements</h3>
          <PublicSegmentedControl<'metric' | 'imperial'> label="Sample measurement units" value={ units } onChange={ setUnits } options={ [
            { key: 'metric', label: 'Metric' }, { key: 'imperial', label: 'Imperial' },
          ] } />
          <div className="reference-weather">
            <span>Current weather (synthetic)</span>
            <strong className="reference-reading">{ formatClimateMeasure( 24.6, '°C', units ) }</strong>
            <NanoClimateFreshnessStamp iconPath={ MATERIAL_SYMBOL_PATHS.schedule } text="Updated 2 minutes ago (sample)" />
          </div>
          <div className="reference-data">
            <NanoClimateDataCard aria-pressed={ measurement === 'humidity' } className={ measurement === 'humidity' ? 'is-active' : '' } onClick={ () => setMeasurement( 'humidity' ) }><span>Humidity</span><strong>{ formatClimateMeasure( 64, '%', units ) }</strong></NanoClimateDataCard>
            <NanoClimateDataCard aria-pressed={ measurement === 'wind' } className={ measurement === 'wind' ? 'is-active' : '' } onClick={ () => setMeasurement( 'wind' ) }><span>Wind speed</span><strong>{ formatClimateMeasure( 12.8, 'km/h', units ) }</strong></NanoClimateDataCard>
            <div className="reference-missing"><span>Visibility unavailable</span><strong>{ formatClimateMeasure( undefined, 'km', units ) }</strong></div>
          </div>
          <NanoClimateFreshnessStamp className="is-stale" iconPath={ MATERIAL_SYMBOL_PATHS.schedule } text="Older reading · Sample only" />
        </section>
        <section className="reference-section" aria-labelledby="ref-states-title">
          <h3 id="ref-states-title">Status and recovery</h3>
          <PublicNotice message="Sample action successful." mode="inline" tone="success" flush />
          <PublicNotice message="Delayed · Showing last available sample." mode="inline" tone="info" flush />
          <PublicNotice message="Unavailable · Sample reading could not be retrieved." mode="inline" tone="error" flush />
          <div data-public-state="loading" data-public-state-density="compact" role="status"><div className="reference-skeleton" aria-hidden="true" />Loading sample readings…</div>
          <div data-public-state="empty" data-public-state-density="compact" role="status">No matching sample results.</div>
          <div data-public-state="error" data-public-state-density="compact" role="status">Sample request failed. <Button variant="secondary" glyph={ false } onClick={ () => setFeedback( 'Sample retry completed.' ) }>Try again (sample)</Button></div>
        </section>
      </div>
      <style jsx>{`
        .public-reference{min-width:0;color:var(--public-body);font-family:var(--font-sans);font-size:var(--public-supporting-size);overflow-wrap:anywhere}
        .reference-header{display:grid;gap:var(--space-3);margin:0 0 var(--space-6)}
        .reference-header h2,.reference-section h3{margin:0;color:var(--public-heading);font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading)}
        .reference-header p,.reference-section p{margin:0}
        .reference-toolbar,.reference-actions{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-3);min-width:0}
        .reference-canvas{box-sizing:border-box;display:grid;gap:var(--space-6);max-width:100%;margin-inline:auto;min-width:0}
        .reference-canvas[data-preview-width=phone]{width:390px}.reference-canvas[data-preview-width=tablet]{width:768px}
        .reference-section{min-width:0;display:grid;gap:var(--space-4);padding:var(--public-card-padding);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);background:var(--public-bg);box-shadow:none}
        .reference-swatches,.reference-geometry,.reference-data{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:var(--space-3);min-width:0}
        .reference-swatch,.reference-geometry>div{min-width:0;display:grid;gap:var(--space-2);border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);overflow:hidden;padding:var(--space-2)}
        .reference-swatch>div{display:grid;place-items:center;padding:var(--space-3);min-height:64px;border:1px solid var(--public-card-hairline);border-radius:var(--public-control-radius);font-weight:600}
        .reference-section code{font-size:var(--public-meta-size);overflow-wrap:anywhere;color:var(--public-muted)}
        .reference-geometry>div,.reference-type,.reference-missing{padding:var(--space-4);background:var(--public-card-surface)}
        .reference-type{display:grid;gap:var(--space-3);border-radius:var(--public-card-radius)}
        .reference-hero{font-size:var(--public-hero-size);font-weight:var(--public-hero-weight);line-height:var(--public-hero-leading);letter-spacing:var(--public-hero-tracking)}
        .reference-heading{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading)}
        .reference-card-title{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading)}
        .reference-type p{font-size:var(--public-body-size);line-height:var(--public-body-leading)}
        .reference-type p.reference-support{font-size:var(--public-supporting-size)}
        .reference-meta,.reference-type p.reference-meta{font-size:var(--public-meta-size);line-height:1.4;color:var(--public-muted)}
        .reference-form{display:grid;gap:var(--space-3);max-width:var(--public-copy-max);min-width:0}
        .reference-name-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:var(--space-3);min-width:0}
        .reference-form label{font-size:var(--public-supporting-size);font-weight:600}
        .reference-count{text-align:end;font-variant-numeric:tabular-nums}
        .reference-task-frames{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:var(--space-6);padding:var(--space-2);min-width:0}
        .reference-task-frames>div{min-width:0;display:grid;gap:var(--space-3);padding:var(--public-task-frame-padding)}
        .reference-progress{display:flex;justify-content:space-between;align-items:baseline;gap:var(--space-2);flex-wrap:wrap}
        .reference-progress strong,.reference-reading,.reference-missing strong{font-variant-numeric:tabular-nums}
        .reference-weather,.reference-missing{min-width:0;display:grid;gap:var(--space-2);border-radius:var(--public-card-radius);padding:var(--public-card-padding-mobile)}
        .reference-weather{background:var(--public-weather-surface)}
        .reference-reading{font-size:var(--public-reading-size);line-height:1.12;color:var(--public-heading)}
        .reference-missing strong{font-size:var(--public-measure-size)}
        .reference-data :global(.vl-ui-data-card){width:100%;min-width:0;max-width:100%;box-sizing:border-box}
        .reference-skeleton{height:8px;width:min(100%,160px);margin-bottom:var(--space-2);border-radius:var(--public-control-radius);background:var(--public-skeleton-surface)}
        @media(max-width:767px){.reference-section{padding:var(--public-card-padding-mobile)}.reference-hero{font-size:var(--public-mobile-hero-size)}.reference-heading{font-size:var(--public-mobile-section-size)}}
        @media(max-width:340px){.reference-section{padding:var(--public-card-padding-reflow)}}
        @media(forced-colors:active){.reference-section,.reference-swatch,.reference-geometry>div,.reference-weather,.reference-missing{border:1px solid CanvasText}.reference-skeleton{background:GrayText}}
      `}</style>
    </section>
  );
}
