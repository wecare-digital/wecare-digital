import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import SearchMatchText from './SearchMatchText';
import type { LegalSection } from '../content/legal/types';
import { normalizeNavigationText, rankNavigation, contentSearchText } from '../lib/navigationSearch';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import { PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';
import { CONTENTS_ICON, CONTENTS_ICON_VIEW_BOX, ROW_CHEVRON_PATH, ROW_CHEVRON_VIEW_BOX, SUBNAV_ICON_PATH, SUBNAV_DOT_PATH, SUBNAV_ICON_VIEW_BOX } from '../lib/publicNavigationIcons';

/**
 * Renders a long legal document on the site's own type system.
 *
 * SELF-STYLING, like BrandBadge, RotatingHero and WorkflowTerminal: styled-jsx cannot
 * scope a composite component from its parent, so this owns every rule it needs.
 *
 * Classes are lgd- prefixed. The globally imported src/styles/*.css declares unscoped
 * rules for generic names and styled-jsx does not shield a page from them.
 *
 * The TABLE OF CONTENTS is not decoration. Terms is 57 sections and Privacy is 39; a
 * flat wall of numbered prose is unusable on a phone, which is where a privacy policy
 * actually gets opened. Native disclosure groups make nested sections reachable
 * without flattening every sub-clause into a long menu. The operative text stays visible.
 *
 * TYPE COMES OFF THE DESIGN CONTRACT, with one deliberate exception. The contract pins
 * exactly one body level at 20px/400 for marketing pages. That is too large for 42,000
 * characters of clauses: at 20px this document runs to a scroll depth nobody reaches.
 * Body here is 17px on a 68-character measure, which is inside the 45-75 the rest of
 * the site holds to. Headings still use the contract's rungs, so the page reads as part
 * of the same family. This is the one place a smaller body level is justified and it is
 * confined to this component.
 */

interface LegalDocumentProps {
  sections: LegalSection[];
  intro: string[];
  /** Optional customer-facing guidance above the contents. */
  notice?: React.ReactNode;
}

/** Turns policy references and the published support email into real links. */
const withLinks = ( text: string, keyBase: string ): React.ReactNode => {
  const parts = text.split( /(\/terms\/|\/privacy\/|one@wecare\.digital)/g );
  if ( parts.length === 1 ) return text;
  return parts.map( ( part, i ) => (
    part === '/terms/' || part === '/privacy/'
      ? <a key={ `${keyBase}-${i}` } className="lgd-inline-link" href={ part }>{ part === '/terms/' ? 'Terms of Service' : 'Privacy Policy' }</a>
      : part === 'one@wecare.digital'
        ? <a key={ `${keyBase}-${i}` } className="lgd-inline-link" href="mailto:one@wecare.digital">{ part }</a>
        : <React.Fragment key={ `${keyBase}-${i}` }>{ part }</React.Fragment>
  ) );
};



// Reuse the Blog/Shop five-slot sequence as a quiet number accent, not a
// coloured legal card. Subsections and filtered results retain their parent slot.
const indexAccent = ( section: LegalSection ): React.CSSProperties => {
  const slot = Number( section.number.split( '.' )[0] ) - 1;
  const palette = PUBLIC_SHELF_CARD_PALETTE[slot % PUBLIC_SHELF_CARD_PALETTE.length];
  return { '--lgd-index-accent': palette?.accent } as React.CSSProperties;
};

const LegalDocument: React.FC<LegalDocumentProps> = ( { sections, intro, notice } ) => {
  const topLevel = sections.filter( s => !s.number.includes( '.' ) );
  const navRef = useRef<HTMLElement>( null );
  const searchId = useId();
  const indexId = useId();
  const dialogId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>( null );
  // Mirrors dialogRef so render can read the element without touching a ref.
  const [ dialogEl, setDialogEl ] = useState<HTMLDialogElement | null>( null );
  const setDialogNode = useCallback( ( node: HTMLDialogElement | null ) => { dialogRef.current = node; setDialogEl( node ); }, [] );
  const shortcutRef = useRef<HTMLButtonElement>( null );
  const openGroupsRef = useRef<string[]>( [] );
  const restoreFocusRef = useRef( false );
  const readingAnchorRef = useRef<{ id: string; top: number } | null>( null );
  const [ panelOpen, setPanelOpen ] = useState( false );
  const [ slotHeight, setSlotHeight ] = useState( 0 );
  const [ activeId, setActiveId ] = useState( '' );
  const [ sectionQuery, setSectionQuery ] = useState( '' );
  const [ showContentsShortcut, setShowContentsShortcut ] = useState( false );
  const applySectionQuery = ( value: string ) => {
    setSectionQuery( value.slice( 0, 120 ) );
  };
  const searchTerm = normalizeNavigationText( sectionQuery );
  const sectionIndex = useMemo( () => sections.map( section => ( {
    section, label: section.heading,
    searchText: contentSearchText( [ section.number, section.heading, ...section.paragraphs ] ),
  } ) ), [ sections ] );
  const matches = useMemo( () => {
    if ( !searchTerm ) return [];
    // Clause numbers and fragment IDs are exact identifiers, not fuzzy words.
    const raw = sectionQuery.trim();
    const exactNumber = raw.match( /^(?:(?:section|clause)\s+)?(\d+(?:\.\d+)*)\.?$/i )?.[1];
    if ( exactNumber ) return sectionIndex.filter( item => item.section.number === exactNumber || item.section.number.startsWith( exactNumber + '.' ) ).map( item => item.section );
    const exactId = sectionIndex.find( item => item.section.id === raw.replace( /^#/, '' ) );
    if ( exactId ) return [ exactId.section ];
    return rankNavigation( sectionIndex, sectionQuery ).map( item => item.section );
  }, [ searchTerm, sectionQuery, sectionIndex ] );
  // A new query or clearing it must start at the top of the new list, not
  // inherit a previous scroll offset from the independently scrolling rail.
  useEffect( () => {
    const list = navRef.current?.querySelector<HTMLOListElement>( '.lgd-toc-list' );
    if ( list ) list.scrollTop = 0;
  }, [ sectionQuery, panelOpen ] );
  const activeGroup = sections.find( section => section.id === activeId )?.number.split( '.' )[0];
  const lastScrollGroup = useRef( '' );

  // Reveal the relevant subsection group for native fragment navigation.
  useEffect( () => {
    const revealDeepLink = () => {
      const id = window.location.hash.slice( 1 );
      const section = sections.find( item => item.id === id );
      setActiveId( section?.id ?? '' );
      if ( !section ) return;
      const parentNumber = section.number.split( '.' )[ 0 ];
      const parent = sections.find( item => item.number === parentNumber );
      if ( !parent ) return;
      const group = document.getElementById( `lgd-toc-group-${parent.id}` );
      if ( group instanceof HTMLDetailsElement ) group.open = true;
    };
    revealDeepLink();
    window.addEventListener( 'hashchange', revealDeepLink );
    return () => window.removeEventListener( 'hashchange', revealDeepLink );
  }, [ sections ] );

  // Track the visible reading line; never change the URL or scroll the article.
  useEffect( () => {
    let frame = 0;
    lastScrollGroup.current = '';
    const update = () => {
      frame = 0;
      const readingLine = 150;
      let current: LegalSection | undefined;
      for ( const section of sections ) {
        const element = document.getElementById( section.id );
        if ( element && element.getBoundingClientRect().top <= readingLine ) current = section;
        else if ( element ) break;
      }
      const last = sections[ sections.length - 1 ];
      const articleEnd = last ? document.getElementById( last.id )?.getBoundingClientRect().bottom : undefined;
      // The same shortcut is available throughout reading on desktop and mobile,
      // including when the desktop sticky rail is already visible.
      setShowContentsShortcut( !!current && ( articleEnd ?? 0 ) > readingLine );
      if ( !current ) { setActiveId( '' ); return; }
      setActiveId( current.id );
      const groupNumber = current.number.split( '.' )[0];
      if ( groupNumber !== lastScrollGroup.current ) {
        lastScrollGroup.current = groupNumber;
        const parent = sections.find( section => section.number === groupNumber );
        const group = parent && document.getElementById( `lgd-toc-group-${parent.id}` );
        if ( group instanceof HTMLDetailsElement && window.matchMedia( '(min-width: 1100px)' ).matches ) group.open = true;
      }
    };
    const schedule = () => { if ( !frame ) frame = window.requestAnimationFrame( update ); };
    window.addEventListener( 'scroll', schedule, { passive: true } );
    window.addEventListener( 'resize', schedule );
    schedule();
    return () => {
      window.cancelAnimationFrame( frame );
      window.removeEventListener( 'scroll', schedule );
      window.removeEventListener( 'resize', schedule );
    };
  }, [ sections, searchTerm ] );

  const rememberGroups = () => {
    openGroupsRef.current = Array.from( navRef.current?.querySelectorAll<HTMLDetailsElement>( 'details[open]' ) || [] ).map( item => item.id );
  };
  const closePanel = ( restoreFocus = true ) => {
    rememberGroups();
    restoreFocusRef.current = restoreFocus;
    if ( dialogRef.current?.open ) dialogRef.current.close();
    setPanelOpen( false );
  };
  const selectSection = ( event: React.MouseEvent<HTMLAnchorElement>, id: string ) => {
    // Keep native fragment history and modifier-click semantics in the inline list.
    if ( event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ) return;
    setActiveId( id );
    if ( !panelOpen ) return;
    event.preventDefault();
    closePanel( false );
    // Wait for the real list to return to its original slot, then follow the anchor.
    window.requestAnimationFrame( () => {
      if ( window.location.hash !== '#' + id ) window.location.hash = id;
      const target = document.getElementById( id );
      target?.scrollIntoView( { block: 'start', behavior: 'instant' } );
      target?.querySelector<HTMLElement>( 'h2,h3' )?.focus( { preventScroll: true } );
    } );
  };
  const openIndex = () => {
    const nav = navRef.current;
    if ( !nav ) return;
    const dialog = dialogRef.current;
    if ( !dialog || typeof dialog.showModal !== 'function' ) {
      // Older embedded browsers keep the accessible inline navigation.
      nav.scrollIntoView( { block: 'start', behavior: 'instant' } );
      nav.querySelector<HTMLInputElement>( 'input[type="search"]' )?.focus( { preventScroll: true } );
      return;
    }
    rememberGroups();
    const readingAnchor = document.getElementById( activeId );
    readingAnchorRef.current = readingAnchor ? { id: activeId, top: readingAnchor.getBoundingClientRect().top } : null;
    setSlotHeight( nav.getBoundingClientRect().height + parseFloat( getComputedStyle( nav ).marginBottom || '0' ) );
    setPanelOpen( true );
  };
  useEffect( () => {
    const nav = navRef.current;
    const dialog = dialogRef.current;
    if ( !nav ) return;
    for ( const group of nav.querySelectorAll<HTMLDetailsElement>( 'details' ) ) {
      if ( openGroupsRef.current.includes( group.id ) || group.id === 'lgd-toc-group-' + sections.find( section => section.number === activeGroup )?.id ) group.open = true;
    }
    if ( panelOpen && dialog ) {
      try { if ( !dialog.open ) dialog.showModal(); }
      catch { setPanelOpen( false ); return; }
      // Focus without scrolling the underlying reading position.
      nav.querySelector<HTMLInputElement>( 'input[type="search"]' )?.focus( { preventScroll: true } );
      if ( !searchTerm ) {
        const list = nav.querySelector<HTMLOListElement>( '.lgd-toc-list' );
        const current = list?.querySelector<HTMLElement>( '[aria-current="location"],.is-current' );
        if ( list && current ) list.scrollTop += current.getBoundingClientRect().top - list.getBoundingClientRect().top;
      }
    } else if ( restoreFocusRef.current ) {
      restoreFocusRef.current = false;
      const anchor = readingAnchorRef.current;
      const target = anchor && document.getElementById( anchor.id );
      if ( anchor && target ) window.scrollBy( { top: target.getBoundingClientRect().top - anchor.top, behavior: 'instant' } );
      readingAnchorRef.current = null;
      shortcutRef.current?.focus( { preventScroll: true } );
    }
  // The list moves only on opening/closing. Changes to search or reading position
  // must never reopen the modal or steal focus while someone is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ panelOpen ] );

  /**
   * HOW MANY ROWS THE CONTENTS RAIL HAS TO SPAN, counted from the children that actually
   * land in column 1.
   *
   * The rail used to declare grid-row:1/-1 in CSS, which looks right and is not. Line -1
   * resolves against the EXPLICIT row grid, and .lgd only ever declares
   * grid-template-columns - so the explicit row grid has a single line, -1 resolves back
   * to line 1, and "1 / -1" collapses to a one-row span. The rail then sat in row 1 and
   * its 740px height inflated that row, leaving "Last updated" alone at the top of it and
   * a measured 719px hole above the first paragraph. Every assertion still passed, because
   * the suite checked the reading column width and the deep-link offset but never the
   * vertical distance between two children.
   *
   * Counted rather than given a large magic span so it stays exact if the document grows:
   * one row per intro paragraph, the optional notice, and one row per section.
   *
   * THE LEADING +1 WAS THE "LAST UPDATED" LINE and went when that line did. Leaving it
   * would have spanned the rail one row further than the flow actually occupies, which is
   * the same off-by-one that produced the 719px hole in the first place - so the gap
   * assertion in legalcheck.js is the thing that proves this count is right, not reading it.
   */
  const columnOneRows =
    intro.length
    + ( notice ? 1 : 0 )
    + sections.length;

  // A single navigation tree moves into the native dialog. The measured slot
  // keeps the original document geometry while the dialog is open.
  const placeContents = ( contents: React.ReactElement ) => panelOpen && dialogEl
    ? createPortal( contents, dialogEl ) : contents;

  return (
    <div className="lgd">
      { intro.map( ( paragraph, i ) => (
        <p key={ `intro-${i}` } className="lgd-intro">{ withLinks( paragraph, `intro-${i}` ) }</p>
      ) ) }

      { notice && <div className="lgd-notice">{ notice }</div> }

      { /* gridRow is inline because it depends on the document's length, which CSS cannot
           count. Harmless below 1100px, where .lgd is not a grid and the property is
           ignored. */ }
      <div className="lgd-toc-slot" style={ { gridRow: `1 / span ${columnOneRows}`, ...( panelOpen ? { minHeight: slotHeight } : {} ) } }>
      { placeContents( <nav ref={ navRef } id={ indexId } className="lgd-toc" aria-label="Page contents">
        {/* Keep the search and bounded, always-available clause index together. */}
        <div className="lgd-toc-search">
          <div className="lgd-search-field" data-public-search-field="compact">
              <PublicSearchLabel>{ 'Search this page' }</PublicSearchLabel>
            <input id={ searchId } type="search" value={ sectionQuery } maxLength={ 120 } placeholder="Search" aria-label="Search this page"
              onChange={ event => applySectionQuery( event.target.value ) }
              onKeyDown={ event => { if ( event.nativeEvent.isComposing ) return; if ( event.key === 'Escape' && sectionQuery ) { event.preventDefault(); applySectionQuery( '' ); } } } />
            <PublicSearchAccessories query={ sectionQuery } onClear={ () => applySectionQuery( '' ) } onTranscript={ applySectionQuery } />
          </div>
        </div>
        <div className="lgd-contents">
          <p className={ `lgd-toc-status${searchTerm ? '' : ' lgd-sr-only'}` } role="status" aria-live="polite" aria-atomic="true">{ searchTerm ? `${matches.length} ${matches.length === 1 ? 'result' : 'results'} found` : '' }</p>
          { searchTerm ? <ol className="lgd-toc-list" aria-label="Search results">
            { matches.map( section => <li key={ section.id } style={ indexAccent( section ) }><a className="lgd-toc-link" href={ `#${section.id}` } aria-current={ activeId === section.id ? 'location' : undefined } onClick={ event => selectSection( event, section.id ) }>
              { section.number.includes( '.' ) ? <>
                <svg className="lgd-sub-icon" viewBox={ SUBNAV_ICON_VIEW_BOX } aria-hidden="true" focusable="false"><path d={ SUBNAV_ICON_PATH } /><path className="lgd-sub-dots" d={ SUBNAV_DOT_PATH } /></svg>
                <span className="lgd-toc-label"><span className="lgd-toc-num">{ section.number }</span>{ ' ' }<SearchMatchText text={ section.heading } query={ sectionQuery } /></span>
              </> : <>
                <span className="lgd-toc-num">{ section.number }</span><span className="lgd-toc-label"><SearchMatchText text={ section.heading } query={ sectionQuery } /></span>
              </> }
            </a></li> ) }
            { !matches.length && <li className="lgd-toc-empty">No results. Try another word or a section number.</li> }
          </ol> : <ol className="lgd-toc-list" aria-label="Contents">
            { topLevel.map( section => {
              const children = sections.filter( child => child.number.startsWith( `${section.number}.` ) );
              return (
                <li key={ section.id } style={ indexAccent( section ) }>
                  { children.length ? (
                    <details id={ `lgd-toc-group-${section.id}` } className="lgd-toc-group">
                      <summary data-public-disclosure="navigation" className={ `lgd-toc-group-summary ${activeGroup === section.number ? 'is-current' : ''}`.trim() }>
                        <span className="lgd-toc-num">{ section.number }</span>
                        <span className="lgd-toc-label">{ section.heading }</span>
                        <svg className="lgd-group-chevron" viewBox={ ROW_CHEVRON_VIEW_BOX } aria-hidden="true" focusable="false"><path d={ ROW_CHEVRON_PATH } /></svg>
                      </summary>
                      <ol className="lgd-toc-children" aria-label={ `Section ${section.number}` }>
                        <li><a href={ `#${section.id}` } className="lgd-toc-link lgd-child-link" aria-current={ activeId === section.id ? 'location' : undefined } onClick={ event => selectSection( event, section.id ) }>
                          <svg className="lgd-sub-icon" viewBox={ SUBNAV_ICON_VIEW_BOX } aria-hidden="true" focusable="false"><path d={ SUBNAV_ICON_PATH } /><path className="lgd-sub-dots" d={ SUBNAV_DOT_PATH } /></svg>
                          <span className="lgd-toc-label">Overview</span>
                        </a></li>
                        { children.map( child => (
                          <li key={ child.id }>
                            <a href={ `#${child.id}` } className="lgd-toc-link lgd-child-link" aria-current={ activeId === child.id ? 'location' : undefined } onClick={ event => selectSection( event, child.id ) }>
                              <svg className="lgd-sub-icon" viewBox={ SUBNAV_ICON_VIEW_BOX } aria-hidden="true" focusable="false"><path d={ SUBNAV_ICON_PATH } /><path className="lgd-sub-dots" d={ SUBNAV_DOT_PATH } /></svg>
                              <span className="lgd-toc-label"><span className="lgd-toc-num">{ child.number }</span>{ ' ' }{ child.heading }</span>
                            </a>
                          </li>
                        ) ) }
                      </ol>
                    </details>
                  ) : (
                    <a href={ `#${section.id}` } className="lgd-toc-link" aria-current={ activeId === section.id ? 'location' : undefined } onClick={ event => selectSection( event, section.id ) }>
                      <span className="lgd-toc-num">{ section.number }</span>
                      <span className="lgd-toc-label">{ section.heading }</span>
                    </a>
                  ) }
                </li>
              );
            } ) }
          </ol> }
        </div>
      </nav> ) }
      </div>

      <dialog ref={ setDialogNode } id={ dialogId } className="lgd-contents-dialog" aria-label="Page contents"
        onCancel={ event => { event.preventDefault(); closePanel(); } }
        onClick={ event => { if ( event.target !== event.currentTarget ) return; const r = event.currentTarget.getBoundingClientRect(); if ( event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom ) closePanel(); } }>
        <button type="button" className="lgd-close-panel" aria-label="Close" onClick={ () => closePanel() }>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </dialog>
      { ( showContentsShortcut || panelOpen ) && <button ref={ shortcutRef } type="button" className="lgd-return-to-contents" aria-label="Open page contents" title="Contents" aria-controls={ indexId } aria-haspopup="dialog" aria-expanded={ panelOpen } onClick={ openIndex }>
        <svg viewBox={ CONTENTS_ICON_VIEW_BOX } aria-hidden="true" focusable="false"><path d={ CONTENTS_ICON } /></svg>
      </button> }

      { sections.map( section => {
        const sub = section.number.includes( '.' );
        return (
          <section key={ section.id } id={ section.id } className={ `lgd-section ${sub ? 'is-sub' : ''}`.trim() }>
            { sub
              ? <h3 className="lgd-h3" tabIndex={ -1 }><span className="lgd-num">{ section.number }</span>{ ' ' }<span className="lgd-heading-text">{ section.heading }</span></h3>
              : <h2 className="lgd-h2" tabIndex={ -1 }><span className="lgd-num">{ section.number }</span>{ ' ' }<span className="lgd-heading-text">{ section.heading }</span></h2> }
            { section.paragraphs.map( ( paragraph, i ) => (
              <p key={ `${section.id}-${i}` } className="lgd-p">{ withLinks( paragraph, `${section.id}-${i}` ) }</p>
            ) ) }
          </section>
        );
      } ) }

      <style jsx>{`
        /* TWO COLUMNS ON A WIDE SCREEN: a 720px reading column and a sticky contents
           rail beside it.
           The reading column is 720px because at 17px that is ~68 characters a line,
           inside the 45-75 the rest of the site holds to - the full 1300px measure
           would run to ~150 characters and be unreadable for this much prose. But
           capping it there left 556px of dead white space to the right of a
           45-section document, which looked broken and wasted the one thing a long
           legal document actually needs: navigation that stays put.
           The rail goes on the RIGHT, not the conventional left, so the reading column
           stays aligned with the hero headline directly above it. Moving it left would
           indent the prose away from the h1 and break that vertical line.
           Below 1100px it collapses to one column and the contents return inline above
           the document as a compact scrollable index on phones and tablets. */
        .lgd{font-family:var(--font-sans)}
        /* Single column below the grid breakpoint. */
        @media(max-width:1099px){
          .lgd{max-width:720px}
        }
        @media(min-width:1100px){
          .lgd{
            display:grid;
            grid-template-columns:minmax(0,720px) minmax(320px,1fr);
            column-gap:56px;
            align-items:start;
          }
          /* EVERY child goes in column 1, and the rail is pulled into column 2 spanning
             all rows. The first attempt used grid-template-areas with grid-column on
             individual children, which left the areas and the auto-placement disagreeing
             - children landed in fresh rows sized by the rail, opening a measured 417px
             hole between "Last updated" and the first paragraph. Placing the flow
             explicitly and letting the rail span 1/-1 removes the ambiguity. */
          .lgd > *{grid-column:1}
          /* Child combinator on BOTH rules, deliberately. styled-jsx appends its scoping
             class to every compound in a selector, so the column-1 rule above compiles to
             two classes plus a universal and outranks a bare single-class .lgd-toc - the
             rail stayed in column one and the 556px of dead space came straight back.
             Matching the shape of the rule it has to beat is what fixes it. */
          /* Sticky at 128px, the same offset the sections use for scroll-margin, so the
             rail sits level with whatever heading a contents link just jumped to.
             The row span comes from an inline style, not from here - see columnOneRows in
             the component. It has to cover every row so the rail's grid area is the full
             document height, which is what gives sticky something to travel inside.
             max-height keeps 45 entries reachable on a short laptop screen rather than
             running off the bottom unscrollable. */
          .lgd > .lgd-toc-slot{
            grid-column:2;
            position:sticky;top:128px;
            min-width:0;
            /* Only the contents list scrolls. Search stays visible. */
          }
          .lgd-toc-slot .lgd-toc{margin:0}
          .lgd-toc-list{
            max-height:max(80px,calc(100vh - 325px));
            max-height:max(80px,calc(100dvh - 325px));
            overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;
          }
        }

        .lgd-intro{margin:0 0 16px;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}

        /* The one lime surface on the page. A legal document should not be decorated,
           but the "this is not advice" note has to be found before the clauses are
           read, so it takes the .22 transient tint and a solid lime edge - the same
           pairing the sign-in card uses - rather than a warning colour this site does
           not have. */
        .lgd-notice{
          margin:28px 0 36px;padding:16px 18px;
          background:var(--public-lime-tint);border-inline-start:4px solid var(--public-brand-lime);border-radius:var(--public-picker-radius);
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-muted);
        }

        /* Keep the Blog/Shop shared pale-lime search across the full rail.
           The bright brand lime belongs to the microphone, not the entire
           legal index. The clause list is always available below the field. */
        .lgd-toc{
          --lgd-toc-pad-block:12px;--lgd-toc-pad-inline:16px;
          position:relative;margin:0 0 48px;padding:var(--lgd-toc-pad-block) var(--lgd-toc-pad-inline);
          border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);min-width:0;scroll-margin-top:128px;
        }
        .lgd-toc-slot{min-width:0;display:flow-root}
        .lgd-contents{min-width:0}
        .lgd-sr-only{position:absolute;inline-size:1px;block-size:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .lgd-contents-dialog:not([open]){display:none}
        .lgd-contents-dialog[open]{
          display:flex;flex-direction:column;position:fixed;inset:auto auto calc(80px + var(--safe-bottom)) max(16px,var(--safe-left));margin:0;
          width:min(420px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:calc(100vh - 108px);max-height:calc(100dvh - 108px);
          box-sizing:border-box;padding:8px;border:1px solid var(--public-hairline);border-block-start:3px solid var(--public-brand-lime);
          border-radius:13px;background:var(--public-bg);color:var(--public-forest-ink);font-family:var(--font-sans);
          overflow:auto;overscroll-behavior:contain;animation:lgd-panel-in .24s cubic-bezier(.16,1,.3,1) both;
        }
        .lgd-contents-dialog::backdrop{background:transparent}
        .lgd-contents-dialog .lgd-toc{margin:0;padding:0;border:0;min-height:0;width:100%;box-sizing:border-box}
        .lgd-contents-dialog .lgd-toc-list{max-height:max(80px,calc(100dvh - 250px));overflow-y:auto;overscroll-behavior:contain}
        .lgd-close-panel{align-self:flex-end;display:grid;place-items:center;width:44px;height:44px;min-height:44px;flex:none;margin-bottom:4px;padding:0;border:0;border-radius:13px;background:var(--public-brand-lime);color:#484c50;cursor:pointer}
        .lgd-close-panel svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
        .lgd-close-panel:focus-visible{outline:2px solid var(--public-control-focus);outline-offset:2px}
        @keyframes lgd-panel-in{from{transform:translateY(14px)}to{transform:translateY(0)}}
        @media(max-width:767px){
          .lgd-contents-dialog[open]{inset:auto 0 0;width:100%;max-width:100%;max-height:75vh;max-height:75dvh;padding:8px max(10px,var(--safe-right)) max(10px,var(--safe-bottom)) max(10px,var(--safe-left));border-radius:13px 13px 0 0}
          .lgd-contents-dialog .lgd-toc-list{max-height:max(60px,calc(75dvh - 160px))}
        }
        @media(prefers-reduced-motion:reduce){.lgd-contents-dialog[open]{animation:none}}
        @media(forced-colors:active){.lgd-close-panel{background:ButtonFace;color:ButtonText;border:1px solid ButtonText}}
        .lgd-toc-search{
          display:flex;align-items:center;min-height:var(--tap-min);margin:0;
        }
        .lgd-search-field{position:relative;flex:1;min-width:0;width:100%;margin:0}
        .lgd-toc-search input{
          display:block;width:0;flex:1 1 64px;min-width:0;margin:0;min-height:var(--public-search-compact-height);box-sizing:border-box;
          appearance:none;-webkit-appearance:none;
          border:0;border-radius:var(--public-search-field-radius);background:transparent;
          padding-block:0;padding-inline:10px 2px;font-size:var(--public-menu-search-size);font-weight:400;line-height:1.3;color:var(--public-body);font-family:inherit;
        }
        .lgd-toc-search input::-webkit-search-cancel-button,.lgd-toc-search input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .lgd-toc-search input::-ms-clear{display:none}
        .lgd-toc-search input::placeholder{color:var(--public-muted)}
        /* Match the public menu's straight keyboard indicator, without a curved
           inset shadow. Forced colours keep the shared system focus outline. */
        @media(forced-colors:none){
          .lgd-search-field > input[type="search"]:focus-visible{
            box-shadow:none!important;outline:0 none!important;
            background-image:linear-gradient(var(--public-brand-green),var(--public-brand-green));
            background-size:24px 2px;background-position:10px calc(100% - 3px);background-repeat:no-repeat;
          }
          :global([dir='rtl']) .lgd-search-field > input[type="search"]:focus-visible{background-position:calc(100% - 10px) calc(100% - 3px)}
        }
        .lgd-toc-status,.lgd-toc-empty{font-size:var(--public-meta-size);color:var(--public-muted);margin:10px 0}
        /* One floating index action on all viewport widths, on the opposite
           physical side from the existing right-hand language/WhatsApp dock. */
        .lgd-return-to-contents{
          display:grid;place-items:center;position:fixed;
          left:max(16px,var(--safe-left));bottom:calc(16px + var(--safe-bottom));z-index:20;
          inline-size:48px;block-size:48px;min-width:var(--tap-min);min-height:var(--tap-min);padding:8px;
          box-sizing:border-box;border:0;border-radius:13px;
          background:var(--public-brand-lime);color:#484c50;cursor:pointer;
          transition:transform .18s ease;
        }
        .lgd-return-to-contents svg{width:var(--public-nav-icon-size);height:var(--public-nav-icon-size);fill:currentColor}
        .lgd-return-to-contents:active{transform:scale(.94)}
        @media (forced-colors:active){.lgd-return-to-contents{background:ButtonFace;color:ButtonText;border:1px solid ButtonText}}
        .lgd-toc-group-summary{
          display:flex;align-items:center;gap:10px;min-height:var(--tap-min);box-sizing:border-box;
          cursor:pointer;list-style:none;color:var(--public-brand-green);border-radius:var(--public-control-radius);
        }
        .lgd-toc-group-summary::-webkit-details-marker{display:none}
        .lgd-toc-group-summary::marker{content:''}
        .lgd-toc-label{flex:1;min-width:0;overflow-wrap:anywhere}
        .lgd-group-chevron{
          display:block;width:var(--public-nav-icon-size);height:var(--public-nav-icon-size);flex:0 0 var(--public-nav-icon-size);fill:currentColor;
        }
        .lgd-group-chevron{color:var(--public-nav-arrow);transition:transform .18s ease}
        .lgd-sub-icon{display:block;width:var(--public-nav-icon-size);height:var(--public-nav-icon-size);flex:0 0 var(--public-nav-icon-size);margin-top:2px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;color:var(--public-nav-arrow)}
        .lgd-sub-icon path{vector-effect:non-scaling-stroke}
        .lgd-sub-icon .lgd-sub-dots{fill:currentColor;stroke:none}
        :global([dir='rtl']) .lgd-sub-icon{transform:scaleX(-1)}
        .lgd-toc-group[open]>.lgd-toc-group-summary .lgd-group-chevron{transform:rotate(90deg)}
        :global([dir='rtl']) .lgd-toc-group:not([open])>.lgd-toc-group-summary .lgd-group-chevron{transform:scaleX(-1)}
        .lgd-toc-list,.lgd-toc-children{margin:0;padding:0;list-style:none}
        .lgd-toc-list{margin-top:8px;padding-top:4px}
        @media(max-width:1099px){
          .lgd-toc-list{
            max-height:min(40vh,320px);max-height:min(40dvh,320px);
            overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;
          }
        }
        .lgd-toc-list li{margin:0 0 2px;min-width:0}
        .lgd-toc-list > li + li{border-block-start:1px solid var(--public-hairline);padding-block-start:2px}
        /* White reading rows, forest ink and a small stable accent under each
           number. Preserve the active reading position with weight and a
           quiet lime surface, never five full-colour legal cards. */
        .lgd-toc-link,.lgd-toc-group-summary{
          display:flex;align-items:center;gap:8px;min-height:var(--public-picker-option-height);
          box-sizing:border-box;padding:10px 8px;border-radius:var(--public-picker-option-radius);
          font-family:var(--font-sans);font-size:var(--public-body-size);font-weight:var(--public-body-weight);
          line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
          color:var(--public-forest-ink);text-decoration:none;background:var(--public-bg);
        }
        .lgd-toc-group-summary{font-weight:var(--public-card-weight)}
        .lgd-toc-group-summary.is-current,.lgd-toc-link[aria-current="location"]{
          background:var(--public-brand-lime);font-weight:var(--public-card-weight);
        }
        .lgd-toc-children{margin:2px 0 8px 12px;padding-inline-start:8px;border-inline-start:2px solid var(--public-hairline)}
        .lgd-child-link{padding-block:8px}
        @media (hover:hover) and (pointer:fine){.lgd-toc-link:not([aria-current="location"]):hover,.lgd-toc-group-summary:not(.is-current):hover{background:var(--public-brand-lime)}}
        .lgd-return-to-contents:focus-visible{outline:2px solid var(--public-control-focus);outline-offset:3px}
        .lgd-toc-link:focus-visible,.lgd-toc-group-summary:focus-visible{
          outline:var(--public-focus-ring) solid var(--public-control-focus);outline-offset:-2px;
        }
        .lgd-toc-list > li > :is(.lgd-toc-link,.lgd-toc-group) > .lgd-toc-num,.lgd-toc-group-summary > .lgd-toc-num{min-inline-size:2rem}
        .lgd-toc-num{display:inline-block;flex:0 0 auto;min-width:22px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--public-forest-ink);border-block-end:2px solid var(--lgd-index-accent,transparent);padding-block-end:1px}
        @media(forced-colors:active){.lgd-toc-num{border-block-end-color:CanvasText}.lgd-toc-group-summary.is-current,.lgd-toc-link[aria-current="location"]{outline:2px solid Highlight;outline-offset:-2px}}
        @media(prefers-reduced-motion:reduce){
          .lgd-group-chevron,.lgd-toc-search input,.lgd-return-to-contents{transition:none}
          .lgd-return-to-contents:active{transform:none}
        }

        /* scroll-margin-top clears the fixed 108px header. Without it, following a
           contents link puts the heading underneath the header and the reader lands
           mid-paragraph with no idea which section they are in. */
        .lgd-section{margin:0 0 34px;scroll-margin-top:128px}
        .lgd-section.is-sub{margin-inline-start:0}

        /* Legal sections use the same public hierarchy as the rest of the site: section H2,
           then card/subsection H3. Density is handled by the reading measure and spacing, not
           by inventing a second type ladder for these two routes. */
        /* A word longer than the column breaks instead of pushing the page sideways at 280px. */
        .lgd-h2{margin:0 0 12px;font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading);overflow-wrap:anywhere}
        .lgd-h3{margin:0 0 10px;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
        /* Separate the number and title into aligned columns; a real gap remains
           even for longer clause numbers, and wrapped titles keep their alignment. */
        .lgd-h2,.lgd-h3{
          display:grid;grid-template-columns:4.75rem minmax(0,1fr);
          column-gap:12px;align-items:baseline;text-align:start;font-style:normal;
          transform:none;
        }
        .lgd-num{
          display:block;white-space:nowrap;letter-spacing:normal;font-variant-numeric:tabular-nums;
          color:var(--public-muted);font-weight:600;font-style:normal;
        }
        .lgd-heading-text{min-width:0;overflow-wrap:anywhere;font-style:normal}

        .lgd-p{margin:0 0 12px;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}
        .lgd-p:last-child{margin-bottom:0}
        .lgd-intro,.lgd-p{overflow-wrap:anywhere;text-wrap:pretty}
        .lgd-h2:focus-visible,.lgd-h3:focus-visible{outline:2px solid var(--public-control-focus);outline-offset:4px;border-radius:4px}

        .lgd-inline-link{color:var(--public-brand-green);font-weight:600;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}
        .lgd-inline-link:hover{background:var(--public-hover-surface);border-radius:var(--public-hover-radius)}

        @media(max-width:767px){
          .lgd-toc{--lgd-toc-pad-block:8px;--lgd-toc-pad-inline:10px;margin-bottom:36px}
          .lgd-toc-children{margin-inline-start:10px;padding-inline-start:6px}
          .lgd-toc-link,.lgd-toc-group-summary{font-size:var(--public-supporting-size)}
          .lgd-section{scroll-margin-top:112px}
          .lgd-h2{font-size:var(--public-mobile-section-size)}
          .lgd-h3{font-size:var(--public-mobile-card-size)}
          .lgd-h2,.lgd-h3{grid-template-columns:4.75rem minmax(0,1fr);column-gap:8px}
        }
        /* The 160px stress viewport has room for both full-size actions, but
           only if the input can shrink rather than reserve a 64px flex basis.
           Reclaim up to 8px of the ordinary page gutter on each side, never a
           safe-area inset. Normal phone/desktop search geometry stays unchanged. */
        @media(max-width:279px){
          .lgd-toc-search .lgd-search-field > input[type="search"]{flex:1 1 0;min-width:0}
        }
        @media(max-width:239px){
          .lgd-toc-slot{
            margin-left:max(-8px,calc(var(--safe-left,0px) - var(--public-safe-gutter-left)));
            margin-right:max(-8px,calc(var(--safe-right,0px) - var(--public-safe-gutter-right)));
          }
          .lgd-toc{--lgd-toc-pad-inline:2px}
          .lgd-toc-search .lgd-search-field > input[type="search"]{flex:1 1 0;min-width:0;padding-inline:2px}
          @media(forced-colors:none){
            .lgd-toc-search .lgd-search-field > input[type="search"]:focus-visible{
              background-position:2px calc(100% - 3px)!important;
            }
            :global([dir='rtl']) .lgd-toc-search .lgd-search-field > input[type="search"]:focus-visible{
              background-position:calc(100% - 2px) calc(100% - 3px)!important;
            }
          }
        }
      `}</style>
    </div>
  );
};

export default LegalDocument;
