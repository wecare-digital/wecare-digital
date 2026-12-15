import { type PageCrumb } from '../../lib/breadcrumbs';
import { buildPageTitle } from '../../lib/page-title';
import type { GetStaticPaths, GetStaticProps } from 'next';
import type { CSSProperties, ReactNode } from 'react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import BlogHero from '../../components/BlogHero';
import { PUBLIC_SHELF_CARD_PALETTE, editorialCardSlot } from '../../lib/publicHeroRotation';
import {
  SOCIAL_CARD_URL, SOCIAL_CARD_W, SOCIAL_CARD_H, SOCIAL_CARD_TYPE, SOCIAL_CARD_ALT, SHARE_CARD_TYPE,
} from '../../config/share';
import { ORG_ID, ORIGIN, WEBSITE_ID, SITE_ENTITIES, ld } from '../../lib/schema';
import { getPublicBlogPost, listPublicBlogPosts, PublicBlogPost, type BlogCard } from '../../lib/public-blog';
import { loadBlogCardIndex } from '../../lib/blog-card-index';
import { rankBlogContent } from '../../lib/navigationSearch';
import SearchMatchText from '../../components/SearchMatchText';
import { SearchResultCopy, SearchResultArrow } from '../../components/SearchResultPresentation';
import { postContext, type PostLink } from '../../lib/post-neighbours';
import Breadcrumbs from '../../components/Breadcrumbs';
import BlogTags from '../../components/BlogTags';
import Button from '../../components/ui/Button';
import RssIcon from '../../components/RssIcon';
import { PublicSearchAccessories, PublicSearchLabel } from '../../components/PublicSearchControls';
import { PublicProgressSlider } from '../../components/PublicProgress';
import { usePublicShelf } from '../../components/public/usePublicShelf';
import { cleanReadingText, readingSections, readingContents, type ReadingNode as RicosNode } from '../../lib/blog-reading';

/**
 * EVERY FIELD BELOW `post` IS OPTIONAL, and that is not defensiveness - it is what keeps
 * BlogDesign.test.tsx compiling. Its two post-page tests render <BlogPostPage post={ samplePost } />
 * with no other props, so a required prop here would break them, and they are the only guard on
 * this page's type rungs.
 * They are also genuinely absent in real cases: `newer` on the newest post in a stream, `older`
 * on the oldest, and all of them if the corpus fetch returns nothing during a build.
 */
interface Props {
  post: PublicBlogPost;
  newer?: PostLink;
  older?: PostLink;
  related?: PostLink[];
  streamHref?: string;
  streamLabel?: string;
}

function textRun ( node: RicosNode, key: string ): ReactNode {
  let child: ReactNode = inlineFormat( cleanReadingText( node.textData?.text || '' ) );
  for ( const decoration of node.textData?.decorations || [] ) {
    const type = String( decoration.type || '' ).toUpperCase();
    if ( type === 'BOLD' ) child = <strong>{ child }</strong>;
    if ( type === 'ITALIC' ) child = <em>{ child }</em>;
    if ( type === 'UNDERLINE' ) child = <u>{ child }</u>;
    if ( type === 'STRIKETHROUGH' ) child = <s>{ child }</s>;
    if ( type === 'LINK' ) {
      const href = decoration.linkData?.link?.url;
      if ( href ) child = <a href={ href }>{ child }</a>;
    }
  }
  return <Fragment key={ key }>{ child }</Fragment>;
}

function inlineNodes ( nodes: RicosNode[] = [], prefix = 'inline' ): ReactNode[] {
  return nodes.map( ( node, index ) => {
    if ( node.type === 'TEXT' ) return textRun( node, `${prefix}-${index}` );
    return <Fragment key={ `${prefix}-${index}` }>{ inlineNodes( node.nodes || [], `${prefix}-${index}` ) }</Fragment>;
  } );
}

function listItemContent ( node: RicosNode, prefix: string ): ReactNode {
  return ( node.nodes || [] ).map( ( child, index ) => {
    if ( child.type === 'HEADING' ) {
      return <p key={ `${prefix}-${index}` }><strong>{ inlineNodes( child.nodes || [], `${prefix}-${index}` ) }</strong></p>;
    }
    return renderRicosNode( child, `${prefix}-${index}` );
  } );
}

function renderRicosNode ( node: RicosNode, key: string ): ReactNode {
  switch ( node.type ) {
    case 'PARAGRAPH':
      if ( !( node.nodes || [] ).length ) return null;
      return <p key={ key }>{ inlineNodes( node.nodes || [], key ) }</p>;
    case 'HEADING': {
      const level = Math.max(2,Math.min(6,Math.trunc(Number(node.headingData?.level)||2)));
      const Heading = ('h'+level) as 'h2'|'h3'|'h4'|'h5'|'h6';
      return <Heading key={ key }>{ inlineNodes( node.nodes || [], key ) }</Heading>;
    }
    case 'BLOCKQUOTE':
      return <blockquote key={ key }>{ ( node.nodes || [] ).map( ( child, index ) => renderRicosNode( child, `${key}-${index}` ) ) }</blockquote>;
    case 'BULLETED_LIST':
      return <ul key={ key }>{ ( node.nodes || [] ).map( ( child, index ) => renderRicosNode( child, `${key}-${index}` ) ) }</ul>;
    case 'ORDERED_LIST':
      return <ol key={ key } start={ node.orderedListData?.start }>{ ( node.nodes || [] ).map( ( child, index ) => renderRicosNode( child, `${key}-${index}` ) ) }</ol>;
    case 'LIST_ITEM':
      return <li key={ key }>{ listItemContent( node, key ) }</li>;
    case 'TEXT':
      return textRun( node, key );
    case 'IMAGE':
    case 'GALLERY':
    case 'GIF':
    case 'VIDEO':
      return null;
    default:
      return <Fragment key={ key }>{ ( node.nodes || [] ).map( ( child, index ) => renderRicosNode( child, `${key}-${index}` ) ) }</Fragment>;
  }
}

