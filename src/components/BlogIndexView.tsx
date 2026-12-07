import { blogCrumbs } from '../lib/breadcrumbs';
import { loadBlogCardIndex } from '../lib/blog-card-index';
import { rankBlogContent } from '../lib/navigationSearch';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { POSTS_PER_PAGE, type BlogCard } from '../lib/public-blog';
import { topicSlug } from '../lib/blog-index-props';
import RotatingHero, { CycleWord } from './RotatingHero';
import { homeHeroWords, PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';
import Breadcrumbs from './Breadcrumbs';
import RssIcon from './RssIcon';
import { PublicSearchAccessories } from './PublicSearchControls';
import { PublicProgressSlider } from './PublicProgress';

const HERO_WORDS: CycleWord[] = homeHeroWords( ['clarity', 'practice', 'meaning', 'change'] );

interface BlogIndexViewProps {
  posts: BlogCard[];
  page: number;
  totalPages: number;
  totalPosts: number;
  categories: string[];
  categoryCounts?: Record<string, number>;
  activeCategory?: string;
  defaultCategory?: string;
}

// Preserve the static export's existing crawlable URLs, canonical metadata and
// small initial payload. The hydrated reader sees one continuous category shelf.
export const blogPageHref = ( page: number, streamBase = '/blog/' ): string =>
  page <= 1 ? streamBase : `${streamBase}page/${page}/`;

const BlogIndexView: React.FC<BlogIndexViewProps> = ( {
  posts, page, totalPages, totalPosts, categories,
  activeCategory = '', defaultCategory = '',
} ) => {
  const [ allCards, setAllCards ] = useState<BlogCard[] | null>( null );
  const [ loadState, setLoadState ] = useState<'loading' | 'ready' | 'failed'>( 'loading' );
  const requested = useRef( false );
  const [ query, setQuery ] = useState( '' );
  const [ attempt, setAttempt ] = useState( 0 );
  useEffect( () => {
    const syncQuery = () => setQuery( ( new URLSearchParams( window.location.search ).get( 'q' ) || '' ).slice( 0, 120 ) );
    syncQuery();
    window.addEventListener( 'popstate', syncQuery );
    return () => window.removeEventListener( 'popstate', syncQuery );
  }, [] );
  const applySearchQuery = ( value: string ) => {
    setQuery( value.slice( 0, 120 ) );
    if ( !value && typeof window !== 'undefined' ) {
      const url = new URL( window.location.href );
      if ( url.searchParams.has( 'q' ) ) {
        url.searchParams.delete( 'q' );
        window.history.replaceState( window.history.state, '', url );
      }
    }
  };

  // Browse and search share one cached client index. Do not serialize the
  // entire corpus into every static page. The first slice is usable immediately.
  useEffect( () => {
    if ( requested.current || !totalPosts ) return;
    requested.current = true;
    setLoadState( 'loading' );
    loadBlogCardIndex( attempt > 0 )
      .then( cards => {
        if ( !cards.length ) throw new Error( 'Blog index unavailable' );
        setAllCards( cards );
        setLoadState( 'ready' );
      } )
      .catch( () => setLoadState( 'failed' ) );
  }, [ attempt, totalPosts ] );

  const scoped = useMemo( () => allCards?.filter( post => !activeCategory || post.category === activeCategory ) ?? null, [ allCards, activeCategory ] );
  // A stale/incomplete index must never make statically linked posts disappear.
  const hasFullShelf = useMemo( () => {
    if ( !scoped || scoped.length < totalPosts ) return false;
    const slugs = new Set( scoped.map( post => post.slug ) );
    return slugs.size === scoped.length && posts.every( post => slugs.has( post.slug ) );
  }, [ scoped, totalPosts, posts ] );
  const indexState = loadState === 'ready' && !hasFullShelf ? 'failed' : loadState;
  const shelf = hasFullShelf && scoped ? scoped : posts;
  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length > 0;
  const visiblePosts = useMemo( () => searching ? rankBlogContent( shelf, trimmedQuery ) : shelf, [ shelf, searching, trimmedQuery ] );

  // Stable colours follow the unfiltered chronological shelf; static slices
  // start at the same palette slot. Search does not recolour a matching post.
  const cardPaletteBySlug = useMemo( () => new Map( shelf.map( ( post, index ) => [
    post.slug, PUBLIC_SHELF_CARD_PALETTE[( index + ( hasFullShelf ? 0 : ( page - 1 ) * POSTS_PER_PAGE ) ) % PUBLIC_SHELF_CARD_PALETTE.length],
  ] as const ) ), [ shelf, hasFullShelf, page ] );

  const streamBase = !activeCategory || activeCategory === defaultCategory
    ? '/blog/'
    : `/blog/topic/${topicSlug( activeCategory )}/`;

  const shelfRef = useRef<HTMLElement>( null );
  const [ shelfProgress, setShelfProgress ] = useState( 0 );
  const [ canScrollShelf, setCanScrollShelf ] = useState( false );
  const measureShelf = useCallback( () => {
    const el = shelfRef.current;
    if ( !el ) return;
    const travel = Math.max( 0, el.scrollWidth - el.clientWidth );
    setCanScrollShelf( travel > 1 );
    setShelfProgress( travel > 1 ? Math.round( Math.max( 0, Math.min( 100, Math.abs( el.scrollLeft ) / travel * 100 ) ) * 10 ) / 10 : 0 );
  }, [] );

  const firstPageSlug = posts[0]?.slug;
  useEffect( () => {
    const el = shelfRef.current;
    if ( !el ) { setCanScrollShelf( false ); setShelfProgress( 0 ); return; }
    el.scrollLeft = 0;
    // A legacy page URL still opens at its original first post, not the start
    // of the archive. Only move the horizontal shelf, never the document.
    if ( !searching && hasFullShelf && page > 1 && firstPageSlug ) {
      const anchor = Array.from( el.children ).find( child => child.getAttribute( 'data-post-slug' ) === firstPageSlug );
      if ( anchor ) {
        const rtl = getComputedStyle( el ).direction === 'rtl';
        const cardRect = anchor.getBoundingClientRect();
        const shelfRect = el.getBoundingClientRect();
        el.scrollLeft += rtl ? cardRect.right - shelfRect.right + 4 : cardRect.left - shelfRect.left - 4;
      }
    }
    measureShelf();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver( measureShelf );
    observer?.observe( el );
    if ( el.firstElementChild ) observer?.observe( el.firstElementChild );
    window.addEventListener( 'resize', measureShelf );
    return () => { observer?.disconnect(); window.removeEventListener( 'resize', measureShelf ); };
  }, [ visiblePosts, searching, hasFullShelf, page, firstPageSlug, measureShelf ] );

  const scrollShelf = ( value: number ) => {
    const el = shelfRef.current;
    if ( !el ) return;
    const sign = getComputedStyle( el ).direction === 'rtl' ? -1 : 1;
    el.scrollLeft = sign * Math.max( 0, el.scrollWidth - el.clientWidth ) * value / 100;
    measureShelf();
  };

  return (
    <RotatingHero
      badgeLabel={ activeCategory && activeCategory !== defaultCategory ? `Blog · ${activeCategory}` : 'Blog' }
      mobileFoundation
      frame="Notes on"
      words={ HERO_WORDS }
      sub="Short pieces on the distinctions that change how a thing is seen — written by the people doing the work."
      ariaLabel="WECARE.DIGITAL blog"
    >
      <div className="blog-shell">
        <Breadcrumbs items={ blogCrumbs( 1,
          activeCategory && activeCategory !== defaultCategory ? activeCategory : undefined,
          activeCategory && activeCategory !== defaultCategory ? streamBase : undefined
        ).map( ( { name, href } ) => ( { label: name, href } ) ) } />
        <div className="blog-search" data-public-search-field="standard">
          <label className="blog-search-sr" htmlFor="blog-q">Search the blog</label>
          <input id="blog-q" type="search" maxLength={ 120 } autoComplete="off"
            placeholder="Search posts" value={ query }
            onChange={ e => applySearchQuery( e.target.value ) }
            onKeyDown={ e => { if ( e.nativeEvent.isComposing ) return; if ( e.key === 'Escape' && query ) { e.preventDefault(); applySearchQuery( '' ); } } }
          />
          <PublicSearchAccessories query={ query } onClear={ () => applySearchQuery( '' ) } onTranscript={ applySearchQuery } />
        </div>

        { totalPosts > 0 ? (
          <>
            { categories.length > 1 && (
              <nav className="category-switch" data-public-choice-group="pills" aria-label="Blog categories">
                { categories.map( category => {
                  const href = category === defaultCategory ? '/blog/' : `/blog/topic/${topicSlug( category )}/`;
                  return category === activeCategory
                    ? <span key={ category } className="cat-here" data-public-choice="pill" aria-current="page">{ category }</span>
                    : <Link key={ category } href={ href } prefetch={ false } data-public-choice="pill">{ category }</Link>;
                } ) }
              </nav>
            ) }
            { ( searching && indexState === 'loading' || indexState === 'failed' ) &&
              <p className="blog-search-status" data-public-state={ indexState === 'loading' ? 'loading' : 'error' } data-public-state-density="compact" role="status">
                { indexState === 'loading' ? 'Searching available posts while the archive loads…' : 'The full archive is unavailable. You can still browse the available posts.' }
                { indexState === 'failed' && <button type="button" onClick={ () => { requested.current = false; setAttempt( n => n + 1 ); } }>Try again</button> }
              </p> }
            { searching && indexState === 'ready' && <p className="blog-search-sr" role="status">{ visiblePosts.length } { visiblePosts.length === 1 ? 'result' : 'results' } found</p> }

            {/* Real links keep the small prerendered slices reachable without
                JavaScript and if the full index fails. No number/count picker. */}
            { !hasFullShelf && totalPages > 1 && (
              <nav className="blog-fallback" aria-label="Browse available posts">
                { page > 1 && <Link href={ blogPageHref( page - 1, streamBase ) } rel="prev" prefetch={ false }>Newer posts</Link> }
                { page < totalPages && <Link href={ blogPageHref( page + 1, streamBase ) } rel="next" prefetch={ false }>Older posts</Link> }
              </nav>
            ) }

            { visiblePosts.length > 0 ? (
              <div className="blog-shelf">
                <section ref={ shelfRef } className="post-grid" aria-label={ searching ? 'Matching posts' : 'Published posts' }
                  tabIndex={ 0 } onScroll={ measureShelf } data-progress-ready={ canScrollShelf ? 'true' : undefined }>
                  { visiblePosts.map( post => (
                    <article key={ post.slug } data-post-slug={ post.slug } className="post-card"
                      style={ { '--blog-card-fill': cardPaletteBySlug.get( post.slug )?.fill, '--blog-card-accent': cardPaletteBySlug.get( post.slug )?.accent } as React.CSSProperties }>
                      <div className="post-copy">
                        { post.category && <span className="category">{ post.category }</span> }
                        <h2><Link href={ `/post/${post.slug}/` } prefetch={ false }>{ post.title }</Link></h2>
                        { post.excerpt && <p>{ post.excerpt }</p> }
                        { post.authorName && <div className="meta" data-wc-no-translate="true">{ post.authorName }</div> }
                      </div>
                    </article>
                  ) ) }
                </section>
                { canScrollShelf && <div className="blog-progress">
                  <PublicProgressSlider value={ shelfProgress } step={ 0.1 } onChange={ scrollShelf } aria-label="Scroll published posts" />
                </div> }
              </div>
            ) : (
              <div className="empty" data-public-state={ searching && indexState === 'loading' ? 'loading' : 'empty' }>
                { searching ? ( indexState === 'loading' ? 'Loading all posts…' : 'No matching posts. Try a related word or topic.' ) : 'No posts have been published yet.' }
              </div>
            ) }
            <div className="blog-rss-foot"><RssIcon /></div>
          </>
        ) : <div className="empty" data-public-state="empty">No posts have been published yet.</div> }
      </div>

      <style jsx>{`
        .blog-shell{margin:0;min-width:0;max-width:100%}
        .category-switch{display:flex;gap:8px;overflow-x:auto;margin:0 0 32px;padding:2px 0 6px;scrollbar-width:thin;align-items:center}
        .category-switch :global([data-public-choice="pill"]){flex:0 0 auto}
        .blog-shelf{display:flex;flex-direction:column;min-width:0;max-width:100%;gap:0}
        .post-grid{display:flex;flex-wrap:nowrap;gap:16px;align-items:stretch;box-sizing:border-box;width:100%;max-width:100%;min-width:0;margin:0;padding:4px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-inline:contain;scroll-padding-inline:4px;-webkit-overflow-scrolling:touch}
        .post-grid[data-progress-ready="true"]{scrollbar-width:none}
        .post-grid[data-progress-ready="true"]::-webkit-scrollbar{display:none}
        .post-grid:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:13px}
        .blog-progress{--public-progress-height:6px;min-width:0;width:100%}
        .post-card{display:flex;flex:0 0 min(100%,224px);min-width:0;max-width:100%;min-height:274px;box-sizing:border-box;overflow-wrap:anywhere;background:var(--blog-card-fill,var(--public-home-surface));border:1px solid var(--blog-card-accent,var(--public-brand-lime));border-radius:13px;box-shadow:none}
        .post-copy{display:flex;flex-direction:column;flex:1;min-width:0;padding:18px}
        .category{display:inline-block;align-self:flex-start;color:var(--public-brand-green);font-size:var(--public-meta-size);font-weight:600;margin-bottom:12px}
        h2{font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);margin:0 0 12px;color:var(--public-brand-green)}
        h2::after{content:'';display:block;width:36px;max-width:100%;height:3px;margin-top:8px;border-radius:999px;background:var(--blog-card-accent,var(--public-brand-lime))}
        h2 :global(a){display:block;padding-block:8px;margin-block:-8px;color:var(--public-brand-green);text-decoration:none;text-underline-offset:3px}
        h2 :global(a:hover){text-decoration:underline}
        h2 :global(a:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px;border-radius:2px}
        .post-copy p{font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-brand-green);margin:0 0 20px;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
        .meta{margin-top:auto;font-size:var(--public-meta-size);font-weight:600;line-height:1.4;color:var(--public-muted)}
        .blog-fallback{display:flex;gap:16px;flex-wrap:wrap;margin:0 0 12px;border-bottom:1px solid var(--public-hairline)}
        .blog-fallback :global(a){display:inline-flex;align-items:center;min-height:44px;color:var(--public-brand-green);text-underline-offset:3px}
        .blog-fallback :global(a:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}
        .blog-search-status{font-size:var(--public-meta-size);color:var(--public-muted);margin:0 0 12px}
        .blog-search{position:relative;margin:0 0 32px;max-width:520px}
        .blog-search-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .blog-search input{width:100%;box-sizing:border-box;height:var(--public-search-height);padding-block:0;padding-inline:10px var(--public-search-end-padding,44px);font-size:17px;font-family:inherit;color:var(--public-body);background:transparent;border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);outline:none;transition:border-color .2s,box-shadow .2s}
        .blog-search input:not(:placeholder-shown){padding-inline-end:90px;padding-inline-end:var(--public-search-end-padding,90px)}
        .blog-search input::-webkit-search-cancel-button,.blog-search input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .blog-search input::-ms-clear{display:none}
        .blog-search input::placeholder{color:var(--public-muted)}
        .blog-search input:focus-visible{border-bottom-color:var(--public-search-underline);box-shadow:var(--public-search-focus-shadow)}
        .blog-rss-foot{display:flex;justify-content:flex-end;margin:40px 0 0}
        @media(max-width:767px){
          .blog-search{max-width:100%}
          .blog-search input{font-size:var(--public-mobile-form-font-size)}
          .category-switch{margin-bottom:24px;overscroll-behavior-inline:contain;-webkit-overflow-scrolling:touch}
          h2{font-size:var(--public-mobile-card-size)}
        }
        @media(max-width:279px){.post-copy{padding:10px}}
        @media(forced-colors:active){.post-card{border:1px solid CanvasText}h2::after{background:CanvasText}.post-grid:focus-visible,h2 :global(a:focus-visible),.blog-fallback :global(a:focus-visible){outline-color:Highlight}}
        @media(prefers-reduced-motion:reduce){.blog-search input,.category-switch :global(a){transition:none}}
      `}</style>
    </RotatingHero>
  );
};

export default BlogIndexView;
