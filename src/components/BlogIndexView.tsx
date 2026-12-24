import { blogCrumbs } from '../lib/breadcrumbs';
import { loadBlogCardIndex } from '../lib/blog-card-index';
import { resolveDataState } from '../lib/dataState';
import { rankBlogContent } from '../lib/navigationSearch';
import SearchMatchText from './SearchMatchText';
import {SearchResultCopy,SearchResultArrow,searchResultPaint} from './SearchResultPresentation';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { POSTS_PER_PAGE, type BlogCard } from '../lib/public-blog';
import { archiveSlug, topicSlug, type ArchiveGroup } from '../lib/blog-index-props';
import BlogHero from './BlogHero';
import { PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';
import Breadcrumbs from './Breadcrumbs';
import RssIcon from './RssIcon';
import { PublicSearchAccessories, PublicSearchLabel } from './PublicSearchControls';
import Button from './ui/Button';
import DataLoading from './ui/DataLoading';
import { PublicProgressSlider } from './PublicProgress';
import { usePublicShelf } from './public/usePublicShelf';
import ContextualFeedback from './ui/ContextualFeedback';

interface BlogIndexViewProps {
  archiveLinks?: ArchiveGroup[];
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

const ArticleDirectory = React.memo( function ArticleDirectory (
  { groups, label }: { groups: ArchiveGroup[]; label: string }
) {
  return (
    <details className="archive-links">
      <summary>{ label } · A–Z</summary>
      <nav aria-label={ label }>
        { groups.map( ( { letter, entries } ) => (
          <details key={ letter }>
            <summary>{ letter } ({ entries.length })</summary>
            <ul>
              { entries.map( ( [ title, slug = archiveSlug( title ) ] ) => (
                <li key={ slug }><a href={ `/post/${slug}/` }>{ title }</a></li>
              ) ) }
            </ul>
          </details>
        ) ) }
      </nav>
      <style jsx>{`
        .archive-links{margin-block:24px;overflow-wrap:anywhere}
        summary{cursor:pointer;padding-block:12px;font-weight:600}
        nav{padding-inline:12px}
        nav details{border-top:1px solid var(--public-hairline)}
        ul{padding-inline-start:20px;margin:0}
        a{display:inline-block;padding-block:12px;text-decoration:underline}
      `}</style>
    </details>
  );
} );

const BlogIndexView: React.FC<BlogIndexViewProps> = ( {
  archiveLinks = [], posts, page, totalPages, totalPosts, categories, categoryCounts,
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
  const hasFullArchive = useMemo( () => {
    if ( !allCards || !hasFullShelf ) return false;
    if ( new Set( allCards.map( card => card.slug ) ).size !== allCards.length ) return false;
    const counts = new Map<string, number>();
    for ( const card of allCards ) counts.set( card.category || '', ( counts.get( card.category || '' ) || 0 ) + 1 );
    return Object.entries( categoryCounts || {} ).every( ( [ category, count ] ) => ( counts.get( category ) || 0 ) >= count );
  }, [ allCards, hasFullShelf, categoryCounts ] );
  const shelf = hasFullShelf && scoped ? scoped : posts;
  const archive = hasFullShelf && allCards ? allCards : posts;
  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length > 0;
  const indexState = loadState === 'ready' && !( searching ? hasFullArchive : hasFullShelf ) ? 'failed' : loadState;
  const visiblePosts = useMemo( () => searching ? rankBlogContent( archive, trimmedQuery ) : shelf, [ archive, shelf, searching, trimmedQuery ] );

  // Keep the same category-specific chronological colours when a result appears.
  const cardPaletteBySlug = useMemo( () => {
    const categoryPositions = new Map<string, number>();
    return new Map( archive.map( ( post, index ) => {
      const key = post.category || '';
      const slot = hasFullShelf && activeCategory ? categoryPositions.get( key ) || 0 : index + ( hasFullShelf ? 0 : ( page - 1 ) * POSTS_PER_PAGE );
      categoryPositions.set( key, slot + 1 );
      return [ post.slug, PUBLIC_SHELF_CARD_PALETTE[slot % PUBLIC_SHELF_CARD_PALETTE.length] ] as const;
    } ) );
  }, [ archive, hasFullShelf, activeCategory, page ] );

  const streamBase = !activeCategory || activeCategory === defaultCategory
    ? '/blog/'
    : `/blog/topic/${topicSlug( activeCategory )}/`;

  const firstPageSlug = posts[0]?.slug;
  const anchorSlug = !searching && hasFullShelf && page > 1 ? firstPageSlug : undefined;
  const { shelfRef, shelfProgress, canScrollShelf, measureShelf, scrollShelf } = usePublicShelf<HTMLElement>( visiblePosts, anchorSlug );

  return (
    <BlogHero>
      <div className="blog-shell">
        <Breadcrumbs items={ blogCrumbs( 1,
          activeCategory && activeCategory !== defaultCategory ? activeCategory : undefined,
          activeCategory && activeCategory !== defaultCategory ? streamBase : undefined
        ).map( ( { name, href } ) => ( { label: name, href } ) ) } />
        <div className="blog-search" data-public-search-field="standard">
              <PublicSearchLabel>{ 'Search posts' }</PublicSearchLabel>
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
            { !searching && categories.length > 1 && (
              <nav className="category-switch" data-public-choice-group="segments" aria-label="Blog categories">
                { categories.map( category => {
                  const href = category === defaultCategory ? '/blog/' : `/blog/topic/${topicSlug( category )}/`;
                  return category === activeCategory
                    ? <span key={ category } className="cat-here" data-public-choice="segment" aria-current="page">{ category }</span>
                    : <Link key={ category } href={ href } prefetch={ false } data-public-choice="segment">{ category }</Link>;
                } ) }
              </nav>
            ) }
            { ( searching && indexState === 'loading' || indexState === 'failed' ) &&
              <div className="blog-search-status">
                { indexState === 'loading'
                  ? <ContextualFeedback kind="processing" title="Searching available posts while the archive loads…" />
                  : <><ContextualFeedback kind="retry" title={ searching ? 'The full archive is unavailable. These matches come only from the posts already loaded, so other matching posts may exist.' : 'The full archive is unavailable. You can still browse the available posts.' } />
                    <Button variant="secondary" icon="refresh" onClick={ () => { requested.current = false; setAttempt( n => n + 1 ); } }>Try again</Button></> }
              </div> }
            { searching && indexState === 'ready' && <p className="blog-search-status" role="status">{ visiblePosts.length } { visiblePosts.length === 1 ? 'result' : 'results' } across all blog categories</p> }

            { searching && visiblePosts.length > 0 ? (
              <section data-public-search-results="" aria-label="Matching posts">
                {visiblePosts.map((post,index)=><Link key={post.slug} href={`/post/${post.slug}/`} prefetch={false} data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)}>
                  <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={post.title} query={query}/></span><span data-public-search-result-detail="">{post.category||'Article'}</span></SearchResultCopy><SearchResultArrow/>
                </Link>)}
              </section>
            ) : visiblePosts.length > 0 ? (
              <div className="blog-shelf">
                <section ref={ shelfRef } className="post-grid" data-public-shelf-track="" aria-label={ searching ? 'Matching posts' : 'Published posts' }
                  tabIndex={ 0 } onScroll={ measureShelf } data-progress-ready={ canScrollShelf ? 'true' : undefined }>
                  { visiblePosts.map( post => (
                    <article key={ post.slug } data-post-slug={ post.slug } className="post-card" data-public-shelf-card="" data-public-shelf-palette="editorial"
                      style={ { '--blog-card-fill': cardPaletteBySlug.get( post.slug )?.fill, '--blog-card-accent': cardPaletteBySlug.get( post.slug )?.accent } as React.CSSProperties }>
                      <div className="post-copy">
                        { post.category && <span className="category">{ post.category }</span> }
                        <h2><Link href={ `/post/${post.slug}/` } prefetch={ false }><SearchMatchText text={ post.title } query={ query } /></Link></h2>
                        { post.excerpt && <p><SearchMatchText text={ post.excerpt } query={ query } /></p> }
                        { post.authorName && <div className="meta" data-wc-no-translate="true">{ post.authorName }</div> }
                      </div>
                    </article>
                  ) ) }
                </section>
                { canScrollShelf && <div className="blog-progress" data-public-shelf-progress="">
                  <PublicProgressSlider value={ shelfProgress } step={ 0.1 } onChange={ scrollShelf } aria-label="Scroll published posts" />
                </div> }
              </div>
            ) : (
              <div className="empty" data-public-state={ searching ? resolveDataState( { loading: indexState === 'loading', failure: indexState === 'failed' ? { kind: 'unavailable', retryable: true } : null, rowCount: 0 } ) : 'empty' } role={ searching && indexState === 'failed' ? 'alert' : undefined }>
                { searching ? ( indexState === 'loading' ? <DataLoading label="Loading all posts…" /> : indexState==='failed'?'Search is unavailable because the full archive could not be loaded. This does not mean no posts match. Try again.':'No matching posts. Try a related word or topic.' ) : 'No posts have been published yet.' }
              </div>
            ) }
          </>
        ) : <div className="empty" data-public-state="empty">No posts have been published yet.</div> }
        { !searching && archiveLinks.length > 0 && (
          <ArticleDirectory groups={ archiveLinks }
            label={ activeCategory === defaultCategory ? 'All articles' : activeCategory + ' articles' } />
        ) }
        <div className="blog-rss-foot"><RssIcon /></div>
      </div>

      <style jsx>{`
        .blog-shell{margin:0;min-width:0;max-width:100%;color:var(--public-text);font-family:var(--font-sans)}
        .category-switch{margin:0 0 32px}
        .blog-shelf{display:flex;flex-direction:column;min-width:0;max-width:100%;gap:0}
        .post-copy{display:flex;flex-direction:column;flex:1;min-width:0;padding:var(--public-shelf-card-padding)}
        .category{display:inline-block;align-self:flex-start;color:var(--public-brand-green);font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600;margin-bottom:12px}
        h2{font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);margin:0 0 12px;color:var(--public-brand-green)}
        h2::after{content:'';display:block;width:36px;max-width:100%;height:3px;margin-top:8px;border-radius:999px;background:var(--blog-card-accent,var(--public-brand-lime))}
        h2 :global(a){display:block;padding-block:8px;margin-block:-8px;color:var(--public-brand-green);text-decoration:none;text-underline-offset:3px}
        h2 :global(a:hover){text-decoration:underline}
        h2 :global(a:focus-visible){outline:3px solid var(--public-brand-green);outline-offset:3px;border-radius:2px}
        .post-copy p{font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-brand-green);margin:0 0 20px;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
        .meta{margin-top:auto;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600;line-height:var(--public-body-leading);color:var(--public-text)}
        .blog-search-status{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-text);margin:0 0 12px}
        .blog-search-status p{margin:0 0 8px}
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
          .category-switch{margin-bottom:24px}
          h2{font-size:var(--public-mobile-card-size)}
        }
        @media(forced-colors:active){h2::after{background:CanvasText}.post-grid:focus-visible,h2 :global(a:focus-visible){outline-color:Highlight}}
        @media(prefers-reduced-motion:reduce){.blog-search input,.category-switch :global(a){transition:none}}
      `}</style>
    </BlogHero>
  );
};

export default BlogIndexView;
