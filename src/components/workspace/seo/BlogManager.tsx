import { scheduleRequest } from '../../../lib/scheduleRequest';
import WorkspaceSearchField from '../../../components/ui/WorkspaceSearchField';
/**
 * Native blog browser.
 *
 * Editorial auditing and rewriting are handled outside the Workspace. This surface only
 * lists the published native posts so operators can locate and open them.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Layout from '../../../components/Layout';
import SEO from '../../../components/SEO';
import Table from '../../../components/ui/Table';
import { seoToolsFetch } from '../../../api/seo';

interface PageProps { signOut?: () => void; user?: any; embedded?: boolean; }
interface BlogPost {
  id: string;
  title: string;
  slug: string;
  category: string;
  url: string;
  publishedDate: string;
  modifiedDate: string;
  seoTitle: string;
}

const BlogManager: React.FC<PageProps> = ( { signOut, user, embedded } ) => {
  const [ posts, setPosts ] = useState<BlogPost[]>( [] );
  const [ search, setSearch ] = useState( '' );
  const [ loading, setLoading ] = useState( true );
  const [ error, setError ] = useState( '' );

  const load = useCallback( async () => {
    setLoading( true );
    setError( '' );
    try {
      const response = await seoToolsFetch( 'blog-posts' );
      const data = await response.json();
      if ( !data.ok ) throw new Error( data.error || 'Could not load posts' );
      setPosts( data.posts || [] );
    } catch ( cause ) {
      setError( cause instanceof Error ? cause.message : 'Could not load posts' );
    } finally {
      setLoading( false );
    }
  }, [] );

  useEffect( () => scheduleRequest( () => { void load(); } ), [ load ] );

  const filtered = useMemo( () => {
    const q = search.trim().toLowerCase();
    if ( !q ) return posts;
    return posts.filter( post =>
      post.title?.toLowerCase().includes( q )
      || post.slug?.toLowerCase().includes( q )
      || post.category?.toLowerCase().includes( q )
      || post.seoTitle?.toLowerCase().includes( q ) );
  }, [ posts, search ] );

  const body = (
    <div className="inner-page" style={ { maxWidth: 1200 } }>
      <div style={ { display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'end', flexWrap: 'wrap' } }>
        <div>
          <h2 style={ { margin: 0 } }>Blog</h2>
          <p style={ { margin: '6px 0 0', color: 'var(--text-muted)' } }>
            Published native posts. Editorial audits and revisions are handled separately.
          </p>
        </div>
        <WorkspaceSearchField label="Search blog posts" value={search} onChange={setSearch} style={{width:"min(100%, 320px)"}} />
      </div>

      { loading && <p style={ { color: 'var(--text-muted)' } }>Loading posts…</p> }
      { error && <div role="alert" style={ { color: '#1f2937', marginTop: 16 } }>{ error }</div> }

      { !loading && !error && (
        <div style={ { marginTop: 18, overflowX: 'auto' } }>
          <Table<any> ariaLabel="Blog posts" keyField="_k" data={ filtered.map( ( post: any, _k: number ) => ( { ...post, _k: post.id || post.slug || _k } ) ) } columns={ [
              { key: 'title', header: 'Title', render: ( post: any ) => (
                <>
                  <strong>{ post.title }</strong>
                  <div style={ { color: 'var(--text-muted)', fontSize: 'var(--text-xs)', overflowWrap: 'anywhere' } }>
                    { post.slug }
                  </div>
                </>
              ) },
              { key: 'category', header: 'Category' },
              { key: 'modified', header: 'Modified', render: ( post: any ) => post.modifiedDate || post.publishedDate || '—' },
              { key: 'open', header: '', headerAriaLabel: 'Open', render: ( post: any ) => (
                <a href={ post.url || `/post/${ post.slug }/` } target="_blank" rel="noopener noreferrer">
                  Open
                </a>
              ) },
            ] } />
          <p style={ { color: 'var(--text-muted)', fontSize: 'var(--text-xs)' } }>
            Showing { filtered.length } of { posts.length } posts.
          </p>
        </div>
      ) }
    </div>
  );

  if ( embedded ) return body;
  return (
    <Layout user={ user } onSignOut={ signOut }>
      <SEO title="Blog" description="Published native blog posts" />
      { body }
    </Layout>
  );
};

export default BlogManager;
