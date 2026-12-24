import React from 'react';
import Link from 'next/link';
import { PUBLIC_SHELF_CARD_PALETTE } from '../lib/publicHeroRotation';

const tagIdentity = (tag: string) => tag.trim().normalize('NFC').toLowerCase();
export const tagHue = (tag: string): number => {
  let h = 0;
  const normalized = tagIdentity(tag);
  for (let i=0;i<normalized.length;i++) h = (h*33+normalized.charCodeAt(i)) >>> 0;
  return h % PUBLIC_SHELF_CARD_PALETTE.length;
};
interface BlogTagsProps {
  tags: string[];
  className?: string;
  ariaLabel?: string;
  tabIndex?: number;
}
/** A tag always uses its own deterministic shared palette pair, independently of article order. */
const BlogTags: React.FC<BlogTagsProps> = ({tags,className,ariaLabel='Tags',tabIndex}) => {
  const clean = Array.from(new Map((tags || []).map(t=>t.trim()).filter(Boolean).map(t=>[tagIdentity(t),t] as const)).values());
  if (!clean.length) return null;
  const navClass = ['tags',...(className ? className.split(/\s+/) : [])].filter((c,i,all)=>c&&all.indexOf(c)===i).join(' ');
  return (
    <nav className={ navClass } aria-label={ ariaLabel }>
      { clean.map(tag=>{
        const slot=tagHue(tag),pair=PUBLIC_SHELF_CARD_PALETTE[slot];
        return <Link key={ tagIdentity(tag) } href={ `/blog/?q=${encodeURIComponent(tag)}` } prefetch={ false }
          className={ `tag-h${slot}` } data-tag-color-slot={ slot }
          style={ {'--blog-tag-fill':pair.fill,'--blog-tag-accent':pair.accent} as React.CSSProperties }
          aria-label={ tag.toLowerCase()==='information' ? `Information articles — search posts tagged ${tag}` : `Search posts tagged ${tag}` } tabIndex={ tabIndex }
        >{ tag.toLowerCase()==='information'?'Information articles':tag }</Link>;
      }) }
      <style jsx>{`
        .tags{display:flex;flex-wrap:wrap;gap:8px;min-width:0;max-width:100%;box-sizing:border-box;margin-top:52px;padding:26px 4px 6px;border-top:1px solid var(--public-hairline);align-items:center}
        .tags :global(a){flex:0 0 auto;display:inline-flex;align-items:center;gap:7px;min-height:var(--tap-min);min-width:0;max-width:100%;box-sizing:border-box;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600;line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);background:var(--blog-tag-fill,var(--public-home-surface));border:1px solid var(--blog-tag-accent,var(--public-brand-lime));border-radius:var(--public-editorial-card-radius);padding:6px 13px;color:var(--public-text);text-decoration:none;white-space:normal;overflow-wrap:anywhere}
        .tags :global(a)::before{content:'';flex:0 0 auto;width:8px;height:8px;border-radius:50%;background:var(--blog-tag-accent,var(--public-brand-lime))}
        .tags :global(a:hover){text-decoration:underline;text-underline-offset:3px}
        .tags :global(a:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}
        @media(forced-colors:active){.tags :global(a){border-color:CanvasText}.tags :global(a)::before{background:CanvasText}.tags :global(a:focus-visible){outline-color:Highlight}}
        @media(max-width:279px){.tags :global(a){padding-inline:8px}}
      `}</style>
    </nav>
  );
};
export default BlogTags;
