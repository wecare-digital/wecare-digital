import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import Checkbox from '../components/ui/Checkbox';
import {
  PREVIEW_PAGES,
  PREVIEW_PROPOSALS,
  PREVIEW_WIDTHS,
  proposalCssFor,
} from '../design-preview/registry';

type Mode = 'before' | 'after' | 'side';

const MODES: { id: Mode; label: string }[] = [
  { id: 'before', label: 'Before' },
  { id: 'after', label: 'After' },
  { id: 'side', label: 'Side by side' },
];
const FRAME_HEIGHT = 900;

interface FrameProps {
  path: string;
  width: number;
  scale: number;
  css: string;
  label: string;
  section: string;
  reloadKey: string;
}

/** One real-route iframe. Injects `css` on load (same-origin) and scrolls to `section`. */
const PreviewFrame: React.FC<FrameProps> = ( { path, width, scale, css, label, section, reloadKey } ) => {
  const ref = useRef<HTMLIFrameElement>( null );

  const apply = useCallback( () => {
    let doc: Document | null = null;
    try { doc = ref.current?.contentDocument ?? null; } catch { doc = null; }
    if ( !doc ) return;
    doc.querySelectorAll( 'style[data-design-preview]' ).forEach( node => node.remove() );
    if ( css ) {
      const style = doc.createElement( 'style' );
      style.setAttribute( 'data-design-preview', '' );
      style.textContent = css;
      doc.head.appendChild( style );
    }
  }, [ css ] );

  const jump = useCallback( () => {
    if ( !section ) return;
    let doc: Document | null = null;
    try { doc = ref.current?.contentDocument ?? null; } catch { doc = null; }
    doc?.querySelector( section )?.scrollIntoView( { block: 'start' } );
  }, [ section ] );

  useEffect( () => { apply(); }, [ apply ] );
  useEffect( () => { jump(); }, [ jump ] );

  const onLoad = () => {
    apply();
    // The route hydrates after load, so wait briefly before scrolling to a section.
    window.setTimeout( () => { apply(); jump(); }, 600 );
  };

  return (
    <figure className="dp-frame-wrap" style={ { width: width * scale } }>
      <figcaption className="dp-frame-label">{ label } · { width }px</figcaption>
      <div className="dp-frame-clip" style={ { width: width * scale, height: FRAME_HEIGHT * scale } }>
        <iframe
          key={ reloadKey }
          ref={ ref }
          className="dp-frame"
          title={ `${label} preview of ${path}` }
          src={ path }
          onLoad={ onLoad }
          style={ { width, height: FRAME_HEIGHT, transform: `scale(${scale})` } }
        />
      </div>
    </figure>
  );
};

