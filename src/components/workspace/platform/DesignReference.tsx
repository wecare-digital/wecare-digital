/**
 * Design Reference — WECARE.DIGITAL
 * Public component gallery and the existing complete Workspace design reference.
 * Canonical URL: /ws/design-reference
 * 
 * Shows EVERYTHING: colors, typography, spacing, buttons, inputs, cards,
 * tables, tabs, badges, toasts, empty states, loading, modals, icons,
 * responsive, accessibility, motion, page templates, shadows, and real screenshots.
 */

import React, { useState } from 'react';
import PublicDesignReference from './PublicDesignReference';
import ReferenceSpecimens from './ReferenceSpecimens';
import Table from '../../ui/Table';
import Button from '../../ui/Button';
import Tabs from '../../ui/Tabs';
import Modal from '../../ui/Modal';
import { FieldGlyph } from '../../ui/FieldFeedback';
import Switch from '../../ui/Switch';
import ActionFeedbackNotice from '../../ui/ActionFeedbackNotice';
import IconButton from '../../ui/IconButton';
import FieldFeedbackFrame from '../../ui/FieldFeedback';
import Select from '../../ui/Select';
import DateField from '../../ui/DateField';
import TimeField from '../../ui/TimeField';
import ColorField from '../../ui/ColorField';
import Pagination from '../../ui/Pagination';
import WorkspaceMetricGrid from '../../ui/WorkspaceMetricGrid';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import { C, status as STATUS, colors, space, radius, fontSize } from '../../../lib/design-tokens';
import Radio from '../../ui/Radio';
import Checkbox from '../../ui/Checkbox';
import WorkspaceSearchField from '../../ui/WorkspaceSearchField';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }

// Design tokens come from the shared source of truth: src/lib/design-tokens.ts
// (which mirrors src/styles/tokens.css). Do NOT hardcode hex values here.

