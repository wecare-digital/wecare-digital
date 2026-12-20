import Button from '../../components/ui/Button';
import PolicyDetails from '../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../content/productCommerce';
import Link from 'next/link';
import React, { useState } from 'react';
import PageShell from '../../components/public/PageShell';
import products from '../../content/visaProducts.json';
import BlogSearch from '../../components/BlogSearch';
import BrandLockup from '../../components/BrandLockup';
import Select from '../../components/ui/Select';
import { ShopCard } from '../../components/ShopListingView';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../lib/publicHeroRotation';
import { PRODUCT_CHECKOUT, guideReleased } from '../../config/productCheckout';
import styles from './visa.module.css';

const aliases: Record<string,string> = { AE:'UAE Dubai Abu Dhabi', GB:'UK England Scotland', US:'USA America', TR:'Turkey', SZ:'Swaziland', CI:'Ivory Coast', CG:'Brazzaville', CD:'Kinshasa' };
const normalize = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

const featured = ['SG','JP','FR','CA'];
const ordered = [...featured.flatMap(code => products.filter(p => p.code === code)),
  ...products.filter(p => !featured.includes(p.code))];

export default function VisaDirectory() {
  const [term,setTerm] = useState('');
  const [page,setPage] = useState(0);
  const [sort,setSort] = useState('featured');
  React.useEffect(()=>{
    setTerm((new URLSearchParams(window.location.search).get('q') || '').slice(0,120));
  },[]);
  const matches = ordered.filter(p => normalize([p.name,p.sku,p.code,aliases[p.code]].join(' ')).includes(normalize(term)));
  if(sort==='az') matches.sort((x,y)=>x.name.localeCompare(y.name,'en'));
  const last = Math.ceil(matches.length/4)-1;
  const start = page*4;
  const current = matches.slice(start,start+4);
  const closed = products.every(p=>!guideReleased(p.sku));
  return <PageShell title="DIY visa guides by destination" description="Find a personalised visa checklist and request a separate filing quote." canonical="/elsewhere/visa/">
    <main className={styles.page}>
      <div className={styles.badge}><BrandLockup compact iconOnly /> Visa services</div>
      <h1>Where are you <mark style={{background:PUBLIC_SHELF_CARD_PALETTE[2].fill}}>travelling?</mark></h1>
      <div className={styles.flow}>
        <BlogSearch value={term} onChange={value=>{setPage(0);setTerm(value.slice(0,120));}}
          resultCount={matches.length} totalCount={products.length} action="/elsewhere/visa/"
          inputId="visa-search" label="Search destinations" placeholder="Search destination or SKU" noun="destinations" />
        <div className={styles.tools}>
          <strong>{matches.length} {matches.length===1?'destination':'destinations'}</strong>
          <Select ariaLabel="Sort destinations" value={sort} onChange={value=>{setSort(value);setPage(0);}}
            options={[{value:'featured',label:'Featured'},{value:'az',label:'A–Z'}]} />
        </div>
        {closed && <p>Enquiries only · Online orders are closed.</p>}
        {last<0 && <Button type="button" variant="secondary" onClick={()=>{setTerm('');setPage(0);}}>Clear search</Button>}
        <div className={styles.grid}>{current.map((p,i)=>
          <ShopCard key={p.sku} query={term} palette={PUBLIC_SHELF_CARD_PALETTE[i]}
            listing={{name:p.name,slug:p.slug,sku:p.sku,href:p.path,source:'catalogue',blurb:'DIY Visa Kit'}}
            description={!closed&&!guideReleased(p.sku)?'DIY Visa Kit · Enquiry only':'DIY Visa Kit'}
            price={PRODUCT_CHECKOUT[p.slug].formattedPrice} />
        )}</div>
        {last>0 && <nav className={styles.pager} aria-label="Destinations">
          <Button variant="secondary" glyph={false} size="sm" type="button" disabled={!page} aria-label="Previous destinations" onClick={()=>setPage(page-1)}>←</Button>
          <span aria-live="polite">{start+1}–{start+current.length} of {matches.length}</span>
          <Button variant="secondary" glyph={false} size="sm" type="button" disabled={page===last} aria-label="Next destinations" onClick={()=>setPage(page+1)}>→</Button>
        </nav>}
        <p>Base prices exclude taxes and charges. Official fees and assisted filing are separate.</p>
        <details className={styles.fold}><summary>All destinations</summary>
          <ul>{products.map(p => <li key={p.sku}><Link prefetch={false} href={p.path}>{p.name}</Link></li>)}</ul>
        </details>
        <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your personalised guide and optional assisted filing quote are delivered digitally via WhatsApp." />
      </div>
    </main>
  </PageShell>;
}
