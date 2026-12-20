import Router from 'next/router';
import Link from 'next/link';
import {ShopCard} from '../../../components/ShopListingView';
import {PUBLIC_SHELF_CARD_PALETTE as palette} from '../../../lib/publicHeroRotation';
import React, { useState,useEffect } from 'react';
import PageShell from '../../../components/public/PageShell';
import RotatingHero from '../../../components/RotatingHero';
import Button from '../../../components/ui/Button';
import { homeHeroWords } from '../../../lib/publicHeroRotation';
import examples from '../../../content/templateExamples.json';
import inventory from '../../../content/templateReview.json';

type Template = {
  id: string; revision: string; title: string; category: string; format: string;
  language: string; scope: string; inputs: string; reviewed: string; preview: string; pricePaise: number;
};

function Detail({x}:{x:Template}){
  return <section style={{maxWidth:760,width:'100%',boxSizing:'border-box',marginInline:'auto',paddingInline:'var(--public-responsive-gutter, 20px)',paddingTop:'calc(var(--public-shell-header-height, 112px) + 24px)',paddingBottom:64,lineHeight:1.6,overflowWrap:'anywhere'}}>
    <Link href="/dastavez/legal/templates/#legal-drafts-bundle">← All templates</Link>
    <h1 style={{marginBlock:20}}>{x.title}</h1>
    <p>{x.category} · {x.language} · {x.format} · {x.reviewed} · {x.revision.slice(0,8)}</p>
    <p>{x.scope}</p><h2>Preview</h2>
    <blockquote style={{background:'var(--public-action-primary-glyph-fill)',padding:24,borderRadius:13,marginBlock:14}}>{x.preview}</blockquote>
    <p>You need {x.inputs}</p><h2>₹49 for this template</h2>
    <p>Preview only. Sales and downloads are unavailable.</p>
  </section>;
}

export function TemplateCatalogue({items, sample=false}: {items: Template[]; sample?: boolean}) {
  const [query, search] = useState('');
  const [category, filter] = useState('');
  const [active, open] = useState('');
  useEffect(()=>{
    const route=()=>{
      const id=window.location.hash.split('#template/')[1]||'';
      open(id);
      if(id)window.scrollTo(0,0);
      else if(window.location.hash==='#legal-drafts-bundle')requestAnimationFrame(()=>document.getElementById('legal-drafts-bundle')?.scrollIntoView());
    };
    route(); window.addEventListener('hashchange',route);
    // Next Link uses history.pushState, which does not emit a native hashchange.
    Router.events.on('hashChangeComplete',route);
    Router.events.on('routeChangeComplete',route);
    return ()=>{
      Router.events.off('hashChangeComplete',route);
      Router.events.off('routeChangeComplete',route);
      window.removeEventListener('hashchange',route);
    };
  },[]);
  const selected=items.find(x=>encodeURIComponent(x.id)===active);
  if(selected)return <Detail key={active} x={selected}/>;
  const categories = Array.from(new Set(items.map(x=>x.category)));
  const visible = items.filter(x=>(!category || x.category===category) &&
    [x.title,x.scope,x.category,x.format,x.language].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <RotatingHero compact badgeLabel="Dastavez" frame="Template" decorativeRotation ariaLabel="Template"
    words={homeHeroWords(['Agreements','Notices','Replies','Letters'])}
    sub={'₹'+inventory.unitPaise/100+' per template. Choose one document at a time.'}>
    <section style={{maxWidth:1240,width:'100%',paddingBlock:'12px 48px',lineHeight:1.55,overflowWrap:'anywhere'}}>
      <p>{sample?'Illustrative examples · Purchases and downloads are unavailable':'Catalogue review · Purchases and downloads are off.'}</p>

      <h2 id="legal-drafts-bundle" style={{scrollMarginTop:"calc(var(--public-shell-header-height, 112px) + 16px)"}} tabIndex={-1}>Legal Drafts Bundle</h2>
      <p>Browse by purpose. Each price covers one blank template. Personalised drafting is separate.</p>
      {items.length===0 ? <p role="status">No reviewed templates are available yet.</p> : <>
        <div className="public-outlined-field" data-public-integrated-field="">
          <label htmlFor="template-search">Find a template</label>
          <input id="template-search" data-public-form-field="" type="search" autoComplete="off"
            placeholder="Search by title or purpose" value={query} onChange={e=>search(e.target.value)}/>
        </div>
        {categories.length>1 && <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBlock:16}}>
          {['',...categories].map(c=><Button key={c} size="sm" aria-pressed={c===category}
            variant={category===c?'primary':'secondary'} onClick={()=>filter(c)}>{c||'All'}</Button>)}
        </div>}
        <p role="status">{visible.length?visible.length+' of '+items.length+' templates':'No matching templates.'}</p>
        {(query||category)&&<Button variant="ghost" onClick={()=>{search('');filter('');}}>Reset filters</Button>}
        <div className="template-shelf" style={{display:'grid',gap:14,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,188px),1fr))',marginBlock:18}}>
          {visible.map(x=><ShopCard key={x.id} query={query} palette={palette[items.indexOf(x)%palette.length]}
            listing={{name:x.title,slug:'template-'+x.id,href:'/dastavez/legal/templates/#template/'+encodeURIComponent(x.id),source:'catalogue',blurb:x.scope}}
            description={x.category+' · '+x.format+' · '+x.language} price={'₹'+x.pricePaise/100}/>)}
        </div>
        <style jsx>{`.template-shelf :global(article[data-public-shelf-card]){display:flex;width:100%;max-width:100%;min-width:0;height:auto;min-height:0;box-sizing:border-box;overflow-wrap:anywhere}`}</style>
      </>}
    </section>
  </RotatingHero>;
}

export default function Templates() {
  return <PageShell title="Template" description="Browse individual legal templates for ₹49 each." canonical="/dastavez/legal/templates/">
    <TemplateCatalogue items={inventory.items.length?inventory.items:examples} sample={!inventory.items.length}/>
  </PageShell>;
}