const DesignReferencePage: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
    const [ previewWidth, setPreviewWidth ] = useState( 390 );
    const [ previewCount, setPreviewCount ] = useState( 0 );
    const [ examplePage, setExamplePage ] = useState( 1 );
    const [ exampleSelection, setExampleSelection ] = useState<Set<string>>( new Set() );
    const [ microPage, setMicroPage ] = useState( 1 );
    const [ sampleChannel, setSampleChannel ] = useState( 'whatsapp' );
    const [ sampleTab, setSampleTab ] = useState('overview');
    const [ sampleSubTab, setSampleSubTab ] = useState('all');
    const [ sampleSwitch, setSampleSwitch ] = useState(true);
    const [ sampleMicroSwitch, setSampleMicroSwitch ] = useState(true);
    const [ sampleModal, setSampleModal ] = useState(false);
    const [ sampleDate, setSampleDate ] = useState( '' );
    const [ sampleTime, setSampleTime ] = useState( '09:00' );
    const [ sampleColor, setSampleColor ] = useState<string>( C.lime );
    const [ sampleWorkspaceSearch, setSampleWorkspaceSearch ] = useState( '' );
    const [ sampleContactSearch, setSampleContactSearch ] = useState( '' );
    const [ sampleFocusSearch, setSampleFocusSearch ] = useState( '' );
    // Clearly synthetic examples: never query or act on staff/customer records.
    const exampleRows = [
        { id: 'SAMPLE-01', name: 'Example A', status: 'Recorded', amount: '₹12,345.00' },
        { id: 'SAMPLE-02', name: 'Example B', status: 'Pending', amount: '₹950.00' },
        { id: 'SAMPLE-03', name: 'Example C', status: 'Recorded', amount: '₹1,000.00' },
        { id: 'SAMPLE-04', name: 'Example D', status: 'Unavailable', amount: '—' },
    ].slice( ( examplePage - 1 ) * 2, examplePage * 2 );
    const toggleExample = ( id: string ) => setExampleSelection( old => {
        const next = new Set( old ); if ( next.has( id ) ) next.delete( id ); else next.add( id ); return next;
    } );
    const selectExamplePage = ( checked: boolean ) => setExampleSelection( old => {
        const next = new Set( old ); for ( const row of exampleRows ) { if ( checked ) next.add( row.id ); else next.delete( row.id ); } return next;
    } );
    const body = (
            <div className="inner-page" style={ { padding: 0, overflow: 'auto', background: '#fff' } }>
                <div style={ { width: '100%', minWidth: 0, maxWidth: 1400, boxSizing: 'border-box', margin: '0 auto', padding: '32px clamp(12px, 4vw, 24px)' } }>

                    {/* ═══════════════════════════════════════════════════════════════
              HEADER
          ═══════════════════════════════════════════════════════════════ */}
                    <div style={ { marginBottom: 48, borderBottom: `3px solid ${C.lime}`, paddingBottom: 24 } }>
                        <h1 style={ { fontSize: 34, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>
                            Design Reference — WECARE.DIGITAL
                        </h1>
                        <p style={ { fontSize: 15, color: C.text2, margin: 0 } }>
                            Public website and Workspace component reference. The public gallery renders the shared production controls with synthetic data.
                        </p>
                        <div style={ { marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' } }>
                            <span style={ { padding: '4px 12px', borderRadius: 20, background: C.lime, color: C.primary, fontSize: 12, fontWeight: 600 } }>v4.1</span>
                            <span style={ { padding: '4px 12px', borderRadius: 20, background: C.bg2, color: C.text2, fontSize: 12, fontWeight: 500 } }>39 Workspace sections</span>
                            <span style={ { padding: '4px 12px', borderRadius: 20, background: C.bg2, color: C.text2, fontSize: 12, fontWeight: 500 } }>WCAG 2.1 AA target</span>
                            <span style={ { padding: '4px 12px', borderRadius: 20, background: C.bg2, color: C.text2, fontSize: 12, fontWeight: 500 } }>Mobile-First</span>
                            <span style={ { padding: '4px 12px', borderRadius: 20, background: C.bg2, color: C.text2, fontSize: 12, fontWeight: 500 } }>Single Source of Truth</span>
                        </div>
                        <div style={ { marginTop: 16, background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13, color: '#374151' } }>
                            <strong>Tokens come from one place.</strong> CSS uses <code style={ { background: '#e5e7eb', padding: '1px 4px', borderRadius: 3 } }>var(--token)</code> from <code style={ { background: '#e5e7eb', padding: '1px 4px', borderRadius: 3 } }>src/styles/tokens.css</code>. TS/TSX imports from <code style={ { background: '#e5e7eb', padding: '1px 4px', borderRadius: 3 } }>src/lib/design-tokens.ts</code> — never hardcode hex.
                        </div>
                    </div>

                    <nav aria-label="Design reference sections" style={ { marginBottom: 32, display: 'flex', gap: 16, flexWrap: 'wrap' } }>
                        <a href="#master-design-audit">Shared design audit</a>
                        <a href="#master-reference-specimens">Reference specimens</a>
                        <a href="#master-public-components">Public components</a>
                        <a href="#master-workspace-catalog">Workspace catalog</a>
                    </nav>
                    <section id="master-design-audit" aria-labelledby="master-design-audit-title" style={ { minWidth: 0, scrollMarginBlockStart: 112, marginBottom: space[12], padding: space[4], border: `1px solid ${C.border}`, borderRadius: radius.btn, background: C.white, color: C.text, overflowWrap: 'anywhere' } }>
                        <h2 id="master-design-audit-title" style={ { margin: 0, fontSize: fontSize.h2, color: C.primary } }>Shared design audit</h2>
                        <h3>Public and staff interaction preview</h3>
                        <p>Use Tab to inspect focus and Space or Enter to activate the sample. Only the local count changes. Width controls constrain the panel inside this viewport.</p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
                            {[280, 390, 768, 1280].map(width => (
                                <Button key={width} aria-pressed={width === previewWidth} variant={width === previewWidth ? 'primary' : 'secondary'}
                                    onClick={() => setPreviewWidth(width)}>{width} px</Button>
                            ))}
                        </div>
                        <div style={{ width: previewWidth, maxWidth: '100%', boxSizing: 'border-box', padding: space[3],
                            border: `1px solid ${C.border}`, borderRadius: radius.btn, marginBlock: space[3] }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
                                <Button onClick={() => setPreviewCount(n => n + 1)}>Try action</Button>
                                <Button disabled>Unavailable</Button>
                                <Button loading>Processing</Button>
                            </div>
                            <p role="status">Selected width {previewWidth} px · Activations {previewCount}</p>
                        </div>
                        <p style={ { color: C.text2, marginBlock: space[3] } }>19 December 2026 · Source review. Recommendations are not approved rollout or deployed acceptance. Keep the existing Home forest/lime identity, dense Workspace roles and owner-approved exceptions.</p>
                        <h3 style={ { fontSize: fontSize.h3, marginBlock: space[3] } }>Priority improvements</h3>
                        <ol style={ { paddingInlineStart: space[5], display: 'grid', gap: space[3] } }>
                            <li><strong>High — Tokens and reference accuracy.</strong> The legacy Workspace palette displayed black ink and old grey fills despite the canonical forest and lime tokens. The palette below now reads generated tokens. Migrate remaining hardcoded presentation role values incrementally; keep intentional data severity colors.</li>
                            <li><strong>High — Shared actions and feedback.</strong> Reuse V6 Button, IconButton and ActionLink, V7 contextual result feedback and confirmed outcomes. Retain the documented 48px Stay connected dock exception and specialist native controls.</li>
                            <li><strong>High — Share design.</strong> Keep the global PublicShare dock and canonical public URLs with allowlisted public tab IDs. Offer a readable, selectable clean link when Clipboard is unavailable or denied; distinguish native-share cancellation from a genuine failure, and restore focus on dismissal. Review explicit URL overrides for the same public-only policy. Preserve the WhatsApp picker and square summary preview.</li>
                            <li><strong>High — Keyboard and responsive behavior.</strong> Check 280, 320, 390, 768 and 1280px, narrow embedded panes, 200% zoom, RTL, long translations, reduced motion and forced colors. Verify focus order, Escape, overlay clamping and touch targets rather than shrinking controls.</li>
                            <li><strong>Medium — Forms, containers and density.</strong> Reuse V4/V5 integrated labels and search, V8 selections, the shared task frame and existing public/Workspace size roles. Preserve specialist editors, consent, validation and truthful pending states.</li>
                            <li><strong>Medium — Overlays and data.</strong> Reconcile remaining legacy overlay bands and card/status consumers. Reuse V9 dialogs, V10 Table/Pagination and V15 data regions; keep partial, stale and unavailable distinct from genuine empty results.</li>
                        </ol>
                        <h3 style={ { fontSize: fontSize.h3, marginBlock: space[3] } }>WS migration acceptance</h3>
                        <ul style={ { paddingInlineStart: space[5], display: 'grid', gap: space[2] } }>
                            <li>Canonical target: /ws/design-reference. Keep legacy workflows available until each replacement has verified functional, role and deep-link parity.</li>
                            <li>Resolve staff access before mounting WS content; Partner remains on the tenant-scoped account path. Server authorization remains mandatory.</li>
                            <li>Use the existing token source and actual production primitives. Compare layout, data states, focus and interaction behavior in both design scopes, including narrow and forced-color views.</li>
                            <li>Record exact-revision source, browser and authenticated acceptance separately. Do not treat static specimens as live provider or workflow verification.</li>
                        </ul>
                        <h3 style={ { fontSize: fontSize.h3, marginBlock: space[3] } }>Share acceptance checklist</h3>
                        <ul style={ { paddingInlineStart: space[5], display: 'grid', gap: space[2] } }>
                            <li>Keep the approved three circular Contribute, Subscribe and Share actions, with 48px targets and real accessible names.</li>
                            <li>Share only the public canonical URL and validated mode/tool/tab/state where supported; discard unrelated query values and fragments. Never expose customer or staff data.</li>
                            <li>Test WhatsApp handoff, successful and denied copy, unavailable Clipboard, native-share support, user cancellation and actual failure; show one truthful contextual result with recovery.</li>
                            <li>Check menu anchors, logical direction, focus restoration, long labels and reflow; no provider calls or sharing actions from this reference.</li>
                        </ul>
                        <p style={ { color: C.text2, marginBlock: space[3] } }>Verification: this audit records source findings, not live browser, assistive technology or production results. Run the existing public design reference QA and exact-release checks before marking a rollout complete.</p>
                    </section>
                    <section aria-labelledby="ws-inbox-colors" style={{ marginBlockEnd: 32, color: 'var(--text)' }}>
                        <h2 id="ws-inbox-colors">Inbox and message editors</h2>
                        <p>Incoming messages use white; sent messages use the shared secondary lime fill. Forest-green text and readable timestamps remain visible; direction is also conveyed by alignment. Send controls use lime. The full editor uses the existing WhatsApp provider workflows for Admin and Operator only.</p>
                        <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
                            <div style={{ justifySelf: 'start', padding: 12, border: '1px solid var(--border)', borderRadius: 14, background: 'var(--surface)' }}>Can you share an update?<div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Received · 10:00</div></div>
                            <div style={{ justifySelf: 'end', padding: 12, border: '1px solid var(--border)', borderRadius: 14, background: 'var(--public-action-secondary-fill)' }}>Your request is being reviewed.<div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Sent · 10:01</div></div>
                        </div>
                        <p>Provider-free example. Verify authenticated editor states and narrow-screen behavior before retiring the legacy route.</p>
                    </section>
                    <div id="master-reference-specimens" style={ { minWidth: 0, maxWidth: '100%', scrollMarginBlockStart: '112px' } }><ReferenceSpecimens /></div>
                    <div id="master-public-components" style={ { marginBottom: 56 } }><PublicDesignReference /></div>
                    <div id="master-workspace-catalog">

                    {/* ═══════════════════════════════════════════════════════════════
              1. COLOR PALETTE
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>1. Color Palette</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Light surfaces only: white or tonal lime; forest green for text, icons and focus, not filled surfaces. Values are read from generated design tokens.</p>

                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 150px), 1fr))', gap: 12 } }>
                            { [
                                { name: 'Primary', hex: colors.primary, fg: colors.text },
                                { name: 'Primary Hover', hex: colors.primaryHover, fg: colors.text },
                                { name: 'Lime', hex: colors.lime, fg: colors.primary },
                                { name: 'Lime Hover', hex: colors.limeHover, fg: colors.primary },
                                { name: 'White', hex: colors.white, fg: colors.primary },
                                { name: 'BG Secondary', hex: colors.bgSecondary, fg: colors.primary },
                                { name: 'BG Hover', hex: colors.bgHover, fg: colors.primary },
                                { name: 'Text Primary', hex: colors.text, fg: colors.text },
                                { name: 'Text Secondary', hex: colors.textSecondary, fg: colors.text },
                                { name: 'Text Muted', hex: colors.textMuted, fg: colors.text },
                                { name: 'Border', hex: colors.border, fg: colors.primary },
                                { name: 'Border Dark', hex: colors.borderDark, fg: colors.primary },
                                { name: 'Danger', hex: colors.danger, fg: colors.text },
                                { name: 'Danger Light', hex: colors.dangerLight, fg: colors.danger },
                            ].map( ( c, i ) => (
                                <div key={ i } style={ { textAlign: 'center' } }>
                                    <div style={ { width: '100%', height: 72, borderRadius: radius.lg, background: ['Primary', 'Primary Hover', 'Text Primary', 'Text Secondary', 'Text Muted', 'Danger'].includes(c.name) ? colors.white : c.hex, display: 'flex', alignItems: 'center', justifyContent: 'center', color: ['Primary', 'Primary Hover', 'Text Primary', 'Text Secondary', 'Text Muted', 'Danger'].includes(c.name) ? c.hex : c.fg, fontSize: 11, fontWeight: 600, border: `1px solid ${C.border}` } }>{ c.hex }</div>
                                    <div style={ { marginTop: 6, fontSize: 12, fontWeight: 600, color: C.primary } }>{ c.name }</div>
                                </div>
                            ) ) }
                        </div>

                        <div style={ { marginTop: 16, background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13, color: C.danger } }>
                            <strong>Rules:</strong> Forest ink for text, icons and focus; lime or soft lime for active controls. White and soft lime for backgrounds. Danger only for errors/destructive. Use CSS variables from <code style={ { background: C.border, padding: '1px 4px', borderRadius: 3 } }>tokens.css</code>.
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              2. TYPOGRAPHY
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>2. Typography</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Font: Inter. System fallback stack. Clean hierarchy.</p>

                        <div style={ { border: `2px solid ${C.lime}`, borderRadius: 16, overflow: 'hidden' } }>
                            <Table<any> ariaLabel="Typography scale" keyField="el" data={ [
                                        { el: 'Page Title (h1)', size: '28px', weight: '700', preview: 'Dashboard Overview' },
                                        { el: 'Section Title (h2)', size: '20px', weight: '600', preview: 'Recent Activity' },
                                        { el: 'Card Title (h3)', size: '16px', weight: '600', preview: 'WhatsApp Messages' },
                                        { el: 'Body Text', size: '14px', weight: '400', preview: 'The quick brown fox jumps over the lazy dog.' },
                                        { el: 'Button Label', size: '14px', weight: '500', preview: 'Send Message' },
                                        { el: 'Table Cell', size: '13px', weight: '400', preview: '+91 98765 43210' },
                                        { el: 'Caption / Label', size: '12px', weight: '600', preview: 'TOTAL MESSAGES' },
                                        { el: 'Monospace', size: '12px', weight: '400', preview: 'arn:aws:lambda:ap-south-1:*' },
                                    ] } columns={ [
                                        { key: 'el', header: 'Element', render: ( t: any ) => <span style={ { fontWeight: 500 } }>{ t.el }</span> },
                                        { key: 'size', header: 'Size', render: ( t: any ) => <code style={ { background: '#f9fafb', padding: '2px 6px', borderRadius: 4, fontSize: 11 } }>{ t.size }</code> },
                                        { key: 'weight', header: 'Weight' },
                                        { key: 'preview', header: 'Preview', render: ( t: any ) => <span style={ { fontSize: t.size, fontWeight: parseInt( t.weight ), fontFamily: t.el.includes( 'Mono' ) ? 'monospace' : 'inherit' } }>{ t.preview }</span> },
                                    ] } />
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              3. SPACING & LAYOUT
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>3. Spacing & Layout</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 } }>
                            <div>
                                <h3 style={ { fontSize: 16, fontWeight: 600, marginBottom: 12 } }>Spacing Scale</h3>
                                { [ 4, 8, 12, 16, 20, 24, 32, 40, 48 ].map( ( v, i ) => (
                                    <div key={ i } style={ { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 } }>
                                        <code style={ { fontSize: 11, background: '#f9fafb', padding: '2px 6px', borderRadius: 4, width: 80, display: 'inline-block' } }>--space-{ [ 1, 2, 3, 4, 5, 6, 8, 10, 12 ][ i ] }</code>
                                        <div style={ { width: v, height: 14, background: C.lime, borderRadius: 3, border: `1px solid ${C.primary}` } } />
                                        <span style={ { fontSize: 11, color: C.text2 } }>{ v }px</span>
                                    </div>
                                ) ) }
                            </div>
                            <div>
                                <h3 style={ { fontSize: 16, fontWeight: 600, marginBottom: 12 } }>Border Radius</h3>
                                <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 } }>
                                    { [
                                        { r: 6, label: 'sm (6px)' },
                                        { r: 8, label: 'md (8px)' },
                                        { r: 13, label: 'btn (13px)' },
                                        { r: 12, label: 'lg (12px)' },
                                        { r: 16, label: '2xl (16px)' },
                                        { r: 9999, label: 'full' },
                                    ].map( ( b, i ) => (
                                        <div key={ i } style={ { textAlign: 'center' } }>
                                            <div style={ { width: 56, height: 56, borderRadius: b.r, border: `2px solid ${C.primary}`, background: C.bg2, margin: '0 auto 6px' } } />
                                            <div style={ { fontSize: 11, color: C.text2 } }>{ b.label }</div>
                                        </div>
                                    ) ) }
                                </div>
                                <h3 style={ { fontSize: 16, fontWeight: 600, margin: '24px 0 12px' } }>Layout Dimensions</h3>
                                <div style={ { fontSize: 13, lineHeight: 2 } }>
                                    <div>Max content: <strong>1400px</strong></div>
                                    <div>Sidebar: <strong>240px</strong></div>
                                    <div>Header: <strong>56px</strong></div>
                                    <div>Page padding: <strong>24px</strong></div>
                                    <div>Card padding: <strong>16-20px</strong></div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              4. BUTTONS — ALL VARIANTS, SIZES, STATES
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>4. Buttons</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>V6 action foundation: 13px radius, 54px default height, circular glyph at right. All interactive.</p>

                        <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12 } }>4.1 Variants</h3>
                        <div style={ { display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 24 } }>
                            <Button variant="primary">Save &amp; continue</Button>
                            <Button variant="secondary" icon="refresh">Refresh</Button>
                            <Button variant="ghost" icon="close">Cancel</Button>
                            <Button variant="danger" icon="delete">Delete</Button>
                            <Button variant="primary" disabled>Disabled</Button>
                            <Button variant="primary" loading>Processing</Button>
                        </div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12 } }>4.2 Sizes</h3>
                        <div style={ { display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 24 } }>
                            <Button size="sm">Small 44px</Button>
                            <Button size="md">Medium 54px</Button>
                            <Button size="lg">Large 58px</Button>
                        </div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12 } }>4.3 Icon Buttons</h3>
                        <div style={ { display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 24 } }>
                            <IconButton icon="refresh" ariaLabel="Refresh" />
                            <IconButton icon="add" ariaLabel="Add" />
                            <IconButton icon="copy" ariaLabel="Copy" />
                            <IconButton icon="download" ariaLabel="Download" />
                            <IconButton icon="edit" ariaLabel="Edit" />
                            <IconButton icon="close" ariaLabel="Close" />
                            <IconButton icon="delete" ariaLabel="Delete" variant="danger" />
                            <IconButton icon="refresh" ariaLabel="Refreshing" loading />
                        </div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12 } }>4.4 Button States</h3>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 } }>
                            { [
                                { label: 'Default' },
                                { label: 'Hover' },
                                { label: 'Active/Pressed' },
                                { label: 'Focus' },
                                { label: 'Disabled', disabled: true },
                                { label: 'Loading', loading: true },
                            ].map( ( s, i ) => (
                                <div key={ i } style={ { textAlign: 'center', padding: 12, background: '#f9fafb', borderRadius: 12 } }>
                                    <Button variant="secondary" disabled={ s.disabled } loading={ s.loading }>{ s.loading ? 'Sending...' : s.label }</Button>
                                    <div style={ { marginTop: 8, fontSize: 11, color: C.text2 } }>{ s.label }</div>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              5. FORM INPUTS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>5. Form Inputs</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>V4 integrated tonal labels, circular field feedback and shared pickers. Synthetic values only.</p>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 20 } }>
                            <div className="form-group" data-public-integrated-field=""><label htmlFor="staff-ref-name">Full name</label><input id="staff-ref-name" type="text" autoComplete="off" data-public-ui="" /></div>
                            <Select label="Channel" value={ sampleChannel } onChange={ setSampleChannel } options={ [{value:'whatsapp',label:'WhatsApp'},{value:'sms',label:'SMS'},{value:'email',label:'Email'}] } />
                            <DateField label="Date" value={ sampleDate } onChange={ setSampleDate } />
                            <TimeField label="Time" value={ sampleTime } onChange={ setSampleTime } />
                            <ColorField label="Colour" value={ sampleColor } onChange={ setSampleColor } />
                            <FieldFeedbackFrame state="invalid" message="Enter a complete phone number." id="staff-ref-phone-error">
                                <div data-public-integrated-field=""><label htmlFor="staff-ref-phone">Mobile number</label><input id="staff-ref-phone" type="tel" defaultValue="+91 987" aria-invalid="true" aria-describedby="staff-ref-phone-error" data-public-ui="" /></div>
                            </FieldFeedbackFrame>
                            <FieldFeedbackFrame state="checking">
                                <div data-public-integrated-field=""><label htmlFor="staff-ref-check">Checking (sample)</label><input id="staff-ref-check" type="text" value="Sample reference" readOnly data-public-ui="" /></div>
                            </FieldFeedbackFrame>
                            <FieldFeedbackFrame state="unavailable" message="Try again when the service is available.">
                                <div data-public-integrated-field=""><label htmlFor="staff-ref-unavailable">Unavailable (sample)</label><input id="staff-ref-unavailable" type="text" value="Sample reference" readOnly data-public-ui="" /></div>
                            </FieldFeedbackFrame>
                            <div className="form-group">
                                <label style={ { display: 'block', fontSize: 14, fontWeight: 500, color: '#374151', marginBottom: 8 } }>Checkbox + Radio</label>
                                <div style={ { display: 'flex', flexWrap: 'wrap', gap: '12px 16px', alignItems: 'center' } }>
                                    <label style={ { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, flex: '0 0 auto', whiteSpace: 'nowrap' } }><Checkbox defaultChecked /> WhatsApp</label>
                                    <label style={ { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, flex: '0 0 auto', whiteSpace: 'nowrap' } }><Checkbox /> SMS</label>
                                    <label style={ { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, flex: '0 0 auto', whiteSpace: 'nowrap' } }><Radio name="ch" defaultChecked /> Active</label>
                                    <label style={ { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, flex: '0 0 auto', whiteSpace: 'nowrap' } }><Radio name="ch" /> Inactive</label>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              6. CARDS & CONTAINERS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>6. Cards & Containers</h2>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '16px 0 12px' } }>6.1 Stat Cards</h3>
                        <WorkspaceMetricGrid ariaLabel="Synthetic invoice totals" metrics={ [
                            { label: 'Invoices', value: '12' }, { label: 'Billed', value: '₹12,345.00' },
                            { label: 'Collected', value: '₹10,000.00' }, { label: 'Tax', value: '₹1,234.00' },
                        ] } />

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '24px 0 12px' } }>6.2 Action Cards</h3>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 } }>
                            { [
                                { icon: '📱', title: 'WhatsApp', desc: 'Send via WA Business API' },
                                { icon: '💬', title: 'SMS', desc: 'AWS Pinpoint / IN SMS' },
                                { icon: '📧', title: 'Email', desc: 'Amazon SES integration' },
                                { icon: '📞', title: 'Voice', desc: 'Outbound voice calls' },
                                { icon: '🔔', title: 'Push', desc: 'FCM push notifications' },
                                { icon: '💳', title: 'Pay', desc: 'Razorpay payment links' },
                            ].map( ( c, i ) => (
                                <div key={ i } className="inner-card" style={ { cursor: 'pointer', transition: 'all 0.15s ease' } }>
                                    <div style={ { fontSize: 28, marginBottom: 8 } }>{ c.icon }</div>
                                    <div style={ { fontSize: 15, fontWeight: 600, color: C.text, marginBottom: 4 } }>{ c.title }</div>
                                    <div style={ { fontSize: 13, color: C.text2 } }>{ c.desc }</div>
                                </div>
                            ) ) }
                        </div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '24px 0 12px' } }>6.3 Info Banner</h3>
                        <div className="info-banner">
                            <span>ℹ️</span>
                            <span>WhatsApp Business API requires approved message templates for outbound marketing messages. <a href="#" style={ { color: C.primary, fontWeight: 500 } }>Learn more →</a></span>
                        </div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '24px 0 12px' } }>6.4 Section Card (Content Container)</h3>
                        <div className="inner-card">
                            <h4 style={ { margin: '0 0 12px', fontSize: 16, fontWeight: 600 } }>Recent Messages</h4>
                            <p style={ { margin: 0, fontSize: 14, color: C.text2 } }>This is a section card used to group related content. It has 1.5px lime border, 16px border-radius, and 20px padding.</p>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              7. TABLES
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>7. Tables</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Synthetic records in the shared table. Use the named scroll region, row selection and pagination. Amounts align to the logical end; no record operation is performed.</p>

                        <Table ariaLabel="Synthetic workspace records" columns={ [
                            { key: 'id', header: 'Record' }, { key: 'name', header: 'Name' },
                            { key: 'status', header: 'Status' }, { key: 'amount', header: 'Amount', align: 'end' },
                        ] } data={ exampleRows } keyField="id" selectable selectedIds={ exampleSelection }
                            onSelect={ toggleExample } onSelectAll={ selectExamplePage } />
                        <div style={ { marginTop: 12 } }>
                            <Pagination currentPage={ examplePage } totalPages={ 2 } onPageChange={ setExamplePage } ariaLabel="Synthetic records pagination" />
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              8. TABS & NAVIGATION
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>8. Tabs & Navigation</h2>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '16px 0 12px' } }>8.1 Main Tabs (Lime Container)</h3>
                        <Tabs items={[{id:'overview',label:'Overview'},{id:'orders',label:'Orders'},{id:'activity',label:'Activity'}]} activeTab={sampleTab} onChange={setSampleTab} />
                        <div role="tabpanel" id={'tabpanel-'+sampleTab}>Selected: {sampleTab}</div>
                        <Switch checked={sampleSwitch} onChange={setSampleSwitch}>Enabled</Switch>
                        <Switch checked={false} onChange={()=>{}}>Off (sample)</Switch>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '24px 0 12px' } }>8.2 Sub-Tabs</h3>
                        <Tabs variant="sub" items={[{id:'all',label:'All'},{id:'sent',label:'Sent'},{id:'received',label:'Received'}]} activeTab={sampleSubTab} onChange={setSampleSubTab} />
                        <div role="tabpanel" id={'tabpanel-'+sampleSubTab}>Selected: {sampleSubTab}</div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '24px 0 12px' } }>8.3 Sidebar Navigation (Light)</h3>
                        <div style={ { background: C.white, border: '1px solid ' + C.border, borderRadius: 16, padding: 16, maxWidth: 260 } }>
                            { [
                                { label: 'Dashboard', active: true },
                                { label: 'Messages', active: false },
                                { label: 'Pay', active: false },
                                { label: 'Contacts', active: false },
                                { label: 'Store', active: false },
                                { label: 'SEO', active: false },
                            ].map( ( item, i ) => (
                                <div key={ i } style={ { padding: '10px 14px', borderRadius: 8, background: item.active ? 'rgba(209,244,112,0.3)' : 'transparent', borderLeft: item.active ? `3px solid ${C.lime}` : '3px solid transparent', color: item.active ? C.text : C.text2, fontSize: 14, fontWeight: item.active ? 500 : 400, marginBottom: 2, cursor: 'pointer' } }>{ item.label }</div>
                            ) ) }
                        </div>

                        <h3 style={ { fontSize: 15, fontWeight: 600, margin: '24px 0 12px' } }>8.4 Breadcrumbs</h3>
                        <div className="breadcrumbs">
                            <ol className="breadcrumbs-list">
                                <li className="breadcrumbs-item"><a className="breadcrumbs-link" href="#">Home</a><span className="breadcrumbs-separator">›</span></li>
                                <li className="breadcrumbs-item"><a className="breadcrumbs-link" href="#">Dashboard</a><span className="breadcrumbs-separator">›</span></li>
                                <li className="breadcrumbs-item"><span className="breadcrumbs-current">Design Reference</span></li>
                            </ol>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              9. BADGES & PILLS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>9. Badges & Status Pills</h2>
                        <div style={ { display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20 } }>
                            { [
                                { label: 'Active', bg: C.lime, color: C.primary },
                                { label: 'Delivered', bg: C.bg2, color: C.primary },
                                { label: 'Sent', bg: '#e5e7eb', color: '#374151' },
                                { label: 'Pending', bg: '#fff', color: C.text2 },
                                { label: 'Failed', bg: C.dangerLight, color: C.danger },
                                { label: 'Error', bg: C.primary, color: '#fff' },
                                { label: 'New', bg: C.lime, color: C.primary },
                                { label: 'Draft', bg: '#f9fafb', color: '#9ca3af' },
                                { label: 'Published', bg: C.lime, color: C.primary },
                                { label: 'Archived', bg: '#e5e7eb', color: '#6b7280' },
                                { label: 'Online', bg: '#d1f470', color: '#1a1a1a' },
                                { label: 'Offline', bg: '#f5f5f5', color: '#374151' },
                            ].map( ( b, i ) => (
                                <span key={ i } style={ { display: 'inline-block', padding: '4px 12px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: b.bg, color: b.color, border: '1px solid ' + ( b.bg === '#fff' ? '#e5e7eb' : 'transparent' ) } }>{ b.label }</span>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              10. TOASTS & ALERTS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>10. Action feedback</h2>
                        <div style={{ display: 'grid', gap: 12, maxWidth: 560 }}>
                          <ActionFeedbackNotice type="success" message="Saved successfully" />
                          <ActionFeedbackNotice type="error" message="Retry request" />
                          <ActionFeedbackNotice type="warning" message="Review the required information." />
                          <ActionFeedbackNotice type="info" message="Processing…" />
                        </div>
                        <p>In-flow icon feedback; errors persist until dismissed. No floating notifications.</p>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              11. EMPTY STATES
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>11. Empty States</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            <div className="inner-card">
                                <div className="empty-state">
                                    <div className="empty-state-icon">📭</div>
                                    <h3 className="empty-state-title">No messages yet</h3>
                                    <p className="empty-state-description">Send your first WhatsApp message to get started with customer engagement.</p>
                                    <Button variant="primary" size="sm" glyph={ false } className="btn btn-primary btn-md">Send First Message</Button>
                                </div>
                            </div>
                            <div className="inner-card">
                                <div className="empty-state">
                                    <div className="empty-state-icon">🔍</div>
                                    <h3 className="empty-state-title">No results found</h3>
                                    <p className="empty-state-description">Try adjusting your search or filter criteria to find what you need.</p>
                                    <Button variant="secondary" size="sm" glyph={ false } className="btn btn-secondary btn-md">Clear Filters</Button>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              12. LOADING STATES
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>12. Loading States</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20 } }>
                            {/* Skeleton */ }
                            <div className="inner-card">
                                <h4 style={ { fontSize: 14, fontWeight: 600, marginBottom: 12 } }>Skeleton Loading</h4>
                                <div style={ { height: 14, width: '60%', background: '#f5f5f5', borderRadius: 4, marginBottom: 10 } } className="skeleton" />
                                <div style={ { height: 28, width: '40%', background: '#f5f5f5', borderRadius: 4, marginBottom: 10 } } className="skeleton" />
                                <div style={ { height: 12, width: '80%', background: '#f5f5f5', borderRadius: 4 } } className="skeleton" />
                            </div>
                            {/* Spinner */ }
                            <div className="inner-card" style={ { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 140 } }>
                                <h4 style={ { fontSize: 14, fontWeight: 600, marginBottom: 12 } }>Spinner</h4>
                                <FieldGlyph state="checking" />
                                <span style={ { marginTop: 8, fontSize: 13, color: C.text2 } }>Loading data...</span>
                            </div>
                            {/* Button Loading */ }
                            <div className="inner-card" style={ { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 140 } }>
                                <h4 style={ { fontSize: 14, fontWeight: 600, marginBottom: 12 } }>Button Loading</h4>
                                <Button variant="primary" loading>Sending...</Button>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              13. MODALS & DIALOGS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>13. Modals & Dialogs</h2>
                        <Button variant="secondary" onClick={()=>setSampleModal(true)}>Open sample dialog</Button>
                        <Modal isOpen={sampleModal} onClose={()=>setSampleModal(false)} title="Synthetic confirmation" footer={<><Button variant="ghost" icon="close" onClick={()=>setSampleModal(false)}>Cancel</Button><Button variant="danger" icon="delete" onClick={()=>setSampleModal(false)}>Delete sample</Button></>}>
                          <p>Local design example only. No customer record is changed.</p>
                        </Modal>
                        <div style={ { marginTop: 16, background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13 } }>
                            <strong>Modal Rules:</strong> Max-width 480px. Radius 16px. Overlay rgba(0,0,0,0.5). Focus trap. ESC to close. Animate: fade + slide-up (250ms). Always include close button.
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              14. ICONS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>14. Icons</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Stroke-based SVGs. 1.5px stroke. Sizes: 14/16/18/20px. Color inherits from parent.</p>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: 12 } }>
                            { [
                                '↻ Refresh', '+ Add', '✕ Close', '🔍 Search', '✏️ Edit', '🗑️ Delete',
                                '📱 WhatsApp', '💬 SMS', '📧 Email', '📞 Voice', '🔔 Push', '💳 Pay',
                                '👤 Contact', '📊 Chart', '⚙️ Settings', '🔗 Link', '📋 Copy', '↗️ Export',
                                '📥 Import', '🔄 Sync', '📄 Document', '🏷️ Tag', '⭐ Star', '🔒 Lock',
                            ].map( ( icon, i ) => (
                                <div key={ i } style={ { textAlign: 'center', padding: 10, background: '#f9fafb', borderRadius: 10, border: '1px solid #e5e7eb' } }>
                                    <div style={ { fontSize: 20, marginBottom: 4 } }>{ icon.split( ' ' )[ 0 ] }</div>
                                    <div style={ { fontSize: 10, color: C.text2 } }>{ icon.split( ' ' ).slice( 1 ).join( ' ' ) }</div>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              15. SHADOWS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>15. Shadows</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20 } }>
                            { [
                                { name: 'sm', shadow: '0 1px 2px rgba(0,0,0,0.04)' },
                                { name: 'md', shadow: '0 2px 8px rgba(0,0,0,0.06)' },
                                { name: 'lg', shadow: '0 4px 12px rgba(0,0,0,0.08)' },
                                { name: 'xl', shadow: '0 8px 24px rgba(0,0,0,0.12)' },
                            ].map( ( s, i ) => (
                                <div key={ i } style={ { textAlign: 'center' } }>
                                    <div style={ { width: '100%', height: 80, background: '#fff', borderRadius: 12, boxShadow: s.shadow, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: C.text2 } }>shadow-{ s.name }</div>
                                    <code style={ { fontSize: 10, color: C.text2, marginTop: 8, display: 'block' } }>{ s.shadow }</code>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              16. RESPONSIVE BREAKPOINTS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>16. Responsive Breakpoints</h2>
                        <div className="table-container">
                            <Table<any> ariaLabel="Responsive breakpoints" tableClassName="inner-table" keyField="_k" data={ [
{ _k: 0, c0: <><strong>Mobile S</strong></>, c1: <>≤ 480px</>, c2: <>1 col</>, c3: <>Hidden</>, c4: <>16px</>, c5: <>Stack everything, full-width CTAs</> },
{ _k: 1, c0: <><strong>Mobile L</strong></>, c1: <>481–768px</>, c2: <>2 col</>, c3: <>Overlay</>, c4: <>20px</>, c5: <>Hamburger menu, collapsible</> },
{ _k: 2, c0: <><strong>Tablet</strong></>, c1: <>769–1024px</>, c2: <>2-3 col</>, c3: <>Collapsed</>, c4: <>24px</>, c5: <>Icons-only sidebar</> },
{ _k: 3, c0: <><strong>Desktop</strong></>, c1: <>1025–1440px</>, c2: <>auto-fit</>, c3: <>Full 240px</>, c4: <>24px</>, c5: <>Full layout</> },
{ _k: 4, c0: <><strong>Wide</strong></>, c1: <>&gt; 1440px</>, c2: <>auto-fit</>, c3: <>Full 240px</>, c4: <>24px</>, c5: <>Max-width 1400px centered</> }
] } columns={ [ { key: 'c0', header: 'Breakpoint' }, { key: 'c1', header: 'Width' }, { key: 'c2', header: 'Grid' }, { key: 'c3', header: 'Sidebar' }, { key: 'c4', header: 'Padding' }, { key: 'c5', header: 'Notes' } ] } />
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              17. ACCESSIBILITY
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>17. Accessibility (WCAG 2.1 AA)</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            <div className="inner-card">
                                <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12, color: C.primary } }>✅ Implemented</h3>
                                <ul style={ { margin: 0, padding: '0 0 0 18px', fontSize: 13, lineHeight: 2.2, color: '#374151' } }>
                                    <li>Min 44px touch targets on all buttons/links</li>
                                    <li>Focus-visible ring: 3px rgba(26,26,26,0.3)</li>
                                    <li>Color contrast: #1a1a1a on #fff = 17.4:1 ✓</li>
                                    <li>Color contrast: #6b7280 on #fff = 5.0:1 ✓</li>
                                    <li>Semantic HTML headings (h1→h4)</li>
                                    <li>Keyboard navigation (Tab, Enter, Escape)</li>
                                    <li>aria-label on icon-only buttons</li>
                                    <li>prefers-reduced-motion: disable animations</li>
                                    <li>16px input font (prevents iOS zoom)</li>
                                    <li>Safe area insets for notch devices</li>
                                    <li>touch-action: manipulation (no double-tap zoom)</li>
                                </ul>
                            </div>
                            <div className="inner-card">
                                <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12, color: C.danger } }>⚠️ Improvements Needed</h3>
                                <ul style={ { margin: 0, padding: '0 0 0 18px', fontSize: 13, lineHeight: 2.2, color: '#374151' } }>
                                    <li>Change lang=&quot;en&quot; → lang=&quot;en-IN&quot;</li>
                                    <li>Add skip-to-content link</li>
                                    <li>Add aria-live=&quot;polite&quot; on toast container</li>
                                    <li>Add role=&quot;alert&quot; on error messages</li>
                                    <li>Complete modal focus trap</li>
                                    <li>Add aria-expanded on sidebar items</li>
                                    <li>Add aria-current=&quot;page&quot; on active nav</li>
                                    <li>Add aria-describedby on form errors</li>
                                    <li>Test with NVDA + VoiceOver</li>
                                    <li>Add high-contrast mode support</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              18. MOTION & TRANSITIONS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>18. Motion & Transitions</h2>
                        <div className="table-container">
                            <Table<any> ariaLabel="Motion tokens" tableClassName="inner-table" keyField="_k" data={ [
{ _k: 0, c0: <>--transition-fast</>, c1: <>100ms</>, c2: <>ease</>, c3: <>Button press, toggle</> },
{ _k: 1, c0: <>--transition-normal</>, c1: <>150ms</>, c2: <>ease</>, c3: <>Hover states, border changes</> },
{ _k: 2, c0: <>--transition-slow</>, c1: <>250ms</>, c2: <>cubic-bezier(0.16,1,0.3,1)</>, c3: <>Modal open, sidebar expand</> },
{ _k: 3, c0: <>Toast enter</>, c1: <>200ms</>, c2: <>ease</>, c3: <>Slide in from right</> },
{ _k: 4, c0: <>Toast exit</>, c1: <>200ms</>, c2: <>ease</>, c3: <>Slide out to right</> },
{ _k: 5, c0: <>Skeleton pulse</>, c1: <>1500ms</>, c2: <>ease-in-out (infinite)</>, c3: <>Loading placeholder</> },
{ _k: 6, c0: <>Spinner</>, c1: <>800ms</>, c2: <>linear (infinite)</>, c3: <>Loading rotation</> },
{ _k: 7, c0: <>Button active</>, c1: <>instant</>, c2: <>—</>, c3: <>scale(0.98)</> }
] } columns={ [ { key: 'c0', header: 'Token' }, { key: 'c1', header: 'Duration' }, { key: 'c2', header: 'Easing' }, { key: 'c3', header: 'Use Case' } ] } />
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              19. PAGE TEMPLATES
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>19. Page Templates</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            { [
                                { title: '📊 Dashboard Page', desc: 'Stats + Tabs + Content', code: '<Layout>\n  <SEO />\n  <PageHeader />\n  <StatsGrid 4-col />\n  <Tabs>\n    <TabContent />\n  </Tabs>\n</Layout>' },
                                { title: '📝 Form Page', desc: 'Input form + Preview', code: '<Layout>\n  <SEO />\n  <PageHeader />\n  <Grid 2-col>\n    <FormSection />\n    <PreviewCard />\n  </Grid>\n</Layout>' },
                                { title: '💬 Messaging Page', desc: 'Split: Contacts + Chat', code: '<Layout>\n  <SEO />\n  <SplitView>\n    <ContactsSidebar />\n    <ChatArea>\n      <MessageList />\n      <ComposeBar />\n    </ChatArea>\n  </SplitView>\n</Layout>' },
                                { title: '📋 List/Table Page', desc: 'Filters + Table + Pagination', code: '<Layout>\n  <SEO />\n  <PageHeader + CreateBtn />\n  <FilterBar />\n  <Table />\n  <Pagination />\n</Layout>' },
                            ].map( ( t, i ) => (
                                <div key={ i } className="inner-card">
                                    <h4 style={ { margin: '0 0 4px', fontSize: 16, fontWeight: 600 } }>{ t.title }</h4>
                                    <p style={ { margin: '0 0 12px', fontSize: 13, color: C.text2 } }>{ t.desc }</p>
                                    <pre style={ { background: '#f9fafb', borderRadius: 8, padding: 12, fontSize: 11, fontFamily: 'monospace', color: '#374151', margin: 0, whiteSpace: 'pre-wrap', border: '1px solid #e5e7eb' } }>{ t.code }</pre>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              20. COMPLETE FILE REFERENCE
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>20. File Reference</h2>
                        <div className="table-container">
                            <Table<any> ariaLabel="Foundation files" tableClassName="inner-table" keyField="_k" data={ [
{ _k: 0, c0: <><code>src/styles/tokens.css</code></>, c1: <>CSS variables — colors, spacing, typography, shadows</>, c2: <>Core</> },
{ _k: 1, c0: <><code>src/styles/inner-ux.css</code></>, c1: <>Component styles — buttons, tabs, tables, toasts, forms</>, c2: <>Core</> },
{ _k: 2, c0: <><code>src/styles/inner-pages.css</code></>, c1: <>Page-level overrides — sidebar, cards, responsive</>, c2: <>Core</> },
{ _k: 3, c0: <><code>src/styles/Dashboard.css</code></>, c1: <>Dashboard-specific — stats, billing, messages</>, c2: <>Page</> },
{ _k: 4, c0: <><code>src/styles/Layout.css</code></>, c1: <>Layout structure — sidebar, header, content area</>, c2: <>Core</> },
{ _k: 5, c0: <><code>src/styles/button.css</code></>, c1: <>Button system — variants, sizes, states</>, c2: <>Component</> },
{ _k: 6, c0: <><code>src/components/ui/Button.tsx</code></>, c1: <>Button React component with icons</>, c2: <>Component</> },
{ _k: 7, c0: <><code>src/components/ui/Tabs.tsx</code></>, c1: <>Tabs React component</>, c2: <>Component</> },
{ _k: 8, c0: <><code>src/components/ui/Table.tsx</code></>, c1: <>Table React component</>, c2: <>Component</> },
{ _k: 9, c0: <><code>src/components/ui/Modal.tsx</code></>, c1: <>Modal React component</>, c2: <>Component</> },
{ _k: 10, c0: <><code>src/components/ui/Spinner.tsx</code></>, c1: <>Loading spinner</>, c2: <>Component</> },
{ _k: 11, c0: <><code>src/components/ui/EmptyState.tsx</code></>, c1: <>Empty state pattern</>, c2: <>Component</> },
{ _k: 12, c0: <><code>src/components/ui/Pagination.tsx</code></>, c1: <>Pagination component</>, c2: <>Component</> },
{ _k: 13, c0: <><code>src/config/navigation.ts</code></>, c1: <>Sidebar navigation tree</>, c2: <>Config</> },
{ _k: 14, c0: <><code>src/components/Layout.tsx</code></>, c1: <>Main layout wrapper</>, c2: <>Core</> },
{ _k: 15, c0: <><code>src/components/SEO.tsx</code></>, c1: <>SEO meta tags component</>, c2: <>Core</> }
] } columns={ [ { key: 'c0', header: 'File' }, { key: 'c1', header: 'Purpose' }, { key: 'c2', header: 'Priority' } ] } />
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              21. LOGIN / AUTH PAGE
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>21. Login / Auth Page (Cognito Authenticator)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>AWS Amplify Authenticator with custom lime + black ink theme. Shown at /access and any protected route when unauthenticated.</p>

                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Login Form Design</h4>
                                <div style={ { background: '#f5f5f5', borderRadius: 16, padding: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' } }>
                                    <div style={ { background: '#fff', borderRadius: 16, padding: 24, width: '100%', maxWidth: 320, boxShadow: '0 4px 24px rgba(0,0,0,0.08)' } }>
                                        <h3 style={ { margin: '0 0 20px', fontSize: 18, fontWeight: 600, textAlign: 'center' } }>Sign in</h3>
                                        <label style={ { marginBottom: 16 } } data-public-integrated-field="">
                                            <span style={ { display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6 } }>Username</span>
                                            <input type="text" placeholder="Enter username" style={ { width: '100%', height: 44, padding: '10px 12px', border: `1.5px solid ${C.lime}`, borderRadius: 13, fontSize: 14 } } readOnly data-public-ui="" data-public-neutral-placeholder="" />
                                        </label>
                                        <label style={ { marginBottom: 20 } } data-public-integrated-field="">
                                            <span style={ { display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6 } }>Password</span>
                                            <input type="password" placeholder="Enter password" style={ { width: '100%', height: 44, padding: '10px 12px', border: `1.5px solid ${C.lime}`, borderRadius: 13, fontSize: 14 } } readOnly data-public-ui="" data-public-neutral-placeholder="" />
                                        </label>
                                        <Button variant="secondary" glyph={ false } style={ { width: '100%', height: 44, background: C.lime, color: C.primary, border: `1.5px solid ${C.primary}`, borderRadius: 13, fontSize: 14, fontWeight: 600, cursor: 'pointer' } }>Sign in</Button>
                                        <div style={ { textAlign: 'center', marginTop: 12 } }>
                                            <a href="#" style={ { fontSize: 13, color: C.primary, textDecoration: 'none' } }>Forgot your password?</a>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Auth Theme Tokens</h4>
                                <div style={ { border: `2px solid ${C.lime}`, borderRadius: 12, overflow: 'hidden' } }>
                                    <Table<any> ariaLabel="Design token values" keyField="_k" data={ [
{ _k: 0, c0: <>brand.primary.40</>, c1: <>#d1f470 (lime)</> },
{ _k: 1, c0: <>brand.primary.80</>, c1: <>#1a1a1a (black ink)</> },
{ _k: 2, c0: <>button.primary.bg</>, c1: <>#d1f470</> },
{ _k: 3, c0: <>button.primary.color</>, c1: <>#1a1a1a</> },
{ _k: 4, c0: <>fieldcontrol.borderRadius</>, c1: <>13px</> },
{ _k: 5, c0: <>fieldcontrol.borderColor</>, c1: <>#d1f470</> },
{ _k: 6, c0: <>fieldcontrol._focus.border</>, c1: <>#1a1a1a</> },
{ _k: 7, c0: <>fieldcontrol._focus.shadow</>, c1: <>0 0 0 3px rgba(209,244,112,0.3)</> },
{ _k: 8, c0: <>router.borderWidth</>, c1: <>0 (no border)</> },
{ _k: 9, c0: <>router.boxShadow</>, c1: <>0 4px 24px rgba(0,0,0,0.08)</> }
] } columns={ [ { key: 'c0', header: 'Token' }, { key: 'c1', header: 'Value' } ] } />
                                </div>
                                <div style={ { marginTop: 12, fontSize: 13, color: C.text2 } }>
                                    <strong>Layout:</strong> Header + centered Authenticator + Footer. After login → redirect to /dashboard.
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              22. FLOATING AGENT (AI CHAT)
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>22. Floating Agent (AI Chat)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Bottom-right FAB → slide-out chat panel. Ctrl+. shortcut.</p>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>FAB Button</h4>
                                <div style={ { display: 'flex', alignItems: 'center', gap: 16 } }>
                                    <div style={ { width: 56, height: 56, borderRadius: '50%', background: C.lime, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(0,0,0,0.2)', cursor: 'pointer' } }>
                                        <span style={ { fontSize: 24 } }>🤖</span>
                                    </div>
                                    <div style={ { fontSize: 13, color: C.text2 } }>56px circle, lime fill, bottom-right fixed, z-index 9999. Hover: scale(1.05).</div>
                                </div>
                            </div>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Chat Panel</h4>
                                <div style={ { fontSize: 13, color: C.text2, lineHeight: 2 } }>
                                    <div>Width: 380px, Height: 520px</div>
                                    <div>Position: fixed bottom-right</div>
                                    <div>Border: 2px solid #d1f470</div>
                                    <div>Radius: 16px</div>
                                    <div>Header: black ink bg, white text</div>
                                    <div>Messages: user (lime bg) / assistant (white bg)</div>
                                    <div>Input: lime border, send button</div>
                                    <div>Voice: microphone icon, Web Speech API</div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              23. SEARCH MODAL
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>23. Search Modal (Ctrl+K)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Command palette style. Search contacts, messages, pages. Keyboard navigation.</p>
                        <div style={ { background: 'var(--public-action-secondary-fill)', borderRadius: 16, padding: 'clamp(8px, 4vw, 32px)', display: 'flex', justifyContent: 'center' } }>
                            <div style={ { background: '#fff', borderRadius: 16, width: '100%', maxWidth: 520, boxShadow: '0 20px 40px rgba(0,0,0,0.2)', overflow: 'hidden' } }>
                                <div style={ { padding: '16px 20px', borderBottom: '1px solid #e5e7eb' } }>
                                    <WorkspaceSearchField label="Search contacts, pages and actions" value={ sampleWorkspaceSearch } onChange={ setSampleWorkspaceSearch } />
                                </div>
                                <div style={ { padding: '8px 0', maxHeight: 240 } }>
                                    { [ '⊞ Dashboard — Overview & stats', '◇ WhatsApp Inbox — Messages', '⊕ Contacts — Manage contacts', '⎙ Templates — WhatsApp templates', '◈ Payments — WhatsApp Pay' ].filter( item => item.toLowerCase().includes( sampleWorkspaceSearch.trim().toLowerCase() ) ).map( ( item, i ) => (
                                        <div key={ i } style={ { padding: '10px 20px', background: i === 0 ? C.bg2 : 'transparent', cursor: 'pointer', fontSize: 14, overflowWrap: 'anywhere', color: i === 0 ? C.text : C.text2 } }>{ item }</div>
                                    ) ) }
                                </div>
                                <div style={ { padding: '10px 20px', borderTop: '1px solid #e5e7eb', fontSize: 12, color: C.textMuted, display: 'flex', flexWrap: 'wrap', gap: 16 } }>
                                    <span>↑↓ Navigate</span><span>↵ Open</span><span>ESC Close</span>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              24. CHARTS & DATA VIZ
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>24. Charts & Data Visualization</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>CSS-based charts. No external library. Components: BarChart, DonutChart, Sparkline, ProgressBar, DateRangePicker.</p>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20 } }>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Bar Chart</h4>
                                <div style={ { display: 'flex', alignItems: 'flex-end', gap: 8, height: 100 } }>
                                    { [ 60, 80, 45, 90, 70, 55, 85 ].map( ( h, i ) => (
                                        <div key={ i } style={ { flex: 1, height: `${h}%`, background: C.lime, borderRadius: '4px 4px 0 0', transition: 'height 0.3s' } } />
                                    ) ) }
                                </div>
                                <div style={ { display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 10, color: C.textMuted } }>
                                    <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
                                </div>
                            </div>
                            <div className="inner-card" style={ { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' } }>
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Donut Chart</h4>
                                <div style={ { width: 100, height: 100, borderRadius: '50%', background: `conic-gradient(${C.lime} 0% 72%, var(--public-action-secondary-fill) 72% 88%, #e5e7eb 88% 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center' } }>
                                    <div style={ { width: 60, height: 60, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, fontWeight: 700 } }>72%</div>
                                </div>
                            </div>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Progress Bar</h4>
                                { [ { label: 'WhatsApp', pct: 85 }, { label: 'SMS', pct: 45 }, { label: 'Email', pct: 62 } ].map( ( p, i ) => (
                                    <div key={ i } style={ { marginBottom: 12 } }>
                                        <div style={ { display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 } }><span>{ p.label }</span><span style={ { fontWeight: 600 } }>{ p.pct }%</span></div>
                                        <div style={ { height: 8, background: '#f3f4f6', borderRadius: 4 } }><div style={ { height: '100%', width: `${p.pct}%`, background: C.lime, borderRadius: 4 } } /></div>
                                    </div>
                                ) ) }
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              25. HEADER & FOOTER (PUBLIC PAGES)
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>25. Header & Footer (Public Pages)</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Header</h4>
                                <div style={ { background: 'rgba(255,255,255,0.97)', backdropFilter: 'blur(20px)', padding: '12px 20px', borderRadius: 12, border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', gap: 8 } }>
                                    <div style={ { width: 40, height: 40, borderRadius: 10, background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600 } }>LOGO</div>
                                    <span style={ { fontSize: 14, color: '#1a1a1a' } }>▼</span>
                                </div>
                                <div style={ { marginTop: 12, fontSize: 12, color: C.text2, lineHeight: 2 } }>
                                    Fixed top, z-index 1001. Blur backdrop. Logo 64px + dropdown nav. Dropdown: lime border, 12px radius. Nav items: 21px font, hover lime bg.
                                </div>
                            </div>
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Footer</h4>
                                <div style={ { padding: '16px 20px', background: '#fff', borderRadius: 12, border: '1px solid #e5e7eb' } }>
                                    <a href="#" style={ { fontSize: 18, color: '#1a1a1a', textDecoration: 'none', fontWeight: 500 } }>Contact us</a>
                                </div>
                                <div style={ { marginTop: 12, fontSize: 12, color: C.text2, lineHeight: 2 } }>
                                    Simple footer. Safe-area-inset-bottom for mobile. Font: 21px desktop → 24px tablet → 22px mobile. Single &quot;Contact us&quot; link.
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              26. SKELETON LOADING VARIANTS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>26. Skeleton Loading Variants</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>7 skeleton types for different content areas. Pulse animation 1.5s.</p>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 } }>
                            { [
                                { name: 'SkeletonText', desc: 'Multi-line text (3 lines, last 60%)' },
                                { name: 'SkeletonAvatar', desc: 'Circle 40px (configurable)' },
                                { name: 'SkeletonCard', desc: 'Avatar + title + text lines' },
                                { name: 'SkeletonTable', desc: 'Header row + 5 data rows' },
                                { name: 'SkeletonMessage', desc: 'Chat bubble (inbound/outbound)' },
                                { name: 'SkeletonContact', desc: 'Avatar 44px + name + phone' },
                                { name: 'SkeletonStat', desc: 'Value 36px + label 12px' },
                            ].map( ( s, i ) => (
                                <div key={ i } className="inner-card" style={ { padding: 16 } }>
                                    <div style={ { height: 12, width: '70%', background: '#f5f5f5', borderRadius: 4, marginBottom: 8 } } className="skeleton" />
                                    <div style={ { height: 8, width: '50%', background: '#f5f5f5', borderRadius: 4, marginBottom: 12 } } className="skeleton" />
                                    <div style={ { fontSize: 13, fontWeight: 600, color: C.text } }>{ s.name }</div>
                                    <div style={ { fontSize: 11, color: C.text2 } }>{ s.desc }</div>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              27. ERROR STATES & COMING SOON
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>27. Error States & Coming Soon</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20 } }>
                            <div className="inner-card" style={ { textAlign: 'center', padding: 32 } }>
                                <div style={ { fontSize: 36, marginBottom: 12 } }>⚠️</div>
                                <h4 style={ { margin: '0 0 8px', fontSize: 16, fontWeight: 600 } }>Something went wrong</h4>
                                <p style={ { fontSize: 13, color: C.text2, margin: '0 0 4px' } }>An unexpected error occurred.</p>
                                <p style={ { fontSize: 11, color: C.textMuted, fontFamily: 'monospace', margin: '0 0 16px' } }>ERR-ABC123</p>
                                <div style={ { display: 'flex', gap: 8, justifyContent: 'center' } }>
                                    <Button variant="primary" size="sm" glyph={ false } className="btn btn-primary btn-sm">Refresh</Button>
                                    <Button variant="secondary" size="sm" glyph={ false } className="btn btn-secondary btn-sm">Dashboard</Button>
                                </div>
                                <div style={ { marginTop: 12, fontSize: 11, color: C.textMuted } }>ErrorBoundary</div>
                            </div>
                            <div className="inner-card" style={ { textAlign: 'center', padding: 32 } }>
                                <div style={ { fontSize: 36, marginBottom: 12 } }>⚠️</div>
                                <h4 style={ { margin: '0 0 8px', fontSize: 16, fontWeight: 600 } }>Failed to load</h4>
                                <p style={ { fontSize: 13, color: C.text2, margin: '0 0 16px' } }>Could not fetch contacts data.</p>
                                <Button variant="primary" size="sm" glyph={ false } className="btn btn-primary btn-sm">Retry</Button>
                                <div style={ { marginTop: 12, fontSize: 11, color: C.textMuted } }>ErrorState</div>
                            </div>
                            <div className="inner-card" style={ { textAlign: 'center', padding: 32 } }>
                                <div style={ { fontSize: 36, marginBottom: 12 } }>🚧</div>
                                <h4 style={ { margin: '0 0 8px', fontSize: 16, fontWeight: 600 } }>Coming Soon</h4>
                                <p style={ { fontSize: 13, color: C.text2, margin: '0 0 12px' } }>This feature is under development.</p>
                                <ul style={ { textAlign: 'left', fontSize: 12, color: C.text2, margin: '0 0 16px', paddingLeft: 20 } }>
                                    <li>Planned feature 1</li>
                                    <li>Planned feature 2</li>
                                </ul>
                                <a href="#" style={ { fontSize: 13, color: C.primary, fontWeight: 500 } }>View Docs →</a>
                                <div style={ { marginTop: 12, fontSize: 11, color: C.textMuted } }>ComingSoon</div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              28. PWA & MOBILE APP PATTERNS
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>28. PWA & Mobile App Patterns</h2>
                        <div className="table-container">
                            <Table<any> ariaLabel="PWA and native patterns" tableClassName="inner-table" keyField="_k" data={ [
{ _k: 0, c0: <>Service Worker</>, c1: <>Offline support, push notifications, notification click → /dashboard</>, c2: <>public/sw.js</> },
{ _k: 1, c0: <>Web App Manifest</>, c1: <>Standalone display, theme #1a1a1a, shortcuts (Dashboard, Messages, Contacts)</>, c2: <>public/manifest.json</> },
{ _k: 2, c0: <>Capacitor Native</>, c1: <>iOS/Android WebView, push, haptics, splash screen, status bar</>, c2: <>capacitor.config.ts</> },
{ _k: 3, c0: <>Safe Area Insets</>, c1: <>padding-top/bottom: env(safe-area-inset-*) for notch devices</>, c2: <>tokens.css</> },
{ _k: 4, c0: <>Overscroll Prevention</>, c1: <>overscroll-behavior: none (native app feel)</>, c2: <>tokens.css</> },
{ _k: 5, c0: <>Touch Targets</>, c1: <>min-height: 44px on all interactive elements</>, c2: <>tokens.css</> },
{ _k: 6, c0: <>iOS Zoom Prevention</>, c1: <>font-size: 16px on inputs (mobile)</>, c2: <>tokens.css</> },
{ _k: 7, c0: <>Pull-to-Refresh Block</>, c1: <>overscroll-behavior-y: contain on body</>, c2: <>tokens.css</> },
{ _k: 8, c0: <>Double-Tap Zoom Block</>, c1: <>touch-action: manipulation on *</>, c2: <>tokens.css</> },
{ _k: 9, c0: <>Text Selection</>, c1: <>user-select: none on UI, text on content</>, c2: <>tokens.css</> },
{ _k: 10, c0: <>Momentum Scrolling</>, c1: <>-webkit-overflow-scrolling: touch</>, c2: <>tokens.css</> }
] } columns={ [ { key: 'c0', header: 'Pattern' }, { key: 'c1', header: 'Implementation' }, { key: 'c2', header: 'File' } ] } />
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              29. RICH TEXT EDITOR
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>29. Rich Text Editor (Message Composer)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>WhatsApp-style editor with templates, variables, AI suggestions, TTS, payment dialog. Used in all messaging pages.</p>

                        <div className="inner-card" style={ { padding: 0, overflow: 'hidden' } }>
                            {/* Toolbar */ }
                            <div style={ { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, padding: '8px 12px', borderBottom: `1.5px solid ${C.lime}`, background: C.bg2 } }>
                                { [ '📋 Template', '① Variable', '🤖 AI', '🎤 TTS', '💳 Pay', '📎 Attach', '😀 Emoji', '📍 Location' ].map( ( btn, i ) => (
                                    <Button variant="secondary" glyph={ false } key={ i } style={ { background: 'none', border: '1px solid transparent', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontSize: 12, color: C.text2, fontWeight: 500, whiteSpace: 'nowrap' } }>{ btn }</Button>
                                ) ) }
                            </div>
                            {/* Editor Area */ }
                            <div style={ { padding: '12px 16px', minHeight: 80, fontSize: 14, color: C.textMuted } }>
                                Type a message... or select a template above
                            </div>
                            {/* Footer */ }
                            <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderTop: `1px solid ${C.border}` } }>
                                <span style={ { fontSize: 12, color: C.textMuted } }>0 / 4096 characters</span>
                                <IconButton icon="send" ariaLabel="Send" />
                            </div>
                        </div>

                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 20 } }>
                            <div style={ { background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13 } }>
                                <strong>Editor Specs:</strong>
                                <ul style={ { margin: '8px 0 0', padding: '0 0 0 16px', lineHeight: 2 } }>
                                    <li>Border: 1.5px solid #d1f470, radius 13px</li>
                                    <li>Toolbar: #f9fafb bg, lime bottom border</li>
                                    <li>Toolbar buttons: 6px 10px padding, 6px radius</li>
                                    <li>Send button: 40px circle, lime bg</li>
                                    <li>Max chars: 4096 (WhatsApp limit)</li>
                                    <li>Template dropdown: overlay panel, status badges</li>
                                </ul>
                            </div>
                            <div style={ { background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13 } }>
                                <strong>Sub-Panels:</strong>
                                <ul style={ { margin: '8px 0 0', padding: '0 0 0 16px', lineHeight: 2 } }>
                                    <li>Template picker: search + list with status badges</li>
                                    <li>Variable input: numbered fields (①②③④)</li>
                                    <li>TTS panel: language + voice dropdowns</li>
                                    <li>Payment dialog: items, GST, phone, order ID</li>
                                    <li>Emoji picker: grid overlay</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              30. WHATSAPP INBOX SPLIT-VIEW
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>30. WhatsApp Inbox (Split-View Layout)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Two-panel messaging layout. Contacts sidebar + chat area. Full-height, no scroll on outer container.</p>

                        <div style={ { border: `2px solid ${C.lime}`, borderRadius: 16, overflow: 'hidden', minHeight: 360, display: 'flex', flexWrap: 'wrap' } }>
                            {/* Contacts Sidebar */ }
                            <div style={ { width: 'min(280px, 100%)', borderInlineEnd: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', flexShrink: 0 } }>
                                <div style={ { padding: '12px', borderBottom: `1px solid ${C.border}` } }>
                                    <WorkspaceSearchField label="Search contacts" value={ sampleContactSearch } onChange={ setSampleContactSearch } />
                                </div>
                                { [
                                    { name: 'Rahul Sharma', msg: 'Thanks for the update!', time: '2m', active: true, color: '#4f46e5' },
                                    { name: 'Priya Patel', msg: 'When will my order arrive?', time: '15m', active: false, color: '#059669' },
                                    { name: 'Amit Kumar', msg: 'Payment confirmed ✓', time: '1h', active: false, color: '#374151' },
                                    { name: 'Neha Singh', msg: 'Can I reschedule?', time: '3h', active: false, color: '#d97706' },
                                ].filter( c => ( c.name + ' ' + c.msg ).toLowerCase().includes( sampleContactSearch.trim().toLowerCase() ) ).map( ( c, i ) => (
                                    <div key={ i } style={ { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: c.active ? '#f3f4f6' : 'transparent', borderLeft: c.active ? `3px solid ${C.primary}` : '3px solid transparent', cursor: 'pointer' } }>
                                        <div style={ { width: 36, height: 36, borderRadius: '50%', background: c.color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 13, fontWeight: 600, flexShrink: 0 } }>{ c.name[ 0 ] }</div>
                                        <div style={ { flex: 1, minWidth: 0 } }>
                                            <div style={ { fontSize: 13, fontWeight: c.active ? 600 : 500, color: C.text } }>{ c.name }</div>
                                            <div style={ { fontSize: 12, color: C.text2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }>{ c.msg }</div>
                                        </div>
                                        <span style={ { fontSize: 11, color: C.textMuted } }>{ c.time }</span>
                                    </div>
                                ) ) }
                            </div>
                            {/* Chat Area */ }
                            <div style={ { flex: 1, display: 'flex', flexDirection: 'column' } }>
                                <div style={ { padding: '10px 16px', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 10 } }>
                                    <div style={ { width: 32, height: 32, borderRadius: '50%', background: 'var(--public-action-secondary-fill)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.text, fontSize: 12, fontWeight: 600 } }>R</div>
                                    <div><div style={ { fontSize: 14, fontWeight: 600 } }>Rahul Sharma</div><div style={ { fontSize: 11, color: C.textMuted } }>+91 98765 43210 • Online</div></div>
                                </div>
                                <div style={ { flex: 1, padding: 16, display: 'flex', flexDirection: 'column', gap: 8, justifyContent: 'flex-end', background: '#fafafa' } }>
                                    <div style={ { alignSelf: 'flex-start', background: '#fff', border: `1px solid ${C.border}`, borderRadius: '12px 12px 12px 4px', padding: '8px 12px', fontSize: 13, maxWidth: '70%' } }>Hi, when will my order be delivered?</div>
                                    <div style={ { alignSelf: 'flex-end', background: '#e5e7eb', borderRadius: '12px 12px 4px 12px', padding: '8px 12px', fontSize: 13, maxWidth: '70%' } }>Your order #WD-1234 is out for delivery. Expected by 4 PM today.</div>
                                    <div style={ { alignSelf: 'flex-start', background: '#fff', border: `1px solid ${C.border}`, borderRadius: '12px 12px 12px 4px', padding: '8px 12px', fontSize: 13, maxWidth: '70%' } }>Thanks for the update! 👍</div>
                                </div>
                                <div style={ { padding: '8px 12px', borderTop: `1px solid ${C.border}`, display: 'flex', gap: 8, alignItems: 'center' } }>
                                    <input type="text" aria-label="Message (specimen)" placeholder="Type a message..." style={ { flex: 1, height: 36, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '0 12px', fontSize: 13 } } readOnly />
                                    <IconButton icon="send" size="sm" ariaLabel="Send" />
                                </div>
                            </div>
                        </div>

                        <div style={ { marginTop: 16, background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13 } }>
                            <strong>Layout Rules:</strong> Contacts sidebar: 280-320px fixed width. Chat area: flex: 1. Full height (calc 100vh - header). Mobile: stack vertically, contacts 35vh max. Active contact: #f3f4f6 bg + 3px left border. Avatar: color-coded initials (first letter). Message bubbles: inbound (white, left-aligned) / outbound (grey, right-aligned).
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              31. MESSAGING PAGE LAYOUTS (SMS / Voice / Email)
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>31. Messaging Page Layouts (SMS / Voice / Email / RCS)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>All messaging pages follow the same split-view pattern with channel-specific features.</p>

                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            { [
                                { channel: '💬 SMS', features: [ 'Contact list + thread view', 'Character counter (160/SMS)', 'Sender ID selection', 'DLT template compliance', 'Delivery reports' ] },
                                { channel: '📞 Voice', features: [ 'Dialer keypad (16px keys)', 'Call history list', 'Active call UI (timer, mute, hold)', 'Voice recording playback', 'TTS outbound calls' ] },
                                { channel: '📧 Email (SES)', features: [ 'Rich HTML editor', 'Subject line input', 'Attachment support', 'Template selection', 'Bounce/complaint tracking' ] },
                                { channel: '📱 RCS', features: [ 'Rich card composer', 'Carousel builder', 'Suggested actions/replies', 'Media upload (image/video)', 'Template management (Sinch)' ] },
                            ].map( ( ch, i ) => (
                                <div key={ i } className="inner-card">
                                    <h4 style={ { margin: '0 0 12px', fontSize: 16, fontWeight: 600 } }>{ ch.channel }</h4>
                                    <ul style={ { margin: 0, padding: '0 0 0 16px', fontSize: 13, color: C.text2, lineHeight: 2 } }>
                                        { ch.features.map( ( f, j ) => <li key={ j }>{ f }</li> ) }
                                    </ul>
                                </div>
                            ) ) }
                        </div>

                        <div style={ { marginTop: 20, background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '12px 16px', fontSize: 13 } }>
                            <strong>Consistency Rules (All Channels):</strong>
                            <ul style={ { margin: '8px 0 0', padding: '0 0 0 16px', lineHeight: 2 } }>
                                <li>Same split-view layout as WhatsApp (contacts left, content right)</li>
                                <li>Same contact row design (avatar + name + last message + time)</li>
                                <li>Same lime border on inputs, 13px radius on all elements</li>
                                <li>Same tab pattern for sub-views (Inbox / Campaign / Board)</li>
                                <li>Same toast notifications for send success/failure</li>
                                <li>Same empty state when no contacts/messages</li>
                                <li>Same skeleton loading during data fetch</li>
                            </ul>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              32. PAY / PAYMENT PAGES
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>32. Payment Pages (Pay / Pay Flow / Pay Link)</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Razorpay integration. Payment link generation, WhatsApp delivery, status tracking.</p>

                        <div className="inner-card" style={ { padding: 0, overflow: 'hidden' } }>
                            <div style={ { padding: '16px 20px', borderBottom: `1px solid ${C.border}` } }>
                                <h4 style={ { margin: 0, fontSize: 16, fontWeight: 600 } }>Payment Link Generator</h4>
                            </div>
                            <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 0 } }>
                                {/* Form Side */ }
                                <div style={ { padding: 20, borderInlineEnd: `1px solid ${C.border}` } }>
                                    <label style={ { marginBottom: 16 } } data-public-integrated-field="">
                                        <span style={ { display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6 } }>Amount (₹)</span>
                                        <input type="text" value="₹ 499.00" style={ { width: '100%', height: 44, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '0 12px', fontSize: 14 } } readOnly data-public-ui="" />
                                    </label>
                                    <label style={ { marginBottom: 16 } } data-public-integrated-field="">
                                        <span style={ { display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6 } }>Description</span>
                                        <input type="text" value="Service Request #SR-001" style={ { width: '100%', height: 44, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '0 12px', fontSize: 14 } } readOnly data-public-ui="" />
                                    </label>
                                    <label style={ { marginBottom: 16 } } data-public-integrated-field="">
                                        <span style={ { display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 6 } }>Send to</span>
                                        <input type="text" value="+91 98765 43210" style={ { width: '100%', height: 44, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '0 12px', fontSize: 14, fontFamily: 'monospace' } } readOnly data-public-ui="" />
                                    </label>
                                    <Button variant="primary" size="sm" glyph={ false } className="btn btn-primary btn-md" style={ { width: '100%' } }>Generate & Send via WhatsApp</Button>
                                </div>
                                {/* Preview Side */ }
                                <div style={ { padding: 20, background: C.bg2 } }>
                                    <div style={ { fontSize: 12, fontWeight: 600, color: C.textMuted, textTransform: 'uppercase', marginBottom: 12 } }>Preview</div>
                                    <div style={ { background: '#fff', border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: 16 } }>
                                        <div style={ { fontSize: 14, fontWeight: 600, marginBottom: 8 } }>Payment Request</div>
                                        <div style={ { fontSize: 13, color: C.text2, marginBottom: 4 } }>Service Request #SR-001</div>
                                        <div style={ { fontSize: 20, fontWeight: 700, color: C.primary, marginBottom: 12 } }>₹ 499.00</div>
                                        <div style={ { background: C.lime, color: C.text, textAlign: 'center', padding: '10px', borderRadius: 8, fontSize: 13, fontWeight: 600 } }>Pay Now →</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              33. PAGE CONSISTENCY CHECKLIST
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>33. Page Consistency Checklist</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Every inner page MUST follow these rules for visual consistency across the platform.</p>

                        <div className="table-container">
                            <Table<any> ariaLabel="Design rules checklist" tableClassName="inner-table" keyField="_k" data={ [
{ _k: 0, c0: <>1</>, c1: <>Layout wrapper</>, c2: <>Every page uses { '<Layout>' } component</>, c3: <>✅</> },
{ _k: 1, c0: <>2</>, c1: <>SEO component</>, c2: <>Every page includes { '<SEO title="" />' }</>, c3: <>✅</> },
{ _k: 2, c0: <>3</>, c1: <>Page title</>, c2: <>h1, 28px, weight 700, color #1a1a1a</>, c3: <>✅</> },
{ _k: 3, c0: <>4</>, c1: <>Button radius</>, c2: <>All buttons: border-radius 13px</>, c3: <>✅</> },
{ _k: 4, c0: <>5</>, c1: <>Button height</>, c2: <>Min-height 44px (touch target)</>, c3: <>✅</> },
{ _k: 5, c0: <>6</>, c1: <>Field treatment</>, c2: <>Connected label and pale resting surface; active surface and 2px lime perimeter on focus</>, c3: <>✅</> },
{ _k: 6, c0: <>7</>, c1: <>Input radius</>, c2: <>Connected field and search outer frames: 13px. Nested picker surfaces retain their component tokens</>, c3: <>✅</> },
{ _k: 7, c0: <>8</>, c1: <>Card borders</>, c2: <>1.5px solid #d1f470, radius 16px</>, c3: <>✅</> },
{ _k: 8, c0: <>9</>, c1: <>Table headers</>, c2: <>Lime bg (#d1f470), uppercase, 12px</>, c3: <>✅</> },
{ _k: 9, c0: <>10</>, c1: <>Active tabs</>, c2: <>Lime fill (#d1f470), dark text (#1a1a1a)</>, c3: <>✅</> },
{ _k: 10, c0: <>11</>, c1: <>Sidebar active</>, c2: <>Lime left-border 3px + rgba bg</>, c3: <>✅</> },
{ _k: 11, c0: <>12</>, c1: <>Action feedback</>, c2: <>One shared result in the active page or dialog flow; no fixed toast stack</>, c3: <>✅</> },
{ _k: 12, c0: <>13</>, c1: <>Empty states</>, c2: <>Icon 80px + title + desc + CTA button</>, c3: <>✅</> },
{ _k: 13, c0: <>14</>, c1: <>Loading</>, c2: <>Skeleton for initial, spinner for refresh</>, c3: <>✅</> },
{ _k: 14, c0: <>15</>, c1: <>Error handling</>, c2: <>ErrorState component with retry button</>, c3: <>✅</> },
{ _k: 15, c0: <>16</>, c1: <>Confirm dialogs</>, c2: <>Modal for all destructive actions</>, c3: <>✅</> },
{ _k: 16, c0: <>17</>, c1: <>Font family</>, c2: <>Inter (system fallback)</>, c3: <>✅</> },
{ _k: 17, c0: <>18</>, c1: <>Monospace data</>, c2: <>Phone numbers, IDs, ARNs use monospace</>, c3: <>✅</> },
{ _k: 18, c0: <>19</>, c1: <>Mobile inputs</>, c2: <>font-size: 16px (prevent iOS zoom)</>, c3: <>✅</> },
{ _k: 19, c0: <>20</>, c1: <>Focus rings</>, c2: <>Fields: 2px lime perimeter. Buttons and tabs: 3px olive outline. Checkbox and radio: 2px olive outline. Forced colours retain system indicators</>, c3: <>✅</> },
{ _k: 20, c0: <>21</>, c1: <>Hover states</>, c2: <>border-color → #1a1a1a, bg → #f9fafb</>, c3: <>✅</> },
{ _k: 21, c0: <>22</>, c1: <>Danger actions</>, c2: <>Charcoal border/text, neutral error surfaces</>, c3: <>✅</> },
{ _k: 22, c0: <>23</>, c1: <>One primary CTA</>, c2: <>Max 1 lime-filled button per section</>, c3: <>✅</> },
{ _k: 23, c0: <>24</>, c1: <>Responsive grid</>, c2: <>auto-fill minmax, stack on mobile</>, c3: <>✅</> },
{ _k: 24, c0: <>25</>, c1: <>Max content width</>, c2: <>1400px centered on wide screens</>, c3: <>✅</> }
] } columns={ [ { key: 'c0', header: '#' }, { key: 'c1', header: 'Rule' }, { key: 'c2', header: 'Implementation' }, { key: 'c3', header: 'Check' } ] } />
                        </div>

                        <div style={ { marginTop: 20, background: C.bg2, border: `1.5px solid ${C.lime}`, borderRadius: 13, padding: '16px 20px', fontSize: 13 } }>
                            <strong>🎯 How to use this checklist:</strong>
                            <p style={ { margin: '8px 0 0', lineHeight: 1.8 } }>
                                Before shipping any new page or component, verify all 25 rules above. If a page looks different from others, check this reference.
                                All CSS is centralized in <code style={ { background: '#e5e7eb', padding: '1px 4px', borderRadius: 3 } }>tokens.css</code> + <code style={ { background: '#e5e7eb', padding: '1px 4px', borderRadius: 3 } }>inner-ux.css</code> + <code style={ { background: '#e5e7eb', padding: '1px 4px', borderRadius: 3 } }>inner-pages.css</code>.
                                Never add inline colors or custom border-radius — always use the design tokens.
                            </p>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              34. MICRO-COMPONENTS (Toggle, Pagination, Kbd, Accordion, JSON)
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>34. Micro-Components</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Small reusable patterns used across multiple pages.</p>

                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20 } }>
                            {/* Toggle Switch */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Toggle Switch</h4>
                                <div style={ { marginBottom: 12 } }>
                                    <Switch checked={ sampleMicroSwitch } onChange={ setSampleMicroSwitch }>Enabled</Switch>
                                </div>
                                <div style={ { marginBottom: 12 } }>
                                    <Switch checked={ false } onChange={ () => {} } disabled>Disabled</Switch>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>50×28px track; 22px thumb with 3px inset. On: lime track and forest thumb. Off: pale neutral track and muted thumb. Minimum 44px interaction target.</div>
                            </div>

                            {/* Pagination */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Pagination</h4>
                                <Pagination currentPage={ microPage } totalPages={ 12 } onPageChange={ setMicroPage } ariaLabel="Pagination example" />
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>44px targets; native disabled buttons, visible focus and announced page changes.</div>
                            </div>

                            {/* Keyboard Shortcut Keys */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Keyboard Shortcuts</h4>
                                <div style={ { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 } }>
                                    { [ [ 'Ctrl', 'K' ], [ 'Ctrl', 'S' ], [ 'Ctrl', '↵' ], [ '?' ], [ 'Esc' ] ].map( ( keys, i ) => (
                                        <div key={ i } style={ { display: 'flex', gap: 2 } }>
                                            { keys.map( ( k, j ) => (
                                                <kbd key={ j } style={ { display: 'inline-block', padding: '3px 8px', background: '#f9fafb', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 11, fontFamily: 'monospace', fontWeight: 600, color: '#374151', boxShadow: '0 1px 0 #d1d5db' } }>{ k }</kbd>
                                            ) ) }
                                        </div>
                                    ) ) }
                                </div>
                                <div style={ { fontSize: 11, color: C.text2 } }>kbd: #f9fafb bg, 1px border, 4px radius, bottom shadow. Trigger: ? key opens modal.</div>
                            </div>

                            {/* Collapsible / Accordion */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Collapsible / Accordion</h4>
                                <div style={ { border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' } }>
                                    <div style={ { padding: '10px 14px', background: C.bg2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontWeight: 500, fontSize: 13 } }>
                                        <span>Keyword Triggers (3)</span><span>▼</span>
                                    </div>
                                    <div style={ { padding: '10px 14px', fontSize: 12, color: C.text2, borderTop: `1px solid ${C.border}` } }>
                                        Expanded content goes here...
                                    </div>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Header: #f9fafb bg. Arrow rotates 180° on open. Content: slide-down 150ms.</div>
                            </div>

                            {/* JSON Preview Block */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>JSON / Code Preview</h4>
                                <div style={ { background: C.bg2, border: '1px solid ' + C.border, borderRadius: 8, padding: 12, position: 'relative' } }>
                                    <Button variant="secondary" glyph={ false } style={ { position: 'absolute', top: 8, right: 8, background: C.white, border: '1px solid ' + C.border, borderRadius: 4, padding: '4px 8px', color: C.text, fontSize: 11, cursor: 'pointer' } }>Copy</Button>
                                    <pre style={ { margin: 0, fontSize: 11, color: C.text, fontFamily: 'monospace', whiteSpace: 'pre-wrap' } }>{ `{\n  "type": "list",\n  "header": "Menu",\n  "sections": [...]\n}` }</pre>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Light neutral surface, 8px radius, monospace 11px. Copy button top-right.</div>
                            </div>

                            {/* Mode Toggle (Segmented Control) */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 14, fontWeight: 600 } }>Segmented Control</h4>
                                <div style={ { display: 'inline-flex', background: C.bg2, borderRadius: 10, padding: 3, border: `1px solid ${C.border}` } }>
                                    <Button variant="secondary" glyph={ false } style={ { padding: '8px 16px', borderRadius: 8, border: 'none', background: C.lime, color: C.primary, fontSize: 13, fontWeight: 600, cursor: 'pointer' } }>Single</Button>
                                    <Button variant="secondary" glyph={ false } style={ { padding: '8px 16px', borderRadius: 8, border: 'none', background: 'transparent', color: C.text2, fontSize: 13, fontWeight: 500, cursor: 'pointer' } }>Bulk</Button>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Container: #f9fafb, 10px radius. Active: lime fill. Inactive: transparent.</div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              35. ADVANCED PAGE PATTERNS (Timeline, Inline Edit, Bulk, Hub Grid)
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>35. Advanced Page Patterns</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Complex patterns used in Contacts, SEO Hub, WhatsApp Flows, and Store pages.</p>

                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 } }>
                            {/* Activity Timeline */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Activity Timeline</h4>
                                <div style={ { paddingLeft: 20, borderLeft: `2px solid ${C.lime}` } }>
                                    { [
                                        { icon: '✏️', text: 'Name updated: Rahul → Rahul Sharma', time: '2 min ago' },
                                        { icon: '📱', text: 'WhatsApp message sent', time: '15 min ago' },
                                        { icon: '💳', text: 'Payment ₹499 received', time: '1 hour ago' },
                                        { icon: '👤', text: 'Contact created', time: '2 days ago' },
                                    ].map( ( item, i ) => (
                                        <div key={ i } style={ { position: 'relative', marginBottom: 16, paddingLeft: 16 } }>
                                            <div style={ { position: 'absolute', left: -29, top: 2, width: 20, height: 20, borderRadius: '50%', background: '#fff', border: `2px solid ${C.lime}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10 } }>{ item.icon }</div>
                                            <div style={ { fontSize: 13, color: C.text } }>{ item.text }</div>
                                            <div style={ { fontSize: 11, color: C.textMuted } }>{ item.time }</div>
                                        </div>
                                    ) ) }
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Left border: 2px lime. Dots: 20px circle on border. Used in contact detail panel.</div>
                            </div>

                            {/* Bulk Selection + Actions */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Bulk Selection + Action Bar</h4>
                                <div style={ { background: C.lime, borderRadius: 10, padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 } }>
                                    <span style={ { fontSize: 13, fontWeight: 600, color: C.primary } }>3 selected</span>
                                    <div style={ { display: 'flex', gap: 8 } }>
                                        <Button variant="secondary" glyph={ false } style={ { padding: '6px 12px', borderRadius: 8, border: `1px solid ${C.primary}`, background: '#fff', fontSize: 12, cursor: 'pointer' } }>Tag</Button>
                                        <Button variant="secondary" glyph={ false } style={ { padding: '6px 12px', borderRadius: 8, border: '1px solid #374151', background: '#fff', color: '#374151', fontSize: 12, cursor: 'pointer' } }>Delete</Button>
                                        <Button variant="secondary" glyph={ false } style={ { padding: '6px 12px', borderRadius: 8, border: `1px solid ${C.primary}`, background: '#fff', fontSize: 12, cursor: 'pointer' } }>Export</Button>
                                    </div>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2 } }>Appears above table when checkboxes selected. Lime bg bar. Actions: Tag, Delete, Export. Dismiss: deselect all.</div>
                            </div>

                            {/* Hub Navigation Grid */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Hub Navigation Grid (SEO style)</h4>
                                <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 } }>
                                    { [
                                        { icon: '📝', label: 'Blog SEO', desc: 'AI audit for 108 posts' },
                                        { icon: '📄', label: 'Site Pages', desc: '37 public pages' },
                                        { icon: '🛒', label: 'Products', desc: 'Product schema' },
                                        { icon: '⚙️', label: 'System', desc: 'noindex monitoring' },
                                    ].map( ( item, i ) => (
                                        <div key={ i } style={ { padding: '12px', border: `1.5px solid ${C.lime}`, borderRadius: 12, cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center' } }>
                                            <span style={ { fontSize: 20 } }>{ item.icon }</span>
                                            <div><div style={ { fontSize: 13, fontWeight: 600 } }>{ item.label }</div><div style={ { fontSize: 11, color: C.text2 } }>{ item.desc }</div></div>
                                        </div>
                                    ) ) }
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Card grid with emoji icon + title + description. Lime border, 12px radius. Hover: border → black ink.</div>
                            </div>

                            {/* Inline Edit */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Inline Edit (Click-to-Edit)</h4>
                                <div style={ { border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' } }>
                                    <div style={ { display: 'flex', alignItems: 'center', padding: '10px 14px', borderBottom: `1px solid ${C.border}` } }>
                                        <span style={ { flex: 1, fontSize: 13 } }>Rahul Sharma</span>
                                        <span style={ { fontSize: 11, color: C.textMuted } }>click to edit</span>
                                    </div>
                                    <div style={ { display: 'flex', alignItems: 'center', padding: '6px 10px', background: 'var(--warning-bg)', borderBottom: `1px solid ${C.border}` } }>
                                        <input type="text" aria-label="Contact name (specimen)" defaultValue="Priya Patel" style={ { flex: 1, height: 32, border: `1.5px solid ${C.lime}`, borderRadius: 8, padding: '0 8px', fontSize: 13 } } readOnly />
                                        <span style={ { marginLeft: 8, fontSize: 11, color: C.textMuted } }>↵ save · Esc cancel</span>
                                    </div>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Click cell → input appears. Neutral background while editing. Enter saves, Escape cancels.</div>
                            </div>

                            {/* Tag System */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Tag System</h4>
                                <div style={ { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 } }>
                                    { [
                                        { label: 'VIP', color: '#1a1a1a' },
                                        { label: 'Customer', color: '#1a1a1a' },
                                        { label: 'Lead', color: '#1a1a1a' },
                                        { label: 'Partner', color: '#34d399' },
                                    ].map( ( tag, i ) => (
                                        <span key={ i } style={ { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: tag.color, color: '#fff' } }>
                                            { tag.label } <span style={ { cursor: 'pointer', opacity: 0.7 } }>✕</span>
                                        </span>
                                    ) ) }
                                    <Button variant="secondary" glyph={ false } style={ { padding: '3px 10px', borderRadius: 10, fontSize: 11, border: `1px dashed ${C.borderDark}`, background: 'transparent', color: C.text2, cursor: 'pointer' } }>+ Add</Button>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2 } }>Colored pills with remove ✕. Add button: dashed border. Popover menu for tag selection. Colors from TAG_COLORS map.</div>
                            </div>

                            {/* Detail Side Panel */ }
                            <div className="inner-card">
                                <h4 style={ { margin: '0 0 12px', fontSize: 15, fontWeight: 600 } }>Detail Side Panel</h4>
                                <div style={ { display: 'flex', border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', height: 160 } }>
                                    <div style={ { flex: 1, padding: 12, fontSize: 12, color: C.text2 } }>
                                        <div style={ { marginBottom: 4 } }>← Table content</div>
                                        <div style={ { height: 8, width: '80%', background: '#f5f5f5', borderRadius: 3, marginBottom: 6 } } />
                                        <div style={ { height: 8, width: '60%', background: '#f5f5f5', borderRadius: 3, marginBottom: 6 } } />
                                        <div style={ { height: 8, width: '70%', background: '#f5f5f5', borderRadius: 3 } } />
                                    </div>
                                    <div style={ { width: 180, borderLeft: `1px solid ${C.border}`, padding: 12, background: C.bg2 } }>
                                        <div style={ { fontSize: 12, fontWeight: 600, marginBottom: 8 } }>Contact Detail</div>
                                        <div style={ { fontSize: 11, color: C.text2, lineHeight: 2 } }>
                                            Name: Rahul<br />Phone: +91...<br />Email: r@...<br />Tags: VIP
                                        </div>
                                    </div>
                                </div>
                                <div style={ { fontSize: 11, color: C.text2, marginTop: 8 } }>Right panel slides in on row click. Width: 320-400px. Close: ✕ button or click outside. #f9fafb bg.</div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              36. STATUS PILLS (message / delivery / job states)
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>36. Status Pills</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Distinct hues per state so delivery/job status is readable at a glance. Use <code style={ { background: '#f3f4f6', padding: '1px 5px', borderRadius: 4 } }>{ '<span class="status-pill status-delivered">' }</code> or the tokens from <code style={ { background: '#f3f4f6', padding: '1px 5px', borderRadius: 4 } }>design-tokens.ts → status</code>.</p>
                        <div style={ { display: 'flex', gap: 10, flexWrap: 'wrap' } }>
                            { ( [ 'sent', 'delivered', 'read', 'pending', 'queued', 'failed' ] as const ).map( ( k ) => (
                                <span key={ k } style={ {
                                    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '3px 10px',
                                    borderRadius: 9999, fontSize: 12, fontWeight: 600,
                                    color: STATUS[ k ].fg, background: STATUS[ k ].bg,
                                } }>
                                    <span style={ { width: 6, height: 6, borderRadius: '50%', background: STATUS[ k ].solid } } />
                                    { k.charAt( 0 ).toUpperCase() + k.slice( 1 ) }
                                </span>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              37. FOCUS & ACCESSIBILITY
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>37. Focus &amp; Accessibility</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Keyboard focus shows a clear ring via <code style={ { background: '#f3f4f6', padding: '1px 5px', borderRadius: 4 } }>:focus-visible</code> (mouse clicks don&apos;t). Tab through these to see it.</p>
                        <div style={ { display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 } }>
                            <Button variant="primary" size="sm" glyph={ false } className="btn btn-primary btn-md">Tab to me</Button>
                            <Button variant="secondary" size="sm" glyph={ false } className="btn btn-secondary btn-md">And me</Button>
                            <WorkspaceSearchField label="Search focus example" value={ sampleFocusSearch } onChange={ setSampleFocusSearch } style={ { maxWidth: 320 } } />
                        </div>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 } }>
                            { [
                                { label: 'Focus ring (lime)', val: '--focus-ring' },
                                { label: 'Focus ring (strong)', val: '--focus-ring-strong' },
                                { label: 'Min tap target', val: '--tap-target → 44px' },
                                { label: 'Contrast', val: 'WCAG AA (4.5:1 text)' },
                                { label: 'Reduced motion', val: 'prefers-reduced-motion' },
                                { label: 'Labels', val: 'aria-label on icon buttons' },
                            ].map( ( a, i ) => (
                                <div key={ i } style={ { background: C.bg2, borderRadius: 12, padding: '12px 14px' } }>
                                    <div style={ { fontSize: 13, fontWeight: 600, color: C.text } }>{ a.label }</div>
                                    <code style={ { fontSize: 11, color: C.text2 } }>{ a.val }</code>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              38. ELEVATION & Z-INDEX
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>38. Elevation &amp; Z-Index</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 } }>
                            <div>
                                <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12 } }>Shadows</h3>
                                <div style={ { display: 'flex', gap: 16, flexWrap: 'wrap' } }>
                                    { [
                                        { l: 'sm', s: '0 1px 2px rgba(0,0,0,0.04)' },
                                        { l: 'md', s: '0 2px 8px rgba(0,0,0,0.06)' },
                                        { l: 'lg', s: '0 4px 12px rgba(0,0,0,0.08)' },
                                        { l: 'xl', s: '0 8px 24px rgba(0,0,0,0.12)' },
                                    ].map( ( e ) => (
                                        <div key={ e.l } style={ { textAlign: 'center' } }>
                                            <div style={ { width: 72, height: 56, borderRadius: 12, background: '#fff', boxShadow: e.s, border: '1px solid #f0f0f0' } } />
                                            <div style={ { fontSize: 11, color: C.text2, marginTop: 6 } }>shadow-{ e.l }</div>
                                        </div>
                                    ) ) }
                                </div>
                            </div>
                            <div>
                                <h3 style={ { fontSize: 15, fontWeight: 600, marginBottom: 12 } }>Z-Index Scale</h3>
                                <div style={ { fontSize: 13, lineHeight: 1.9, color: '#374151' } }>
                                    { [
                                        [ 'dropdown', 1000 ], [ 'sticky', 1100 ], [ 'header', 1200 ], [ 'drawer', 1300 ],
                                        [ 'modal-backdrop', 1400 ], [ 'modal', 1410 ], [ 'popover', 1500 ], [ 'toast', 1600 ], [ 'tooltip', 1700 ],
                                    ].map( ( [ name, z ] ) => (
                                        <div key={ name } style={ { display: 'flex', justifyContent: 'space-between', maxWidth: 240, borderBottom: '1px solid #f3f4f6', padding: '2px 0' } }>
                                            <code style={ { fontSize: 12 } }>--z-{ name }</code>
                                            <span style={ { fontSize: 12, fontWeight: 600 } }>{ z }</span>
                                        </div>
                                    ) ) }
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              39. MOTION & EASING
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { marginBottom: 56 } }>
                        <h2 style={ { fontSize: 22, fontWeight: 700, color: C.primary, margin: '0 0 8px' } }>39. Motion &amp; Easing</h2>
                        <p style={ { fontSize: 14, color: C.text2, marginBottom: 20 } }>Short, purposeful transitions. All motion is disabled automatically when the OS requests <code style={ { background: '#f3f4f6', padding: '1px 5px', borderRadius: 4 } }>prefers-reduced-motion</code>.</p>
                        <div style={ { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 } }>
                            { [
                                { l: 'fast', v: '0.1s ease', use: 'Hover/press feedback' },
                                { l: 'normal', v: '0.15s ease', use: 'Most UI transitions' },
                                { l: 'slow', v: '0.25s ease-out', use: 'Panels, modals, drawers' },
                                { l: 'ease-out', v: 'cubic-bezier(.16,1,.3,1)', use: 'Enter animations' },
                                { l: 'ease-in-out', v: 'cubic-bezier(.4,0,.2,1)', use: 'Move/resize' },
                            ].map( ( m, i ) => (
                                <div key={ i } style={ { background: C.bg2, borderRadius: 12, padding: '12px 14px' } }>
                                    <div style={ { fontSize: 13, fontWeight: 600, color: C.text } }>{ m.l }</div>
                                    <code style={ { fontSize: 11, color: C.text2, display: 'block', margin: '2px 0' } }>{ m.v }</code>
                                    <div style={ { fontSize: 11, color: C.text2 } }>{ m.use }</div>
                                </div>
                            ) ) }
                        </div>
                    </section>

                    {/* ═══════════════════════════════════════════════════════════════
              FOOTER SUMMARY
          ═══════════════════════════════════════════════════════════════ */}
                    <section style={ { background: C.bg2, border: `2px solid ${C.lime}`, borderRadius: 16, padding: 24 } }>
                        <h2 style={ { fontSize: 18, fontWeight: 700, color: C.primary, margin: '0 0 16px' } }>📋 Quick Reference Summary</h2>
                        <div style={ { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 20 } }>
                            <div>
                                <strong style={ { fontSize: 13, display: 'block', marginBottom: 8 } }>Colors</strong>
                                <div style={ { fontSize: 12, lineHeight: 2, color: '#374151' } }>
                                    Primary: { colors.primary }<br />
                                    Lime: { colors.lime }<br />
                                    Danger: { colors.danger }<br />
                                    BG: { colors.bg } / { colors.bgSecondary }
                                </div>
                            </div>
                            <div>
                                <strong style={ { fontSize: 13, display: 'block', marginBottom: 8 } }>Dimensions</strong>
                                <div style={ { fontSize: 12, lineHeight: 2, color: '#374151' } }>
                                    Button radius: 13px<br />
                                    Touch target: 44px<br />
                                    Border: 1.5px<br />
                                    Max width: 1400px
                                </div>
                            </div>
                            <div>
                                <strong style={ { fontSize: 13, display: 'block', marginBottom: 8 } }>Typography</strong>
                                <div style={ { fontSize: 12, lineHeight: 2, color: '#374151' } }>
                                    Font: Inter<br />
                                    H1: 28px / 700<br />
                                    Body: 14px / 400<br />
                                    Caption: 12px / 600
                                </div>
                            </div>
                            <div>
                                <strong style={ { fontSize: 13, display: 'block', marginBottom: 8 } }>Key Rules</strong>
                                <div style={ { fontSize: 12, lineHeight: 2, color: '#374151' } }>
                                    1 primary CTA/section<br />
                                    Confirm destructive<br />
                                    Skeleton for loading<br />
                                    16px input on mobile
                                </div>
                            </div>
                        </div>
                    </section>
                    </div>

                </div>
            </div>
    );

    if ( embedded ) return body;
    return (
        <Layout user={ user } onSignOut={ signOut }>
            <SEO title="Design Reference | WECARE.DIGITAL" description="Complete design system reference" noindex={ true } />
            { body }
        </Layout>
    );
};

export default DesignReferencePage;
