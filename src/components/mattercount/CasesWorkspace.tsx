/**
 * MatterCount cases: keep an energy assessment with its evidence and checks, in numbered versions.
 *
 * Local cases remain open to everyone with no sign-in or network call. The optional private
 * CloudCasesPanel saves explicit snapshots after customer sign-in.
 *
 *  - Every figure is recomputed in the browser from the saved inputs (src/lib/mattercount).
 *  - Evidence is an index: file name, SHA-256 of the file, where a value appears and the passage.
 *    The file itself is only read in the browser to compute the checksum. A checksum shows the
 *    bytes are unchanged; it does not show the document is genuine.
 *  - "Confirmed" is the user's own statement. Nobody else has reviewed it.
 *  - Blank stays UNKNOWN. Emissions stay UNKNOWN until a reviewed factor exists.
 *
 * Built only from the shared foundation: ui/Button, ui/ActionLink, ui/Select, ui/ContextualFeedback,
 * the public form-field skin (data-public-form-field) and the MatterCount report/table components.
 */
import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import { ConfirmProvider } from '../../contexts/ConfirmContext';
import CloudCasesPanel from './CloudCasesPanel';
import CloudRecordsPanel from './CloudRecordsPanel';
import DocumentReview from './DocumentReview';
import type {EstimateForm} from '../../lib/mattercount/factorEstimate';
import type { RebuiltRecord } from '../../lib/mattercount/recordModel';
import ActionLink from '../ui/ActionLink';
import { MATTERCOUNT_TOOLS } from '../../content/mattercountTools';
import Button from '../ui/Button';
import ContextualFeedback from '../ui/ContextualFeedback';
import Select from '../ui/Select';
import AssessmentReport from './AssessmentReport';
import GlTable from './GlTable';
import MatterCountStyles from './MatterCountStyles';
import { exportCsv, exportFileName, exportJson, MAX_IMPORT_CHARS } from '../../lib/mattercount/exports';
import type { ReportModel } from '../../lib/mattercount/report';
import {
  CASE_SCHEMA_VERSION, caseFileName, confirmationSummary, FACT_LABELS, FACT_STATES, fileSha256, keyInputs,
  MAX_CASE_FILE_CHARS, MAX_EVIDENCE, MAX_EVIDENCE_FILE_BYTES, MAX_VERSIONS, modelFromRecord, newEvidenceId,
  parseCaseFile, recordFromModel,
} from '../../lib/mattercount/caseModel';
import type { CaseFile, CaseVersion, Confirmation, EvidenceRow, FactState } from '../../lib/mattercount/caseModel';

type Notice = { ok: boolean; title: string; detail?: string } | null;

const download = ( name: string, mime: string, text: string ): void => {
  const url = URL.createObjectURL( new Blob( [ text ], { type: `${ mime };charset=utf-8` } ) );
  const a = document.createElement( 'a' );
  a.href = url;
  a.download = name;
  document.body.appendChild( a );
  a.click();
  a.remove();
  URL.revokeObjectURL( url );
};

const when = ( iso: string ): string => ( iso ? iso.slice( 0, 16 ).replace( 'T', ' ' ) + ' UTC' : '' );

const NoticeView: React.FC<{ notice: Notice }> = ( { notice } ) => notice
  ? <ContextualFeedback kind={ notice.ok ? 'saved' : 'retry' } type={ notice.ok ? 'success' : 'error' } title={ notice.title } subtitle={ notice.detail } />
  : null;

const emptyDraft = { fileName: '', locator: '', passage: '', fieldId: '' };

interface CasesWorkspaceProps {
  onOpenCalculator?: () => void;
  pendingEstimate?: ReportModel | null;
  onClearEstimate?: () => void;
  pendingRecord?:RebuiltRecord['record']|null;
  onClearRecord?:()=>void;
  onOpenRecord?:(record:RebuiltRecord)=>void;
  onRecordsDisconnect?:()=>void;
  onEstimateActivity?:(f:EstimateForm)=>void;
}

