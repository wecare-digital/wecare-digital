import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PublicProgressSlider } from './PublicProgress';
import { PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';
import Link from 'next/link';
import type { BlogCard } from '../lib/public-blog';
import { loadBlogCardIndex } from '../lib/blog-card-index';
import { rankBlogContent } from '../lib/navigationSearch';
import BlogTags from './BlogTags';
import RssIcon from './RssIcon';
import { PublicSearchAccessories } from './PublicSearchControls';
import { publicActionText } from '../lib/publicActionNotices';

/** Anew's editorial shelf. Keep the crawlable seed and fetch the full shared blog
 * index only when the panel approaches the viewport. As on Shop and Blog, the
 * shelf is one native scroll track and the slider measures actual travel. */
interface ProductBlogPanelProps {
  cards: BlogCard[];
  /** Complete category names enable progressive loading for the Anew static seed. */
  categories?: string[];
  /** Panel heading. */
  heading?: string;
}

/** Limit the card's secondary tag links without changing the article's full tags. */
const CARD_TAGS = 2;

/** The first CARD_TAGS non-empty tags of a card, trimmed. Empty when the post carries none. */
function cardTags ( card: BlogCard ): string[] {
  return ( card.tags || [] )
    .map( t => t.trim() )
    .filter( Boolean )
    .slice( 0, CARD_TAGS );
}

const ProductBlogPanel: React.FC<ProductBlogPanelProps> = ( { cards: initialCards, categories: initialCategories, heading = 'From the blog' } ) => {
  const [ allCards, setAllCards ] = useState<BlogCard[] | null>( null );
  const [ failed, setFailed ] = useState( false );
  const [ attempt, setAttempt ] = useState( 0 );
  const [ indexRequested, setIndexRequested ] = useState( false );
  const panelRef = useRef<HTMLElement | null>( null );
  // Keep the static editorial seed; only fetch and render the full corpus near the actual rail.
  useEffect( () => {
    if ( !initialCategories || indexRequested ) return;
    const target = panelRef.current;
    if ( !target || typeof IntersectionObserver === 'undefined' ) {
      setIndexRequested( true );
      return;
    }
    const observer = new IntersectionObserver( entries => {
      if ( entries.some( entry => entry.isIntersecting ) ) {
        setIndexRequested( true );
        observer.disconnect();
      }
    }, { rootMargin: '120px 0px', threshold: 0.01 } );
    observer.observe( target );
    return () => observer.disconnect();
  }, [ initialCategories, indexRequested ] );
  useEffect( () => {
    if ( !initialCategories || !indexRequested ) return;
    let active = true;
    loadBlogCardIndex( attempt > 0 ).then( cards => {
      // The generator emits an empty index when its API source is unavailable. Keep the
      // prerendered seed and expose retry rather than replacing useful cards with nothing.
      if ( !cards.length && initialCards.length ) throw new Error( 'Blog index unavailable' );
      const slugs = new Set( cards.map( card => card.slug ) );
      if ( slugs.size !== cards.length || !initialCards.every( card => slugs.has( card.slug ) ) ) throw new Error( 'Blog index incomplete' );
      if ( active ) { setAllCards( cards ); setFailed( false ); }
    } ).catch( () => { if ( active ) setFailed( true ); } );
    return () => { active = false; };
  }, [ initialCategories, attempt, indexRequested ] );
  const cards = allCards ?? initialCards;
  // The real categories present in the data, sorted. No "All" - owner instruction.
  const categories = useMemo<string[]>( () => {
    const set = new Set<string>( initialCategories );
    for ( const c of cards ) if ( c.category ) set.add( c.category );
    return Array.from( set ).sort( ( a, b ) => a.localeCompare( b ) );
  }, [ cards, initialCategories ] );

  const [ category, setCategory ] = useState<string>( () => categories[ 0 ] || '' );
  const [ query, setQuery ] = useState<string>( '' );
  const trackRef = useRef<HTMLUListElement | null>( null );
  const scoped = useMemo( () => category ? cards.filter( card => card.category === category ) : cards, [ cards, category ] );
  const filtered = useMemo( () => rankBlogContent( scoped, query ), [ scoped, query ] );
  // Use the original chronological order, so searching does not repaint cards.
  const cardPaletteBySlug = useMemo( () => new Map( scoped.map( ( card, index ) => [
    card.slug, PUBLIC_SHELF_CARD_PALETTE[index % PUBLIC_SHELF_CARD_PALETTE.length],
  ] as const ) ), [ scoped ] );
  const [ shelfProgress, setShelfProgress ] = useState( 0 );
  const [ canScrollShelf, setCanScrollShelf ] = useState( false );
  const measureShelf = useCallback( () => {
    const el = trackRef.current;
    if ( !el ) return;
    const travel = Math.max( 0, el.scrollWidth - el.clientWidth );
    setCanScrollShelf( travel > 1 );
    setShelfProgress( travel > 1 ? Math.round( Math.max( 0, Math.min( 100, Math.abs( el.scrollLeft ) / travel * 100 ) ) * 10 ) / 10 : 0 );
  }, [] );
  useEffect( () => {
    const el = trackRef.current;
    if ( !el ) { setCanScrollShelf( false ); setShelfProgress( 0 ); return; }
    el.scrollLeft = 0;
    measureShelf();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver( measureShelf );
    observer?.observe( el );
    if ( el.firstElementChild ) observer?.observe( el.firstElementChild );
    window.addEventListener( 'resize', measureShelf );
    return () => { observer?.disconnect(); window.removeEventListener( 'resize', measureShelf ); };
  }, [ filtered, measureShelf ] );
  const scrollShelf = ( value: number ) => {
    const el = trackRef.current;
    if ( !el ) return;
    const sign = getComputedStyle( el ).direction === 'rtl' ? -1 : 1;
    el.scrollLeft = sign * Math.max( 0, el.scrollWidth - el.clientWidth ) * value / 100;
    measureShelf();
  };

  return (
    <aside className="pbp" ref={ panelRef } aria-label={ heading } onFocusCapture={ () => setIndexRequested( true ) } onPointerDownCapture={ () => setIndexRequested( true ) }>
      <div className="pbp-head">
        <div className="pbp-intro">
          <h2 className="pbp-h">{ heading }</h2>
          <p className="pbp-deck">Ideas worth another look.</p>
        </div>
      </div>

      {/* Category switch - the two real categories, no "All". Lime when active, hairline when
          not; the site's pill language, no new colours. */}
      <div className="pbp-pills" data-public-choice-group="pills" role="group" aria-label="Filter posts by category">
        { categories.map( c => (
          <button
            key={ c }
            type="button"
            className={ c === category ? 'pbp-pill is-on' : 'pbp-pill' }
            data-public-choice="pill"
            aria-pressed={ c === category }
            onClick={ () => setCategory( c ) }
          >{ c }</button>
        ) ) }
      </div>

      {/* Borderless live search with the shared site voice mic. */}
      <div className="pbp-search" data-public-search-field="standard">
        <label className="pbp-sr" htmlFor="pbp-q">Search the blog</label>
        <input
          id="pbp-q"
          type="search"
          maxLength={ 120 }
          autoComplete="off"
          placeholder="Search posts"
          value={ query }
          onChange={ e => { setQuery( e.target.value.slice( 0, 120 ) ); } }
          onKeyDown={ e => { if ( e.nativeEvent.isComposing ) return; if ( e.key === 'Escape' && query ) { e.preventDefault(); setQuery( '' ); } } }
        />
        <PublicSearchAccessories query={ query } onClear={ () => { setQuery( '' ); } } onTranscript={ transcript => { setQuery( transcript.slice( 0, 120 ) ); } } />
      </div>

      { query.trim() && filtered.length > 0 && <p className="pbp-sr" role="status">{ filtered.length } { filtered.length === 1 ? 'result' : 'results' } found{ !allCards && initialCategories ? ' in the currently loaded posts' : '' }</p> }
      { initialCategories && indexRequested && !allCards && (
        <div className={ failed ? 'pbp-load is-error' : 'pbp-load pbp-sr' } data-public-state={ failed ? 'error' : undefined } data-public-state-density={ failed ? 'compact' : undefined } role="status">
          { failed
            ? <>{ publicActionText( 'failure' ) } <button type="button" onClick={ () => setAttempt( value => value + 1 ) }>Try again</button></>
            : publicActionText( 'processing' ) }
        </div>
      ) }
      { filtered.length === 0
        ? <p className="pbp-empty" data-public-state={ initialCategories && !allCards && !failed ? 'loading' : 'empty' } data-public-state-density="compact" aria-live="polite">
            { initialCategories && !allCards && !failed ? 'Loading available perspectives…' : failed ? 'No matches in the available posts.' : 'No matching posts.' }
          </p>
        : (
          <ul className="pbp-track" ref={ trackRef } tabIndex={ 0 }
            aria-label={ heading } onScroll={ measureShelf }
            data-progress-ready={ canScrollShelf ? 'true' : undefined }>
            { filtered.map( card => (
              <li key={ card.slug } className="pbp-card"
                style={ { '--blog-card-fill': cardPaletteBySlug.get( card.slug )?.fill, '--blog-card-accent': cardPaletteBySlug.get( card.slug )?.accent } as React.CSSProperties }>
                <Link className="pbp-link" href={ `/post/${card.slug}/` } prefetch={ false }>
                  <h3 className="pbp-title">{ card.title }</h3>
                  { card.excerpt && <span className="pbp-excerpt">{ card.excerpt }</span> }
                </Link>
                <BlogTags tags={ cardTags( card ) } className="pbp-tagrow" />
              </li>
            ) ) }
          </ul>
        ) }

      { canScrollShelf && <div className="pbp-nav">
        <PublicProgressSlider value={ shelfProgress } step={ 0.1 } aria-label="Scroll perspectives" onChange={ scrollShelf } />
      </div> }

      <div className="pbp-foot">
        <Link className="pbp-browse" href="/blog/" prefetch={ false }>Browse perspectives <span aria-hidden="true">→</span></Link>
        <RssIcon />
      </div>

      <style jsx>{`
        .pbp{max-width:560px;width:100%;min-width:0}
        .pbp-foot{display:flex;align-items:center;justify-content:space-between;gap:18px;margin:22px 0 0}
        /* min-height: the 44px tap floor. 8px padding around a 17px x 1.4 line came to 40px. */
        .pbp :global(.pbp-browse){
          display:inline-flex;align-items:center;gap:5px;width:max-content;margin-inline-start:-10px;padding:8px 10px;
          min-height:var(--tap-min);box-sizing:border-box;
          border-radius:var(--public-control-radius);color:var(--public-brand-green);
          font-size:var(--public-supporting-size);font-weight:600;line-height:1.4;letter-spacing:-.05px;
          text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:3px;
          transition:background-color .18s,color .18s,text-decoration-color .18s;
        }
        .pbp :global(.pbp-browse:hover){
          background:var(--public-hover-surface);color:var(--public-brand-green);text-decoration-color:transparent;
          transform:none;box-shadow:none;
        }
        .pbp :global(.pbp-browse:focus-visible){
          background:var(--public-brand-lime);color:var(--public-brand-green);text-decoration-color:transparent;
          outline:3px solid var(--public-brand-green);outline-offset:3px;
        }

        /* HEADER ROW: heading left, pager arrows pinned right. Baseline-aligned so the arrows sit
           on the heading's line rather than floating. The progress bar follows directly below. */
        .pbp-head{margin:0 0 24px}
        .pbp-intro{display:flex;flex-direction:column;gap:8px}
        .pbp-h{
          font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
          letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:0;
        }
        .pbp-deck{
          margin:0;max-width:34ch;
          font-size:var(--public-body-size);font-weight:var(--public-body-weight);
          line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
          color:var(--public-muted);
        }

        /* PILLS - the site's pill geometry. Lime active, hairline inactive, no new colours. */
        .pbp-pills{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 20px}
        .pbp-pill{max-width:100%}

        /* BORDERLESS SEARCH. One quiet bottom hairline plus the shared lime voice mic. */
        .pbp-search{position:relative;margin:0 0 28px}
        .pbp-sr{
          position:absolute;width:1px;height:1px;padding:0;margin:-1px;
          overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;
        }
        .pbp-search input{
          width:100%;box-sizing:border-box;height:var(--public-search-height);padding-block:0;padding-inline:10px var(--public-search-end-padding,44px);
          font-size:18px;font-family:inherit;color:var(--public-brand-green);background:transparent;
          border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);outline:none;
          transition:border-color .2s,box-shadow .2s;
        }
        .pbp-search input:not(:placeholder-shown){padding-inline-end:90px;padding-inline-end:var(--public-search-end-padding,90px)}
        .pbp-search input::-webkit-search-cancel-button,.pbp-search input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .pbp-search input::-ms-clear{display:none}
        .pbp-search input::placeholder{color:var(--public-muted)}
        .pbp-search input:focus-visible{
          border-bottom-color:var(--public-search-underline);box-shadow:var(--public-search-focus-shadow);
        }

        .pbp-empty{margin:0}

        /* Native scrolling remains available until the measured slider is ready. */
        .pbp-track{display:flex;flex-wrap:nowrap;gap:16px;align-items:stretch;box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:4px;list-style:none;overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;scroll-padding-inline:4px;-webkit-overflow-scrolling:touch}
        .pbp-track[data-progress-ready="true"]{scrollbar-width:none}
        .pbp-track[data-progress-ready="true"]::-webkit-scrollbar{display:none}
        .pbp-track:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:13px}
        .pbp-card{display:flex;flex:0 0 min(100%,224px);flex-direction:column;gap:12px;min-width:0;max-width:100%;min-height:274px;box-sizing:border-box;padding:18px;overflow-wrap:anywhere;background:var(--blog-card-fill,var(--public-home-surface));border:1px solid var(--blog-card-accent,var(--public-brand-lime));border-radius:13px;box-shadow:none}
        .pbp-nav{--public-progress-height:6px;display:flex;flex-direction:column;min-width:0;width:100%}
        .pbp-card :global(.pbp-link){display:flex;flex-direction:column;gap:12px;min-height:44px;padding:0;text-decoration:none;color:var(--public-brand-green)}
        .pbp-card :global(.pbp-link:hover){text-decoration:underline;text-underline-offset:3px}
        .pbp-card :global(.pbp-link:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:4px}
        .pbp-card :global(.pbp-tagrow){margin-top:auto;padding-top:0;border-top:0;flex-wrap:wrap;overflow:visible}
        .pbp-card :global(.pbp-tagrow a){max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere}
        .pbp-title{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-brand-green)}
        .pbp-title::after{content:'';display:block;width:36px;max-width:100%;height:3px;margin-top:8px;border-radius:999px;background:var(--blog-card-accent,var(--public-brand-lime))}
        .pbp-excerpt{font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-brand-green);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
        @media(max-width:767px){.pbp-h{font-size:var(--public-mobile-section-size)}.pbp-title{font-size:var(--public-mobile-card-size)}.pbp-search input{font-size:var(--public-mobile-form-font-size)}}
        @media(max-width:279px){.pbp-card{padding:10px}}
        @media(forced-colors:active){.pbp-card{border:1px solid CanvasText}.pbp-title::after{background:CanvasText}.pbp-track:focus-visible,.pbp-card :global(.pbp-link:focus-visible){outline-color:Highlight}}
        @media(prefers-reduced-motion:reduce){
          .pbp-pill,.pbp-search input,.pbp :global(.pbp-browse){transition:none}
        }
      `}</style>
    </aside>
  );
};

export default ProductBlogPanel;