const DesignPreviewPage: React.FC = () => {
  const [ pageId, setPageId ] = useState( PREVIEW_PAGES[ 0 ].id );
  const [ widthId, setWidthId ] = useState<string>( '390' );
  const [ mode, setMode ] = useState<Mode>( 'after' );
  const [ proposalId, setProposalId ] = useState( PREVIEW_PROPOSALS[ 0 ].id );
  const [ section, setSection ] = useState( '' );
  const [ fit, setFit ] = useState( true );
  const [ available, setAvailable ] = useState( 1280 );
  const [ ready, setReady ] = useState( false );

  // Static export: read the query string on the client after mount.
  useEffect( () => {
    // Deferred to a frame so state is not set synchronously in the effect body.
    const raf = window.requestAnimationFrame( () => {
      const q = new URLSearchParams( window.location.search );
      const page = q.get( 'page' );
      if ( page && PREVIEW_PAGES.some( p => p.id === page ) ) setPageId( page );
      const w = q.get( 'w' );
      if ( w && PREVIEW_WIDTHS.some( x => x.id === w ) ) setWidthId( w );
      const m = q.get( 'mode' );
      if ( m === 'before' || m === 'after' || m === 'side' ) setMode( m );
      const proposal = q.get( 'proposal' );
      if ( proposal && PREVIEW_PROPOSALS.some( p => p.id === proposal ) ) setProposalId( proposal );
      setSection( q.get( 'section' ) || '' );
      setFit( q.get( 'fit' ) !== '0' );
      setReady( true );
    } );
    return () => window.cancelAnimationFrame( raf );
  }, [] );

  useEffect( () => {
    const measure = () => setAvailable( Math.max( 320, window.innerWidth - 32 ) );
    measure();
    window.addEventListener( 'resize', measure );
    return () => window.removeEventListener( 'resize', measure );
  }, [] );

  useEffect( () => {
    if ( !ready ) return;
    const q = new URLSearchParams( { page: pageId, w: widthId, mode, proposal: proposalId } );
    if ( section ) q.set( 'section', section );
    if ( !fit ) q.set( 'fit', '0' );
    window.history.replaceState( window.history.state, '', `${window.location.pathname}?${q.toString()}` );
  }, [ ready, pageId, widthId, mode, proposalId, section, fit ] );

  const page = PREVIEW_PAGES.find( p => p.id === pageId ) || PREVIEW_PAGES[ 0 ];
  const proposal = PREVIEW_PROPOSALS.find( p => p.id === proposalId ) || PREVIEW_PROPOSALS[ 0 ];
  const width = PREVIEW_WIDTHS.find( w => w.id === widthId )?.width || 390;
  const css = useMemo( () => proposalCssFor( proposal, page.path ), [ proposal, page.path ] );
  const frames = mode === 'side' ? 2 : 1;
  const needed = width * frames + ( frames - 1 ) * 16;
  const scale = fit && needed > available ? available / needed : 1;
  const sectionSelector = page.sections.some( s => s.selector === section ) ? section : '';

  return (
    <>
      <Head>
        <title>Design preview</title>
        <meta name="robots" content="noindex, nofollow" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <main className="dp-shell">
        <header className="dp-bar">
          <h1 className="dp-title">Design preview</h1>
          <div className="dp-field">
            <Select label="Page" value={ pageId } onChange={ id => { setPageId( id ); setSection( '' ); } }
              options={ PREVIEW_PAGES.map( p => ( { value: p.id, label: p.label } ) ) } />
          </div>
          <div className="dp-field">
            <Select label="Section" value={ sectionSelector } onChange={ setSection }
              options={ [ { value: '', label: 'Top of page' }, ...page.sections.map( s => ( { value: s.selector, label: s.label } ) ) ] } />
          </div>
          <div className="dp-field">
            <Select label="Proposal" value={ proposalId } onChange={ setProposalId }
              options={ PREVIEW_PROPOSALS.map( p => ( { value: p.id, label: p.title } ) ) } />
          </div>
          <div className="dp-group" role="group" aria-label="Width">
            { PREVIEW_WIDTHS.map( w => (
              <Button key={ w.id } size="sm" glyph={ false } variant={ w.id === widthId ? 'primary' : 'secondary' }
                aria-pressed={ w.id === widthId } onClick={ () => setWidthId( w.id ) }>{ w.label }</Button>
            ) ) }
          </div>
          <div className="dp-group" role="group" aria-label="Mode">
            { MODES.map( m => (
              <Button key={ m.id } size="sm" glyph={ false } variant={ m.id === mode ? 'primary' : 'secondary' }
                aria-pressed={ m.id === mode } onClick={ () => setMode( m.id ) }>{ m.label }</Button>
            ) ) }
          </div>
          <label className="dp-check">
            <Checkbox checked={ fit } onChange={ e => setFit( e.target.checked ) } />
            <span>Fit to screen</span>
          </label>
        </header>
        <p className="dp-note">
          { proposal.note } <a href={ proposal.prUrl } target="_blank" rel="noreferrer">{ proposal.title }</a>.
          Frames load the real route. Consent state is per browser, so clear site data to see the cookie banner.
        </p>
        { ready && (
          <div className="dp-stage">
            { ( mode === 'before' || mode === 'side' ) && (
              <PreviewFrame label="Before" path={ page.path } width={ width } scale={ scale } css=""
                section={ sectionSelector } reloadKey={ `b-${page.path}` } />
            ) }
            { ( mode === 'after' || mode === 'side' ) && (
              <PreviewFrame label="After" path={ page.path } width={ width } scale={ scale } css={ css }
                section={ sectionSelector } reloadKey={ `a-${page.path}` } />
            ) }
          </div>
        ) }
      </main>
      <style jsx global>{ `
        body{margin:0;background:var(--public-home-surface,#f4f5f2);font-family:var(--font-sans,system-ui,sans-serif);color:var(--public-text,#111)}
      ` }</style>
      <style jsx>{ `
        .dp-shell{padding:16px;display:grid;gap:12px}
        .dp-bar{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px}
        .dp-title{margin:0 12px 0 0;font-size:20px;font-weight:700;align-self:center}
        .dp-field{min-width:180px}
        .dp-group{display:flex;gap:6px;flex-wrap:wrap}
        .dp-check{display:flex;align-items:center;gap:8px;min-height:44px;font-size:14px}
        .dp-note{margin:0;font-size:14px;color:var(--public-muted,#555)}
        .dp-note a{color:var(--public-brand-green,#1b5e20);text-decoration:underline}
        .dp-stage{display:flex;gap:16px;align-items:flex-start;overflow-x:auto}
        .dp-frame-wrap{margin:0;flex:0 0 auto}
        .dp-frame-label{margin:0 0 6px;font-size:13px;font-weight:700}
        .dp-frame-clip{overflow:hidden;border:1px solid var(--public-hairline,#d7d9d2);border-radius:12px;background:#fff;box-sizing:content-box}
        .dp-frame{display:block;border:0;transform-origin:0 0;background:#fff}
      ` }</style>
    </>
  );
};

export default DesignPreviewPage;