const CasesWorkspace: React.FC<CasesWorkspaceProps> = ( { onOpenCalculator, pendingEstimate, onClearEstimate, pendingRecord, onClearRecord, onOpenRecord, onRecordsDisconnect, onEstimateActivity } ) => {
  const [ title, setTitle ] = React.useState( '' );
  const [ site, setSite ] = React.useState( '' );
  const [ model, setModel ] = React.useState<ReportModel | null>( null );
  const [ evidence, setEvidence ] = React.useState<EvidenceRow[]>( [] );
  const [ confirmations, setConfirmations ] = React.useState<Record<string, Confirmation>>( {} );
  const [ versions, setVersions ] = React.useState<CaseVersion[]>( [] );
  const [ openVersion, setOpenVersion ] = React.useState( 0 );
  const [ dirty, setDirty ] = React.useState( false );
  const [ cloudCaseId, setCloudCaseId ] = React.useState<string|null>( null );
  const [ cloudLoaded, setCloudLoaded ] = React.useState( false );
  const latestDirty = React.useRef( false );
  React.useEffect( () => { latestDirty.current = dirty; }, [ dirty ] );
  const [ notice, setNotice ] = React.useState<Notice>( null );
  const [ draft, setDraft ] = React.useState( emptyDraft );
  const fileRead = React.useRef( 0 );
  const [ checkingFile, setCheckingFile ] = React.useState( false );
  const [ draftFile, setDraftFile ] = React.useState<{ sha256: string; size: number } | null>( null );
  const [ showReport, setShowReport ] = React.useState( false );
  const reportHeading = React.useRef<HTMLHeadingElement | null>( null );
  const caseHeading = React.useRef<HTMLHeadingElement | null>( null );

  const inputs = React.useMemo( () => ( model ? keyInputs( model ) : [] ), [ model ] );
  const summary = React.useMemo( () => confirmationSummary( inputs, confirmations ), [ inputs, confirmations ] );
  const latest = versions[ versions.length - 1 ];
  const latestIssued = Boolean( latest?.issuedAt );
  const linkedChecks = inputs.filter( input => {
    const check = confirmations[ input.fieldId ];
    return check?.state === 'CONFIRMED' && evidence.some( source => source.id === check.evidenceId );
  } ).length;

  // Warn before the tab closes with work that is not in a downloaded file. No storage is used.
  React.useEffect( () => {
    if ( !dirty ) return undefined;
    const warn = ( e: BeforeUnloadEvent ) => { e.preventDefault(); };
    window.addEventListener( 'beforeunload', warn );
    return () => window.removeEventListener( 'beforeunload', warn );
  }, [ dirty ] );

  const focusCase = (): void => { window.setTimeout( () => caseHeading.current?.focus(), 0 ); };

  const loadVersion = ( file: CaseFile, index: number ): boolean => {
    const v = file.versions[ index ];
    const built = modelFromRecord( v.record, new Date().toISOString() );
    if ( !built.ok ) { setNotice( { ok: false, title: `Version ${ v.version } could not be opened.`, detail: built.message } ); return false; }
    setModel( built.model );
    setEvidence( v.evidence );
    setConfirmations( v.confirmations );
    setOpenVersion( v.version );
    setShowReport( false );
    setDirty( false );
    setNotice( { ok: true, title: `Version ${ v.version } opened.`, detail: [ 'Every figure was recomputed from its saved inputs.', ...built.warnings ].join( ' ' ) } );
    return true;
  };

  const readFile = ( e: React.ChangeEvent<HTMLInputElement>, max: number, use: ( text: string ) => void ): void => {
    const file = e.target.files?.[ 0 ];
    e.target.value = '';
    if ( !file ) return;
    if ( file.size > max * 4 ) { setNotice( { ok: false, title: 'The file is too large.' } ); return; }
    file.text().then( use ).catch( () => setNotice( { ok: false, title: 'The file could not be read.' } ) );
  };

  const resetEvidenceDraft = (): void => {
    fileRead.current += 1;
    setCheckingFile( false );
    setDraft( emptyDraft );
    setDraftFile( null );
  };

  const applyEstimate = ( estimate: ReportModel, keepCase: boolean, detail = '' ): void => {
    setModel( estimate );
    setConfirmations( {} );
    setShowReport( false );
    setDirty( true );
    resetEvidenceDraft();
    if ( !keepCase ) {
      setCloudCaseId( null ); setCloudLoaded( false );
      setTitle( estimate.header.projectName || 'Energy assessment' );
      setSite( estimate.header.siteLabel || '' );
      setEvidence( [] );
      setOpenVersion( 0 );
    }
    setNotice( { ok: true, title: 'Estimate added to case.', detail } );
    focusCase();
  };

  const onStartFromCalculator = ( e: React.ChangeEvent<HTMLInputElement> ): void => readFile( e, MAX_IMPORT_CHARS, ( text ) => {
    const built = modelFromRecord( text, new Date().toISOString() );
    if ( !built.ok ) { setNotice( { ok: false, title: 'The calculator file could not be used.', detail: built.message } ); return; }
    const keepCase = versions.length > 0;
    applyEstimate( built.model, keepCase, [ 'Figures recomputed from saved inputs.', keepCase ? 'Checks were cleared because the inputs changed.' : '', ...built.warnings ].filter( Boolean ).join( ' ' ) );
  } );

  const onUseEstimate = (): void => {
    if ( !pendingEstimate || dirty || checkingFile ) return;
    applyEstimate( pendingEstimate, model !== null, model ? 'Existing evidence and versions were kept. Check the new inputs before saving.' : 'Add evidence and check the inputs before saving.' );
    onClearEstimate?.();
  };

  const onOpenCase = ( e: React.ChangeEvent<HTMLInputElement> ): void => readFile( e, MAX_CASE_FILE_CHARS, ( text ) => {
    const out = parseCaseFile( text );
    if ( !out.ok ) { setNotice( { ok: false, title: 'The case file could not be opened.', detail: out.message } ); return; }
    if ( !loadVersion( out.file, out.file.versions.length - 1 ) ) return;
    setCloudCaseId( null ); setCloudLoaded( false );
    setTitle( out.file.title );
    setSite( out.file.siteLabel );
    setVersions( out.file.versions );
    resetEvidenceDraft();
    focusCase();
  } );

  const caseFile = ( list: CaseVersion[] ): CaseFile => ( { schemaVersion: CASE_SCHEMA_VERSION, title: title.trim(), siteLabel: site.trim(), versions: list } );

  const saveFile = ( list: CaseVersion[] ): void =>
    download( caseFileName( title ), 'application/json', `${ JSON.stringify( caseFile( list ), null, 2 ) }\n` );

  const onSaveVersion = (): void => {
    if ( !model ) return;
    if ( !title.trim() ) { setNotice( { ok: false, title: 'Add a title for this case.' } ); return; }
    if ( versions.length >= MAX_VERSIONS ) { setNotice( { ok: false, title: `A case file holds up to ${ MAX_VERSIONS } versions.`, detail: 'Start a new case from the latest calculator file.' } ); return; }
    const next: CaseVersion = {
      version: versions.length + 1,
      savedAt: new Date().toISOString(),
      issuedAt: '',
      headline: model.headline,
      record: recordFromModel( model ),
      evidence,
      confirmations,
    };
    const list = [ ...versions, next ];
    setVersions( list );
    setOpenVersion( next.version );
    setDirty( false );
    saveFile( list );
    setNotice( { ok: true, title: `Version ${ next.version } saved to your case file.`, detail: 'The file was downloaded to your device. Open it here next time to continue.' } );
  };

  const onIssue = (): void => {
    if ( !latest || dirty || openVersion !== latest.version ) return;
    const list = versions.map( ( v ) => ( v.version === latest.version ? { ...v, issuedAt: new Date().toISOString() } : v ) );
    setVersions( list );
    saveFile( list );
    setNotice( { ok: true, title: `Version ${ latest.version } is marked as issued.`, detail: 'The updated case file was downloaded. Later edits become a new version and leave this one unchanged.' } );
  };

  const onEvidenceFile = async ( e: React.ChangeEvent<HTMLInputElement> ): Promise<void> => {
    const file = e.target.files?.[ 0 ];
    e.target.value = '';
    if ( !file ) return;
    const request = ++fileRead.current;
    setDraftFile( null );
    if ( file.size > MAX_EVIDENCE_FILE_BYTES ) {
      setCheckingFile( false );
      setNotice( { ok: false, title: 'That file is larger than 50 MB.', detail: 'Type the document name instead, without choosing a file.' } );
      return;
    }
    setCheckingFile( true );
    try {
      const sha256 = await fileSha256( file );
      if ( request !== fileRead.current ) return;
      setDraft( d => ( { ...d, fileName: file.name.slice( 0, 200 ) } ) );
      setDraftFile( { sha256, size: file.size } );
    } catch {
      if ( request === fileRead.current ) setNotice( { ok: false, title: 'The file could not be read in your browser.' } );
    } finally {
      if ( request === fileRead.current ) setCheckingFile( false );
    }
  };

  const addEvidence = (): void => {
    if ( checkingFile ) return;
    if ( !draft.fileName.trim() ) { setNotice( { ok: false, title: 'Choose a file or type a document name.' } ); return; }
    setEvidence( ( rows ) => [ ...rows, {
      id: newEvidenceId( rows ),
      fileName: draft.fileName.trim(),
      sha256: draftFile?.sha256 ?? '',
      sizeBytes: draftFile?.size ?? 0,
      fieldId: draft.fieldId,
      sourceLocator: draft.locator.trim(),
      passage: draft.passage.trim(),
    } ] );
    setDraft( emptyDraft );
    setDraftFile( null );
    setDirty( true );
    setNotice( null );
  };

  const removeEvidence = ( id: string ): void => {
    setEvidence( ( rows ) => rows.filter( ( r ) => r.id !== id ) );
    setConfirmations( ( c ) => Object.fromEntries( Object.entries( c ).map( ( [ k, v ] ) => [ k, v.evidenceId === id ? { ...v, evidenceId: '' } : v ] ) ) );
    setDirty( true );
  };

  const setCheck = ( fieldId: string, patch: Partial<Confirmation> ): void => {
    setConfirmations( ( c ) => ( { ...c, [ fieldId ]: { ...( c[ fieldId ] ?? { state: 'PROPOSED' as FactState, evidenceId: '', note: '' } ), ...patch } } ) );
    setDirty( true );
  };

  const onNewCase = (): void => {
    setCloudCaseId( null ); setCloudLoaded( false );
    resetEvidenceDraft();
    setTitle( '' ); setSite( '' ); setModel( null ); setEvidence( [] ); setConfirmations( {} );
    setVersions( [] ); setOpenVersion( 0 ); setDirty( false ); setNotice( null ); setShowReport( false );
  };

  const savedCloudCase = !dirty && latest && openVersion === latest.version ? caseFile( versions ) : null;
  const latestCloudCase = React.useRef<CaseFile|null>( null );
  React.useEffect( () => { latestCloudCase.current = savedCloudCase; }, [ savedCloudCase ] );
  const openCloudCase = ( file: CaseFile, id: string ): boolean => {
    if ( latestDirty.current || !loadVersion( file, file.versions.length - 1 ) ) return false;
    setTitle( file.title ); setSite( file.siteLabel ); setVersions( file.versions );
    setCloudCaseId( id ); setCloudLoaded( true ); resetEvidenceDraft(); focusCase();
    return true;
  };
  const bindCloudCase = ( id: string, file: CaseFile ): void => {
    if ( JSON.stringify( latestCloudCase.current ) === JSON.stringify( file ) ) setCloudCaseId( id );
  };
  const disconnectCloud = (): void => {
    if ( cloudLoaded ) onNewCase();
    else setCloudCaseId( null );
  };

  const evidenceOptions = [ { value: '', label: 'None' }, ...evidence.map( ( r ) => ( { value: r.id, label: `${ r.id }: ${ r.fileName }` } ) ) ];
  const inputOptions = [ { value: '', label: 'Not linked to one input' }, ...inputs.map( ( i ) => ( { value: i.fieldId, label: `${ i.section }: ${ i.label }` } ) ) ];
  const stateOptions = FACT_STATES.map( ( s ) => ( { value: s, label: FACT_LABELS[ s ] } ) );

  return (
    <div className="gl-wrap" data-gl-tool="cases">
      <MatterCountStyles />
      <section className="gl-intro" aria-labelledby="mc-open-case">
        <h2 id="mc-open-case">Assessment cases</h2>
        { pendingEstimate && (
          <section className="gl-estimate-transfer gl-no-print" aria-labelledby="mc-transfer-title">
            <h2 id="mc-transfer-title">Energy estimate ready</h2>
            <p>{ pendingEstimate.header.projectName } · { pendingEstimate.headline }</p>
            { dirty && <p className="gl-hint">Save the current draft before using a different estimate.</p> }
            <div className="gl-actions">
              <Button variant="primary" onClick={ onUseEstimate } disabled={ dirty || checkingFile }>{ model ? 'Use estimate in this case' : 'Start case from estimate' }</Button>
              <Button variant="secondary" onClick={ onClearEstimate }>Dismiss estimate</Button>
            </div>
          </section>
        ) }
        <div className="gl-grid gl-no-print">
          <div className="gl-field">
            <div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-start" className="gl-label">New case from a calculator file (JSON)</label>
            <input id="mc-start" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onStartFromCalculator } /></div>
          </div>
          <div className="gl-field">
            <div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-open" className="gl-label">Open a saved case file (JSON)</label>
            <input id="mc-open" className="gl-file" data-public-file-field="" type="file" accept="application/json,.json" onChange={ onOpenCase } /></div>
          </div>
        </div>
        <div className="gl-actions gl-no-print">
          <ActionLink variant="secondary" href={ MATTERCOUNT_TOOLS[ 0 ].href } onClick={ event => { if ( onOpenCalculator && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey ) { event.preventDefault(); onOpenCalculator(); } } }>Open the energy calculator</ActionLink>
        </div>
        { !model ? <NoticeView notice={ notice } /> : null }
      </section>

      <CloudCasesPanel savedCase={ savedCloudCase } caseId={ cloudCaseId } dirty={ dirty }
        onSaved={ bindCloudCase } onOpened={ openCloudCase } onDisconnect={ disconnectCloud } />
      <ConfirmProvider>
        <CloudRecordsPanel pendingRecord={pendingRecord} onClearRecord={onClearRecord} onOpenRecord={onOpenRecord} onDisconnect={onRecordsDisconnect} />
      </ConfirmProvider>

      <DocumentReview onEstimateActivity={onEstimateActivity}/>

      { model ? (
        <>
          <h2 tabIndex={ -1 } ref={ caseHeading }>{ title || 'Untitled case' }</h2>
          <p className="gl-hint" role="status">
            { openVersion ? `Version ${ openVersion } of ${ versions.length }.` : 'Not saved yet.' }
            { dirty ? ' You have changes that are not in your case file yet.' : '' }
          </p>
          <NoticeView notice={ notice } />

          <fieldset className="gl-fieldset"><legend>1. Case details</legend>
            <div className="gl-grid">
              <div className="gl-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-title">Title</label>
                <input id="mc-title" className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" placeholder="Title" maxLength={ 120 } value={ title } onChange={ ( e ) => { setTitle( e.target.value ); setDirty( true ); } } /></div>
              <div className="gl-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-site">Site or plant</label>
                <input id="mc-site" className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" placeholder="Site or plant" maxLength={ 120 } value={ site } onChange={ ( e ) => { setSite( e.target.value ); setDirty( true ); } } /></div>
            </div>
          </fieldset>

          <fieldset className="gl-fieldset"><legend>2. Result</legend>
            <p><strong>{ model.headline }</strong></p>
            <p className="gl-hint">{ model.status.sentence } Emissions are UNKNOWN: no registered, reviewed emission factor is available in this version.</p>
            <div className="gl-actions gl-no-print">
              <Button variant="secondary" onClick={ () => setShowReport( ( s ) => !s ) } aria-expanded={ showReport }>{ showReport ? 'Hide full report' : 'Show full report' }</Button>
            </div>
          </fieldset>
          { showReport ? (
            <AssessmentReport model={ model } headingRef={ reportHeading }
              onDownloadJson={ () => download( exportFileName( model, 'json' ), 'application/json', exportJson( model ) ) }
              onDownloadCsv={ () => download( exportFileName( model, 'csv' ), 'text/csv', exportCsv( model ) ) }
              onPrint={ printReport } onEdit={ () => setShowReport( false ) } />
          ) : null }

          <fieldset className="gl-fieldset"><legend>3. Evidence</legend>
            <p className="gl-hint">Choosing a file here only calculates its checksum on your device. Use private cloud cases to upload a matching PDF after saving.</p>
            <div className="gl-grid">
              <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-ev-file">Choose a file (optional)</label>
                <input id="mc-ev-file" className="gl-file" data-public-file-field="" type="file" onChange={ ( e ) => void onEvidenceFile( e ) } /></div>
                { checkingFile && <p className="gl-hint" role="status">Checking file…</p> }
                { draftFile ? <p className="gl-hint">Checksum { draftFile.sha256.slice( 0, 16 ) }…</p> : null }</div>
              <div className="gl-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-ev-name">Document name</label>
                <input id="mc-ev-name" className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" placeholder="Document name" maxLength={ 200 } value={ draft.fileName } onChange={ ( e ) => { fileRead.current += 1; setCheckingFile( false ); setDraftFile( null ); const fileName = e.target.value; setDraft( ( d ) => ( { ...d, fileName } ) ); } } /></div>
              <div className="gl-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-ev-loc">Where in the document</label>
                <input id="mc-ev-loc" className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" maxLength={ 200 } placeholder="For example: page 2, row 3" value={ draft.locator } onChange={ ( e ) => setDraft( ( d ) => ( { ...d, locator: e.target.value } ) ) } /></div>
              <div className="gl-field">
                <Select label="Which input it supports (optional)" className="gl-input" menuClassName="public-checkout-select" value={ draft.fieldId } options={ inputOptions } onChange={ ( v ) => setDraft( ( d ) => ( { ...d, fieldId: v } ) ) } /></div>
            </div>
            <div className="gl-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-ev-pass">The passage or figure as it appears</label>
              <textarea id="mc-ev-pass" className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" placeholder="The passage or figure as it appears" rows={ 3 } maxLength={ 1000 } value={ draft.passage } onChange={ ( e ) => setDraft( ( d ) => ( { ...d, passage: e.target.value } ) ) } /></div>
            <div className="gl-actions"><Button variant="secondary" onClick={ addEvidence } disabled={ checkingFile || evidence.length >= MAX_EVIDENCE }>Add evidence</Button></div>
            { evidence.length > 0 ? (
              <GlTable<EvidenceRow> label="Evidence" data={ evidence } columns={ [
                { header: 'Id', rowHeader: true, render: ( r ) => r.id },
                { header: 'Document', render: ( r ) => r.fileName },
                { header: 'Checksum', render: ( r ) => ( r.sha256 ? `${ r.sha256.slice( 0, 12 ) }…` : 'No file chosen' ) },
                { header: 'Where', render: ( r ) => r.sourceLocator || 'Not given' },
                { header: 'Passage', render: ( r ) => r.passage || 'Not given' },
                { header: 'Action', render: ( r ) => <Button variant="ghost" size="sm" onClick={ () => removeEvidence( r.id ) } ariaLabel={ `Remove evidence ${ r.id }` }>Remove</Button> },
              ] } />
            ) : <p className="gl-hint">No evidence recorded yet.</p> }
          </fieldset>

          <fieldset className="gl-fieldset"><legend>4. Check each input</legend>
            <p className="gl-hint" role="status">
              { summary.counts.CONFIRMED } of { summary.total } inputs marked confirmed, { linkedChecks } with linked evidence. { summary.open } still open
              ({ summary.counts.PROPOSED } not checked, { summary.counts.CONFLICT } with sources that disagree, { summary.counts.UNABLE } that cannot be confirmed).
            </p>
            <GlTable<typeof inputs[ number ]> label="Inputs to check" data={ inputs } columns={ [
              { header: 'Input', rowHeader: true, render: ( i ) => `${ i.section }: ${ i.label }` },
              { header: 'Value', render: ( i ) => i.value },
              { header: 'Status', render: ( i ) => (
                <Select ariaLabel={ `Status of ${ i.label }` } className="gl-input" menuClassName="public-checkout-select"
                  value={ confirmations[ i.fieldId ]?.state ?? 'PROPOSED' } options={ stateOptions }
                  onChange={ ( v ) => setCheck( i.fieldId, { state: v as FactState } ) } /> ) },
              { header: 'Evidence', render: ( i ) => (
                <Select ariaLabel={ `Evidence for ${ i.label }` } className="gl-input" menuClassName="public-checkout-select"
                  value={ confirmations[ i.fieldId ]?.evidenceId ?? '' } options={ evidenceOptions }
                  onChange={ ( v ) => setCheck( i.fieldId, { evidenceId: v } ) } /> ) },
              { header: 'Note', render: ( i ) => (
                <input aria-label={ `Note for ${ i.label }` } className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" placeholder="Note" maxLength={ 300 }
                  value={ confirmations[ i.fieldId ]?.note ?? '' } onChange={ ( e ) => setCheck( i.fieldId, { note: e.target.value } ) } /> ) },
            ] } />
          </fieldset>

          <fieldset className="gl-fieldset"><legend>5. Save and issue</legend>
            <p className="gl-hint">Keep the downloaded case file. Issuing records your own decision.</p>
            <div className="gl-actions">
              <Button variant="primary" onClick={ onSaveVersion }>Save version and download</Button>
              <Button variant="secondary" onClick={ onIssue } disabled={ !latest || dirty || latestIssued || openVersion !== latest.version }>Mark latest version as issued</Button>
              <Button variant="ghost" onClick={ onNewCase }>Start another case</Button>
            </div>
            { versions.length > 0 ? (
              <GlTable<CaseVersion> label="Versions" data={ [ ...versions ].reverse() } columns={ [
                { header: 'Version', rowHeader: true, render: ( v ) => `${ v.version }${ v.version === openVersion ? ' (open)' : '' }` },
                { header: 'Saved', render: ( v ) => when( v.savedAt ) },
                { header: 'Issued', render: ( v ) => ( v.issuedAt ? when( v.issuedAt ) : 'No' ) },
                { header: 'Result', render: ( v ) => v.headline || 'Not given' },
                { header: 'Action', render: ( v ) => ( v.version === openVersion ? 'Open' : (
                  <Button variant="ghost" size="sm" disabled={ dirty } onClick={ () => { loadVersion( caseFile( versions ), v.version - 1 ); focusCase(); } }>Open version { v.version }</Button> ) ) },
              ] } />
            ) : null }
            { dirty && versions.length > 0 ? <p className="gl-hint">Save your changes before opening another version.</p> : null }
          </fieldset>
        </>
      ) : null }
    </div>
  );
};

export default CasesWorkspace;