function inlineFormat ( text: string ) {
  return text.split( /(\*\*[^*]+\*\*|\*[^*]+\*)/g ).filter( Boolean ).map( ( part, index ) => {
    if ( part.startsWith( '**' ) && part.endsWith( '**' ) ) {
      return <strong key={ index }>{ part.slice( 2, -2 ) }</strong>;
    }
    if ( part.startsWith( '*' ) && part.endsWith( '*' ) ) {
      return <em key={ index }>{ part.slice( 1, -1 ) }</em>;
    }
    return part;
  } );
}

/** The complete article and reading tail share one stable five-colour cycle. */
function postCardStyle(slot: number): CSSProperties {
  const pair = PUBLIC_SHELF_CARD_PALETTE[slot % PUBLIC_SHELF_CARD_PALETTE.length];
  return { '--blog-card-fill': pair.fill, '--blog-card-accent': pair.accent } as CSSProperties;
}

const EMPTY_RELATED: PostLink[] = [];

export default function BlogPostPage ( {
  post, newer, older, related = EMPTY_RELATED, streamHref = '/blog/', streamLabel = 'Blog',
}: Props ) {
  const canonical = `https://wecare.digital/post/${post.slug}/`;
  const title = buildPageTitle( post.seoTitle || post.title );
  const description = post.metaDescription || post.excerpt || '';

  const [ postSearchQuery, setPostSearchQuery ] = useState( '' );
  const [ postSearchRequested, setPostSearchRequested ] = useState( false );
  const [ postSearchCards, setPostSearchCards ] = useState<BlogCard[] | null>( null );
  const [ postSearchDone, setPostSearchDone ] = useState<{ attempt: number; status: 'ready' | 'failed' } | null>( null );
  const [ postSearchAttempt, setPostSearchAttempt ] = useState( 0 );
  const postSearchState: 'idle' | 'loading' | 'ready' | 'failed' = !postSearchRequested ? 'idle'
    : postSearchDone?.attempt === postSearchAttempt ? postSearchDone.status : 'loading';
  const seedCards = useMemo<BlogCard[]>( () => {
    const current: BlogCard = { slug: post.slug, title: post.title, excerpt: post.excerpt, category: post.category, tags: post.tags };
    return Array.from( new Map( [ current, ...related, ...( newer ? [ newer ] : [] ), ...( older ? [ older ] : [] ) ].map( card => [ card.slug, card ] as const ) ).values() );
  }, [ post, related, newer, older ] );
  useEffect( () => {
    if ( !postSearchRequested ) return;
    let active = true;
    loadBlogCardIndex( postSearchAttempt > 0 )
      .then( cards => {
        if ( !cards.length || !cards.some( card => card.slug === post.slug ) ) throw new Error( 'Blog index unavailable' );
        if ( active ) { setPostSearchCards( cards ); setPostSearchDone( { attempt: postSearchAttempt, status: 'ready' } ); }
      } )
      .catch( () => { if ( active ) { setPostSearchCards( null ); setPostSearchDone( { attempt: postSearchAttempt, status: 'failed' } ); } } );
    return () => { active = false; };
  }, [ postSearchRequested, postSearchAttempt, post.slug ] );
  const applyPostSearchQuery = ( value: string ) => {
    setPostSearchQuery( value.slice( 0, 120 ) );
    if ( value.trim() ) setPostSearchRequested( true );
  };
  const clearPostSearch = () => applyPostSearchQuery( '' );
  const trimmedPostQuery = postSearchQuery.trim();
  const postSearchResults = useMemo( () => trimmedPostQuery ? rankBlogContent( postSearchCards || seedCards, trimmedPostQuery ) : [], [ trimmedPostQuery, postSearchCards, seedCards ] );
  const author = cleanReadingText( post.authorName || 'Anew by WECARE.DIGITAL' ).trim() || 'Anew by WECARE.DIGITAL';
  const sections = useMemo( () => readingSections( ( post.richContent?.nodes || [] ) as RicosNode[], post.content || '', post.title, author ), [ post.richContent, post.content, post.title, author ] );
  const contents = useMemo( () => readingContents( sections ), [ sections ] );
  const readingCardsRef = useRef<HTMLDivElement>(null);
  // Content is always present and fully opaque at SSR, before hydration and without JS.
  // Only cards initially below the viewport receive a small one-shot enhancement.
  useEffect( () => {
    const root = readingCardsRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        if (!motion.matches) entry.target.setAttribute('data-reading-entered','true');
      }
    }, {threshold: 0});
    for (const card of root.querySelectorAll<HTMLElement>('.reading-card')) {
      if (card.hasAttribute('data-reading-entered')) continue;
      if (card.getBoundingClientRect().top >= window.innerHeight) observer.observe(card);
    }
    const stopOnReduce = () => { if (motion.matches) observer.disconnect(); };
    motion.addEventListener?.('change', stopOnReduce);
    return () => { observer.disconnect(); motion.removeEventListener?.('change', stopOnReduce); };
  }, [post.slug, sections]);
  const readingSlot = (index: number) => editorialCardSlot(post.slug,index);
  const newerSlot = readingSlot(sections.length);
  const olderSlot = readingSlot(sections.length + 1);
  const relatedSlot = (index: number) => readingSlot(sections.length + 2 + index);
  const { shelfRef, shelfProgress, canScrollShelf, measureShelf, scrollShelf } = usePublicShelf<HTMLUListElement>( related );
  /**
   * THE STORED-SCHEMA BRANCH IS NOW VALIDATED RATHER THAN TRUSTED.
   *
   * `post.jsonLd` is `{}` for any post whose draft stored no schema — the native blog pipeline
   * passes `draft.jsonLd or {}` straight through — so this branch is effectively dead today and
   * the fallback below is what actually ships. The guard
   * matters anyway, because the old test was truthiness of the OBJECT: `{ blogPosting: {} }`
   * is truthy, so the day that pipeline is wired, a `{}` would have been emitted verbatim as a
   * JSON-LD block with no `@context` and no `@type`. An empty schema block is worse than none:
   * a validator reports it against the page rather than ignoring it.
   */
  const storedSchema = post.jsonLd?.blogPosting;
  const useStored = !!storedSchema
    && typeof storedSchema === 'object'
    && typeof ( storedSchema as Record<string, unknown> )[ '@type' ] === 'string';
  const articleSchema = useStored ? storedSchema : {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': `${canonical}#article`,
    headline: post.title,
    description,
    url: canonical,
    // NO `image`, DELIBERATELY. This carried the brand logo (SOCIAL_CARD_URL) on every post, on
    // the belief that Google requires it. Google's Article documentation now says "There are no
    // required properties" and asks for images "relevant to the article, rather than logos" -
    // so the logo was a claim about each post that bought nothing. No post renders an image of
    // its own (IMAGE nodes render null and coverImage is empty across the corpus); add `image`
    // only from a real, visible post image. tools/audit/schemacheck.js refuses the logo here.
    // The logo stays where it is accurate: og:image below and Organization.logo.
    datePublished: post.publishedDate || undefined,
    dateModified: post.modifiedDate || post.publishedDate || undefined,
    author: { '@type': 'Organization', name: post.authorName || 'Anew by WECARE.DIGITAL' },
    // A REFERENCE now, not a second anonymous Organization. This used to inline
    // `{ name, url }` — no `@id`, no logo — because the real `#organization` node lives in
    // _app.tsx's <Head>, which is suppressed on this route. It is no longer suppressed
    // anywhere: ORGANIZATION is emitted below from lib/schema.ts, so this `@id` resolves.
    publisher: { '@id': ORG_ID },
    // Ties the article to the page carrying it. Absent before, and it is what stops the
    // BlogPosting reading as an entity that merely happens to be on this URL.
    // A COMPLETE WebPage node, not a typed stub. `{ '@type': 'WebPage', '@id': ... }` carries a
    // @type, so it asserts an entity rather than referencing one - and schemacheck.js correctly
    // failed it on all 1,279 posts for having no `name` or `url`. Completing it is the better
    // answer than removing the @type: a post route otherwise has no WebPage entity at all,
    // where every marketing route gets one from _app.tsx's graph.
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${canonical}#webpage`,
      url: canonical,
      name: post.title,
      isPartOf: { '@id': WEBSITE_ID },
    },
    // INLINE DEFINITION, NOT A BARE REFERENCE. `{ '@id': '…/blog/#blog' }` alone was the first
    // version of this line and `tools/audit/schemacheck.js` failed it on all 1,279 posts: the
    // full Blog node is only emitted on /blog/ page 1, so the reference dangled everywhere
    // else. Carrying @type/url/name makes it a partial restatement with consistent values,
    // which is exactly what BlogIndexHead.tsx does for the same node and for the same reason.
    isPartOf: {
      '@type': 'Blog',
      '@id': `${ORIGIN}/blog/#blog`,
      url: `${ORIGIN}/blog/`,
      name: 'WECARE.DIGITAL Blog',
    },
    inLanguage: 'en-IN',
  };
  /*
   * NO Recipe NODE. src/lib/recipe-schema.ts derived one for the ~440 posts with Ingredients and
   * Method headings, and it was withdrawn on 2026-10-25 for two reasons, either sufficient:
   *   - its `image` was the brand logo. Google's Recipe guidance makes image REQUIRED and
   *     defines it as an image of the completed dish; a logo in that slot is a claim made only
   *     to satisfy the validator, which .kiro/steering/00-common.md forbids;
   *   - it was emitted with no `@context`, so it was not valid schema.org JSON-LD at all.
   * Restore it (from git history) only alongside a real, visible photo of each dish.
   */

  const crumbs: PageCrumb[] = [
    { name: 'Home', href: '/' }, { name: 'Blog', href: '/blog/' }, { name: post.title },
  ];
  return (
    <>
      <Head>
        <title>{ title }</title>
        <meta name="description" content={ description } />
        <link rel="canonical" href={ canonical } />
        {/* RSS AUTODISCOVERY. A feed reader opening any post finds the blog's feed from this
            tag, and search engines read it as a freshness/alternate-format signal. The feed is
            generated post-build by scripts/generate-blog-rss.js and served at /blog/rss.xml.
            Title names the feed, not the post, because the href is the blog feed. */}
        <link rel="alternate" type="application/rss+xml" title="WECARE.DIGITAL Blog"
          href={ `${ORIGIN}/blog/rss.xml` } />
        <meta name="robots" content={ post.robots || 'index, follow, max-image-preview:large' } />
        <meta property="og:type" content="article" />
        <meta property="og:title" content={ title } />
        <meta property="og:description" content={ description } />
        <meta property="og:url" content={ canonical } />
        <meta property="og:site_name" content="WECARE.DIGITAL" />
        <meta property="og:locale" content="en_IN" />
        {/* THE CARD THIS PAGE NEVER HAD. og:image, twitter:image and a large twitter:card live in
            the sitewide Head in _app.tsx, and that Head is suppressed for the five content routes
            because they declare their own - so a post, the single most shared kind of page on this
            site, unfurled with no image anywhere. Measured live before this change: og:image
            MISSING, twitter:image MISSING, twitter:card "summary".
            Values from config/share.ts so the card has one definition; see that file for why the
            marketing branch in _app.tsx still carries its own literals and what holds the two
            equal. */}
        <meta property="og:image" content={ SOCIAL_CARD_URL } />
        <meta property="og:image:secure_url" content={ SOCIAL_CARD_URL } />
        <meta property="og:image:type" content={ SOCIAL_CARD_TYPE } />
        <meta property="og:image:width" content={ SOCIAL_CARD_W } />
        <meta property="og:image:height" content={ SOCIAL_CARD_H } />
        <meta property="og:image:alt" content={ SOCIAL_CARD_ALT } />
        {/* WAS "summary", WHICH WAS THE WRONG CARD EVEN ONCE AN IMAGE EXISTED. The small card
            crops to a square thumbnail, and the asset is 16:9 - a wordmark loses both ends. */}
        <meta name="twitter:card" content={ SHARE_CARD_TYPE } />
        <meta name="twitter:title" content={ title } />
        <meta name="twitter:description" content={ description } />
        <meta name="twitter:image" content={ SOCIAL_CARD_URL } />
        <meta name="twitter:image:alt" content={ SOCIAL_CARD_ALT } />
        {/* THE SITE-LEVEL ENTITIES, which this route did not carry.
            _app.tsx's <Head> is suppressed for every blog and post route (isContentPublic), so
            Organization and WebSite were absent from all 1,279 posts and ~54 index pages - about
            98% of the indexable site. That is also why `publisher` here used to inline an
            anonymous copy instead of referencing #organization: the node genuinely did not
            exist on this page. Emitting it from lib/schema.ts fixes both at once, and there is
            no duplicate risk because the suppression still holds - this is the only Head on
            this route that carries them. */}
        { SITE_ENTITIES.map( ( entity, index ) => (
          <script key={ `site-entity-${index}` } type="application/ld+json"
            dangerouslySetInnerHTML={ ld( entity ) } />
        ) ) }
        <script type="application/ld+json" dangerouslySetInnerHTML={ ld( articleSchema ) } />
        {/* NO FAQPage here, even when the API attaches `jsonLd.faqSchema`. This template renders
            no FAQ section, so emitting the API's FAQ markup would describe questions a reader
            cannot see, which structured-data policy forbids (and Google no longer shows FAQ rich
            results anyway). Re-add it only together with a visible FAQ block that renders the
            same questions and answers. No exported post carried one on 2026-10-27. */}
      </Head>
      {/* A common Blog masthead never changes with the selected article. */}
      <BlogHero articleTitle={ post.title }>
        <article className="article-shell" data-public-post-type="home">
          {/* A REAL TRAIL, replacing a single "← Blog" back link at 13px/650 - the only
              control on this page below the site's 12px/700 smallest UI rung. The page's own
              JSON-LD has always declared a BreadcrumbList; now the page shows one. */}
          <Breadcrumbs items={ crumbs.map( ( { name, href } ) => ( { label: name, href } ) ) } />
          {/* The shared search responds to typing and voice on the article itself.
              The GET action also preserves the native Enter-to-search fallback. */}
          <form className="post-search" data-public-search-field="standard" data-public-task-frame-exempt="Inline article search and matching results use the unframed shared search pattern." role="search" action="/blog/" method="get">
            <label className="post-search-sr" htmlFor="post-q">Search the blog</label>
            <PublicSearchLabel>{ 'Search posts' }</PublicSearchLabel>
            <input id="post-q" name="q" type="search" maxLength={ 120 } autoComplete="off" placeholder="Search posts" value={ postSearchQuery }
              onFocus={ () => setPostSearchRequested( true ) }
              onChange={ e => applyPostSearchQuery( e.target.value ) }
              onKeyDown={ e => { if ( e.nativeEvent.isComposing ) return; if ( e.key === 'Escape' && postSearchQuery ) { e.preventDefault(); clearPostSearch(); } } } />
            <PublicSearchAccessories query={ postSearchQuery } onClear={ clearPostSearch } onTranscript={ applyPostSearchQuery } />
            { trimmedPostQuery && (
              <section className="post-search-results" data-public-search-results="" aria-busy={ postSearchState === 'loading' } aria-label="Matching posts">
                <p data-public-search-result-status="" role="status" aria-live="polite">
                  { postSearchState === 'ready'
                    ? ( postSearchResults.length ? postSearchResults.length + ( postSearchResults.length === 1 ? ' matching post' : ' matching posts' ) : 'No matching posts.' )
                    : postSearchState === 'failed' ? 'Full archive unavailable. Searching available posts.' : 'Searching available posts while the archive loads…' }
                </p>
                { postSearchState === 'failed' && <Button variant="secondary" icon="refresh" onClick={ () => setPostSearchAttempt( value => value + 1 ) }>Try again</Button> }
                { postSearchResults.length > 0 && <ul>
                  { postSearchResults.slice( 0, 8 ).map( card => (
                    <li key={ card.slug }><Link href={ '/post/' + card.slug + '/' } prefetch={ false } onClick={ clearPostSearch } data-public-search-result-row="" data-public-search-result-layout="stacked">
                      <SearchResultCopy><span data-public-search-result-title=""><SearchMatchText text={ card.title } query={ trimmedPostQuery } /></span>{ card.category && <small data-public-search-result-detail="">{ card.category }</small> }</SearchResultCopy><SearchResultArrow />
                    </Link></li>
                  ) ) }
                </ul> }
                { postSearchResults.length > 8 && <Link className="post-search-all" href={ '/blog/?q=' + encodeURIComponent( trimmedPostQuery ) } prefetch={ false }>View all results</Link> }
              </section>
            ) }
          </form>
          <header key={ post.slug } className="post-article-header">
            { post.category && <div className="category">{ post.category }</div> }
            <h1 className="post-title">{ post.title }</h1>
            {/* Keep published dates in structured data only; author names are not translated. */}
            <div className="byline" data-wc-no-translate="true">
              <span className="byline-mark" aria-hidden="true">{ Array.from( author )[0]?.toUpperCase() }</span>
              <span>{ author }</span>
            </div>
          </header>
          { contents.length > 0 && (
            <nav className="post-contents" aria-label="In this article">
              <h2>In this article</h2>
              <ul>{ contents.map( section => <li key={ section.id }><a href={ '#'+section.id }>{ section.heading }</a></li> ) }</ul>
            </nav>
          ) }
          <div key={ post.slug } ref={ readingCardsRef } className="content" data-public-reading-cards="">
            { sections.map( ( section, index ) => (
              <div key={ section.id } id={ section.id } className="reading-card" data-article-card-slot={ readingSlot(index) } style={ postCardStyle(readingSlot(index)) }>
                { section.blocks.map( ( node, block ) => renderRicosNode( node, section.id+'-'+block ) ) }
              </div>
            ) ) }
          </div>
          { Boolean( post.tags?.some( tag => tag.trim() ) ) && (
            <section className="post-topics" aria-labelledby="post-topics-title">
              <h2 id="post-topics-title">Explore topics</h2>
              <BlogTags tags={ post.tags || [] } className="tags" ariaLabel="Tags on this post" />
            </section>
          ) }

          {/* Contribute + Subscribe + Share is mounted once by _app after the route policy.
              This article therefore owns only its reading-tail navigation and related posts. */}

          {/* The full reading tail is visible at first paint. Adjacent articles keep the
              category's newest-first sequence, rel=prev/next, and neutral unavailable ends.
              All available links share the five-colour Shop/Blog palette. */}
          <nav className="post-nav" aria-label="Newer and older posts">
            { newer
              ? <Link className="post-nav-step is-prev" data-post-card-slot={ newerSlot } style={ postCardStyle(newerSlot) } rel="prev" href={ `/post/${newer.slug}/` }>
                <span className="post-nav-dir"><i className="post-nav-mark" aria-hidden="true" />Newer</span>
                <span className="post-nav-name">{ newer.title }</span>
              </Link>
              : <span className="post-nav-step is-prev is-off" aria-hidden="true">
                <span className="post-nav-dir"><i className="post-nav-mark" />Newer</span>
                <span className="post-nav-name">This is the newest</span>
              </span> }
            { older
              ? <Link className="post-nav-step is-next" data-post-card-slot={ olderSlot } style={ postCardStyle(olderSlot) } rel="next" href={ `/post/${older.slug}/` }>
                <span className="post-nav-dir">Older<i className="post-nav-mark" aria-hidden="true" /></span>
                <span className="post-nav-name">{ older.title }</span>
              </Link>
              : <span className="post-nav-step is-next is-off" aria-hidden="true">
                <span className="post-nav-dir">Older<i className="post-nav-mark" /></span>
                <span className="post-nav-name">This is the oldest</span>
              </span> }
          </nav>

          {/* Related articles retain their semantic h2/h3 hierarchy and the shared shelf palette. */}
          <section className="post-related" aria-labelledby="post-related-title">
              <h2 className="post-related-title" id="post-related-title">Continue reading</h2>
              { related.length > 0 && <ul ref={ shelfRef } className="post-related-list" data-public-shelf-track="" data-public-reading-shelf="" aria-label="Recommended posts" tabIndex={ 0 } onScroll={ measureShelf } data-progress-ready={ canScrollShelf ? 'true' : undefined }>
                { related.map( ( item, index ) => (
                  <li key={ item.slug } className="post-related-card" data-public-shelf-card="" data-public-shelf-palette="editorial" data-post-card-slot={ relatedSlot(index) } style={ postCardStyle(relatedSlot(index)) }>
                    <h3><Link href={ `/post/${item.slug}/` } prefetch={ false }>{ item.title }</Link></h3>
                  </li>
                ) ) }
              </ul> }
              { canScrollShelf && <div className="post-related-progress" data-public-shelf-progress="">
                <PublicProgressSlider value={ shelfProgress } step={ 0.1 } onChange={ scrollShelf } aria-label="Scroll recommended posts" />
              </div> }
              {/* Back to the listing this post is actually on - /blog/ for the default category,
                  /blog/topic/<slug>/ for the others. The same branch BlogIndexView uses for its
                  pills, so the link cannot point at a listing that does not contain this post. */}
              <Link className="post-related-all" data-wc-action="secondary" data-wc-action-arrow="" href={ streamHref }>
                All { streamLabel } posts
              </Link>
            </section>

          {/* THE RSS SUBSCRIBE AFFORDANCE, icon-only, at the foot of the post - the same control
              /blog/ and the /anew/ panel place below their lists, so every blog surface advertises
              the feed with one shared lime glyph. On owner instruction it is on the post page too.
              NOTE: /blog/rss.xml is written by scripts/generate-blog-rss.js at build time into
              out/, so this link resolves on the built/live site but 404s on `next dev`, which does
              not run that generator. */}
          <div className="post-rss">
            <RssIcon />
          </div>
        </article>
      </BlogHero>
      <style jsx>{`
        /* Center the reading column within the actual safe content pane, not
           across an occluded fold hinge. Keep narrative at its logical start. */
        .article-shell{box-sizing:border-box;width:100%;min-width:0;max-width:var(--public-reading-max);margin:0 auto;color:var(--public-text);font-family:var(--font-sans);overflow-wrap:anywhere;text-align:start}
        .post-search{position:relative;margin:0 0 32px;max-width:520px;min-width:0}
        .post-search-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
        .post-search input{width:100%;min-width:0;box-sizing:border-box;height:var(--public-search-height);padding-block:0;padding-inline:10px var(--public-search-end-padding,44px);font-size:var(--public-data-size);font-family:inherit;color:var(--public-brand-green);background:transparent;border:0;border-bottom:2px solid var(--public-search-underline);border-radius:var(--public-hover-radius);outline:none;transition:border-color .2s,box-shadow .2s}
        .post-search input:not(:placeholder-shown){padding-inline-end:90px;padding-inline-end:var(--public-search-end-padding,90px)}
        .post-search input::-webkit-search-cancel-button,.post-search input::-webkit-search-decoration{display:none;-webkit-appearance:none}
        .post-search input::-ms-clear{display:none}
        .post-search input::placeholder{color:var(--public-muted)}
        .post-search input:focus-visible{border-bottom-color:var(--public-search-underline);box-shadow:var(--public-search-focus-shadow)}
        .post-search-results{flex:0 0 100%;width:100%;min-width:0;box-sizing:border-box;padding:var(--space-2) 0;color:var(--public-brand-green);border-radius:var(--public-search-field-radius);background:var(--public-bg)}
        .post-search-results p{margin:var(--space-2) 0}
        .post-search-results ul{list-style:none;padding:0;margin:0;max-height:360px;overflow:auto}
        .post-search-results li{margin:0;padding:0}
        .post-search-results :global(a){display:grid;grid-template-columns:minmax(0,1fr) 24px;align-items:center;min-height:var(--tap-min);box-sizing:border-box;border-radius:var(--public-picker-option-radius);padding:var(--space-4);text-decoration:none;color:var(--public-brand-green);overflow-wrap:anywhere;gap:var(--space-3)}
        .post-search-results :global(a:hover){background:var(--public-search-result-active-surface)}
        .post-search-results :global(a:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:-2px}
        .post-search-results :global(small){color:var(--public-muted);font-size:var(--public-supporting-size)}

        .category{display:block;max-width:100%;color:var(--public-muted);font-size:var(--public-meta-size);font-weight:600;line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);margin-bottom:16px;overflow-wrap:anywhere}
        .post-article-header{min-width:0;margin:0 0 24px;padding:var(--public-card-padding);border:1px solid var(--public-hairline);border-radius:var(--public-editorial-card-radius);background:var(--public-bg);box-sizing:border-box}
        .post-title{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:0 0 16px;overflow-wrap:anywhere;text-wrap:balance}
        .byline{display:flex;align-items:center;gap:10px;min-width:0;font-size:var(--public-meta-size);font-weight:600;letter-spacing:var(--public-body-tracking);line-height:var(--public-body-leading);color:var(--public-text);margin:0}
        .byline-mark{display:flex;align-items:center;justify-content:center;flex:0 0 40px;width:40px;height:40px;border-radius:50%;background:var(--public-brand-lime);color:var(--public-brand-green);font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight)}
        .byline span:last-child{min-width:0;overflow-wrap:anywhere}
        .post-contents{box-sizing:border-box;min-width:0;background:var(--public-home-surface);border:1px solid var(--public-brand-lime);border-radius:var(--public-editorial-card-radius);padding:var(--public-card-padding);margin:0 0 24px}
        .post-contents h2{margin:0 0 8px;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
        .post-contents ul{list-style:none;margin:0;padding:0}
        .post-contents li+li{border-top:1px solid var(--public-hairline)}
        .post-contents a{display:flex;align-items:center;min-height:var(--tap-min);padding:6px 0;color:var(--public-brand-green);font-size:var(--public-body-size);line-height:var(--public-body-leading);text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
        .post-contents a:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px}


        /* Home is the typography authority for rich content AND plain-text
           fallback: the root promotes these same tokens on phone, coarse-pointer
           tablet and two-segment foldables. No article-specific font ladder. */
        .content{display:flex;flex-direction:column;gap:16px;min-width:0;max-width:100%;font-family:inherit;font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body);overflow-wrap:anywhere}
        .reading-card{box-sizing:border-box;min-width:0;max-width:100%;color:var(--public-text);padding:var(--public-card-padding);border:1px solid var(--blog-card-accent,var(--public-brand-lime));border-radius:var(--public-editorial-card-radius);background:var(--blog-card-fill,var(--public-home-surface));scroll-margin-top:calc(var(--public-shell-header-height) + 24px);overflow-wrap:anywhere}
        .reading-card > :global(:first-child){margin-top:0}
        .reading-card > :global(:last-child){margin-bottom:0}
        .reading-card > :global(h2::after),.reading-card > :global(h3::after),.reading-card > :global(h4::after),.reading-card > :global(h5::after),.reading-card > :global(h6::after){content:'';display:block;width:36px;max-width:100%;height:3px;margin-top:10px;border-radius:999px;background:var(--blog-card-accent,var(--public-brand-lime))}
        .content :global(p),.content :global(li){font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}
        .content :global(p){margin:0;white-space:pre-line}
        .reading-card > :global(* + p){margin-top:20px}
        .content :global(p + p){margin-top:20px}
        .content :global(li p + p){margin-top:12px}
        .content :global(h2){font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:28px 0 14px;overflow-wrap:anywhere}
        .content :global(h3){font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading);margin:24px 0 12px;overflow-wrap:anywhere}
        .content :global(h4),.content :global(h5),.content :global(h6){font-size:var(--public-body-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-body-tracking);color:var(--public-heading);margin:20px 0 10px;overflow-wrap:anywhere}
        .reading-card > :global(h2 + p),.reading-card > :global(h3 + p),.reading-card > :global(h4 + p),.reading-card > :global(h5 + p),.reading-card > :global(h6 + p){margin-top:0}
        .reading-card > :global(:first-child){margin-top:0}
        .reading-card > :global(:last-child){margin-bottom:0}
        .content :global(ul),.content :global(ol){margin:16px 0;padding-inline-start:clamp(16px,4vw,28px);min-width:0;box-sizing:border-box}
        .content :global(li + li){margin-top:10px}
        .content :global(li::marker){color:var(--public-brand-green);font-weight:var(--public-card-weight)}
        .content :global(li ul),.content :global(li ol){margin:10px 0}
        .content :global(blockquote){box-sizing:border-box;min-width:0;margin:24px 0;padding:var(--public-card-padding-mobile);border-inline-start:3px solid var(--public-brand-green);border-radius:9px;background:var(--public-bg);font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);color:var(--public-body)}
        .content :global(blockquote p){font:inherit;color:inherit;letter-spacing:inherit}
        .content :global(a){color:var(--public-brand-green);text-decoration:underline;text-underline-offset:3px;overflow-wrap:anywhere}
        .content :global(a:hover){text-decoration-thickness:2px}
        .content :global(a:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:2px}
        .content :global(strong){font-weight:var(--public-card-weight)}
        /* Reading-page tags wrap within the column (including fold cover and
           hinge panes); Anew's card-specific tag layout remains independent. */
        .post-topics{margin-top:40px;min-width:0}
        .post-topics h2{margin:0 0 16px;font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading)}
        .article-shell :global(.tags){margin-top:0;border-top:0;padding:4px 4px 6px;flex-wrap:wrap;overflow:visible;min-width:0;max-width:100%;box-sizing:border-box}
        .article-shell :global(.tags a){min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}

        /* Keep reading navigation visible even before hydration and at restored scroll. */
        .post-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:var(--public-hero-section-gap);padding-top:24px;border-top:1px solid var(--public-hairline);min-width:0}
        .post-nav :global(.post-nav-step){display:flex;flex-direction:column;align-items:flex-start;gap:8px;box-sizing:border-box;min-width:0;min-height:44px;padding:var(--public-card-padding);background:var(--blog-card-fill,var(--public-card-surface));border:1px solid var(--blog-card-accent,var(--public-card-hairline));border-radius:var(--public-editorial-card-radius);color:var(--public-brand-green);text-decoration:none;overflow-wrap:anywhere;box-shadow:none}
        .post-nav :global(a.post-nav-step:hover .post-nav-name){text-decoration:underline;text-underline-offset:3px}
        .post-nav :global(.post-nav-step:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}
        .post-nav :global(.post-nav-step.is-off){background:var(--public-card-surface);border-color:var(--public-card-hairline);color:var(--public-muted);cursor:default}
        .post-nav :global(.post-nav-step.is-next){align-items:flex-end;text-align:end}
        .post-nav :global(.post-nav-dir){display:inline-flex;align-items:center;gap:8px;max-width:100%;font-size:var(--public-meta-size);font-weight:600;line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking)}
        .post-nav :global(a.post-nav-step .post-nav-dir){background:var(--blog-card-accent);padding:4px 10px;border-radius:999px;box-sizing:border-box;flex-wrap:wrap}
        .post-nav :global(.post-nav-mark),.post-related :global(.post-nav-mark){width:6px;height:6px;flex:0 0 auto;border-top:2px solid currentColor;border-right:2px solid currentColor}
        .post-nav :global(.is-prev .post-nav-mark){transform:rotate(-135deg)}
        .post-nav :global(.is-next .post-nav-mark),.post-related :global(.post-nav-mark){transform:rotate(45deg)}
        :global([dir='rtl']) .post-nav :global(.is-prev .post-nav-mark){transform:rotate(45deg)}
        :global([dir='rtl']) .post-nav :global(.is-next .post-nav-mark),:global([dir='rtl']) .post-related :global(.post-nav-mark){transform:rotate(-135deg)}
        .post-nav :global(.post-nav-name){max-width:100%;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);overflow-wrap:anywhere}

        /* Continue reading is a native shelf; the full article above is never a carousel. */
        .post-related{margin-top:var(--public-hero-section-gap);padding-top:24px;border-top:1px solid var(--public-hairline);min-width:0}
        .post-related-title{margin:0 0 24px;font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);color:var(--public-heading);overflow-wrap:anywhere}
        .post-related-list{min-width:0;align-items:stretch}
        .post-related-list[data-public-reading-shelf] > .post-related-card{flex:0 0 min(100%,300px);min-height:0;height:auto}
        .post-related-progress{margin-top:8px;min-width:0}
        .post-related-card{display:flex;min-width:0;color:var(--public-text);overflow-wrap:anywhere;border-radius:var(--public-editorial-card-radius);box-shadow:none}
        .post-related-card h3{margin:0;flex:1;min-width:0;font-size:var(--public-feature-heading-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-heading)}
        .post-related-card h3 :global(a){display:flex;flex-direction:column;justify-content:space-between;gap:12px;height:100%;min-height:44px;box-sizing:border-box;padding:var(--public-shelf-card-padding);color:var(--public-brand-green);text-decoration:none;overflow-wrap:anywhere}
        .post-related-card h3 :global(a)::after{content:'';display:block;width:36px;max-width:100%;height:3px;margin-top:0;border-radius:999px;background:var(--blog-card-accent,var(--public-brand-lime));flex:0 0 auto}
        .post-related-card h3 :global(a:hover),.post-related-card h3 :global(a:focus-visible){text-decoration:underline;text-underline-offset:3px}
        .post-related-card h3 :global(a:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px;border-radius:var(--public-editorial-card-radius)}
        /* Non-Home labelled actions follow the shared Submit Request action
           foundation; keep a matching local fallback if the root theme is absent. */
        .post-related :global(.post-related-all){display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;min-height:var(--public-form-control-height);max-width:100%;min-width:0;margin-top:24px;padding:10px 18px;border:0;border-radius:var(--public-control-radius);background:var(--public-action-fill);color:var(--public-brand-green);font:700 var(--public-responsive-cta-size)/1.35 var(--font-sans);text-align:center;text-decoration:underline;text-underline-offset:4px;white-space:normal;overflow-wrap:anywhere;box-shadow:none;transform:none}
        .post-related :global(.post-related-all:hover){background:var(--public-button-hover);transform:none;box-shadow:none}
        .post-related :global(.post-related-all:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}
        .post-rss{display:flex;justify-content:flex-end;margin:48px 0 0}

        /* Use one-column reading furniture on a phone or a reported fold pane,
           not just the outer screen width. Never shrink body text to fit. */
        @media(max-width:767px),(horizontal-viewport-segments:2){
          .post-search{max-width:100%}
          .post-search input{font-size:var(--public-mobile-form-font-size)}
          .post-article-header{margin-bottom:24px}
          .content :global(h2){margin-top:24px}
          .reading-card > :global(h2:first-child){margin-top:0}
          .post-nav{grid-template-columns:minmax(0,1fr);gap:12px}
          .content{gap:12px}
          .reading-card,.post-article-header,.post-contents{padding:var(--public-card-padding-mobile)}
          .post-nav :global(.post-nav-step){padding:var(--public-card-padding-mobile)}
          .post-nav :global(.post-nav-step.is-next){align-items:flex-start;text-align:start}
          .post-related :global(.post-related-all){width:100%}
        }
        @media(min-width:768px) and (max-width:1024px) and (any-pointer:coarse){
          .post-search input{font-size:var(--public-mobile-form-font-size)}
        }
        @media(max-width:279px){
          .article-shell{--public-section-size:26px}
          .post-nav :global(.post-nav-step),.reading-card,.post-article-header,.post-contents{padding:var(--public-card-padding-reflow)}
          .post-related :global(.post-related-all){padding-inline:8px}
        }
        @media(forced-colors:active){
          .post-nav :global(.post-nav-step),.reading-card,.post-contents,.post-article-header,.post-related :global(.post-related-all){border:1px solid CanvasText}
          .content :global(blockquote){border-inline-start-color:CanvasText}
          .post-nav :global(a.post-nav-step .post-nav-dir){border:1px solid CanvasText}
          .post-related-card h3 :global(a)::after{background:CanvasText}
          .post-contents a:focus-visible,.content :global(a:focus-visible),.post-nav :global(.post-nav-step:focus-visible),.post-related-card h3 :global(a:focus-visible),.post-related :global(.post-related-all:focus-visible){outline-color:Highlight}
        }
        /* Gentle finite motion, never a content-visibility or loading gate. */
        @media(prefers-reduced-motion:no-preference){
          .post-title{animation:blog-title-enter .32s cubic-bezier(.16,1,.3,1) both}
          .category,.byline{animation:blog-meta-enter .24s ease-out both}
          .reading-card[data-reading-entered="true"]{animation:blog-card-enter .32s cubic-bezier(.16,1,.3,1) both}
          .reading-card[data-reading-entered="true"] > :global(h2::after),.reading-card[data-reading-entered="true"] > :global(h3::after),.reading-card[data-reading-entered="true"] > :global(h4::after),.reading-card[data-reading-entered="true"] > :global(h5::after),.reading-card[data-reading-entered="true"] > :global(h6::after){animation:blog-accent-enter .32s cubic-bezier(.16,1,.3,1) both;transform-origin:0 50%}
          :global([dir='rtl']) .reading-card[data-reading-entered="true"] > :global(h2::after),:global([dir='rtl']) .reading-card[data-reading-entered="true"] > :global(h3::after),:global([dir='rtl']) .reading-card[data-reading-entered="true"] > :global(h4::after),:global([dir='rtl']) .reading-card[data-reading-entered="true"] > :global(h5::after),:global([dir='rtl']) .reading-card[data-reading-entered="true"] > :global(h6::after){transform-origin:100% 50%}
          @keyframes blog-title-enter{from{transform:translateY(4px)}to{transform:none}}
          @keyframes blog-meta-enter{from{opacity:.85}to{opacity:1}}
          @keyframes blog-card-enter{from{transform:translateY(8px)}to{transform:none}}
          @keyframes blog-accent-enter{from{transform:scaleX(.4)}to{transform:none}}
        }
        @media(prefers-reduced-motion:reduce){
          .post-search input,.post-related :global(.post-related-all){transition:none}
          .post-title,.category,.byline,.reading-card{animation:none;transform:none;opacity:1}
        }
      `}</style>
    </>
  );
}

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await listPublicBlogPosts();
  return {
    paths: posts.map( post => ( { params: { slug: post.slug } } ) ),
    fallback: false,
  };
};

export const getStaticProps: GetStaticProps<Props> = async ( context ) => {
  const slug = String( context.params?.slug || '' );
  const post = await getPublicBlogPost( slug );
  if ( !post ) return { notFound: true };
  /* FREE, because getStaticPaths above already pulled the corpus through the memoised fetch in
   * listPublicBlogPosts and postContext builds its tag index once for the whole build. What this
   * adds to the page is five slug/title pairs - about 0.4 kB - not a category of cards.
   * Spread rather than assigned key by key: newer and older are absent at the ends of a stream,
   * and Next refuses to serialise an explicit undefined in props. */
  const around = await postContext( slug );
  return { props: { post, ...around } };
};
