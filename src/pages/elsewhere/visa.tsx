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

const palette = new Map(ordered.map((p,i)=>[p.code, PUBLIC_SHELF_CARD_PALETTE[i%4]]));
const groups = new Map<string, typeof products>();
for (const product of [...products].sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
  const initial = normalize(product.name)[0].toUpperCase();
  if (!groups.has(initial)) groups.set(initial, []);
  groups.get(initial)!.push(product);
}

// Restore only this history entry on client-side Back. Never persist search text to storage.
let previous: {key:string;term:string;page:number;sort:string;href:string} | undefined;
export default function VisaDirectory() {
  const [term,setTerm] = useState('');
  const [page,setPage] = useState(0);
  const [sort,setSort] = useState('featured');
  React.useEffect(()=>{
    const saved = previous;
    if (saved?.key && saved.key === window.history.state?.key) {
      setTerm(saved.term);
      setSort(saved.sort);
      setPage(saved.page);
      const frame = requestAnimationFrame(()=>{
        document.querySelector<HTMLAnchorElement>('main a[href="'+saved.href+'"]')?.focus();
      });
      return ()=>cancelAnimationFrame(frame);
    }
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
      <div className={styles.flow} onClickCapture={event=>{
        const link = (event.target as Element).closest('a');
        if(link?.pathname.startsWith('/elsewhere/visa/')) {
          previous = {key:window.history.state?.key, term, page, sort, href:link.pathname};
        }
      }}>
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
        <div className={styles.grid}>{current.map(p=>
          <ShopCard key={p.sku} query={term} palette={palette.get(p.code)}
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
        <section aria-labelledby="destinations">
          <h2 id="destinations">All destinations A–Z</h2>
          <nav className={styles.letters} aria-label="Jump to a letter">
            {Array.from(groups.keys(),letter=><a key={letter} href={'#visa-'+letter}>{letter}</a>)}
          </nav>
          <div className={styles.index}>
            {Array.from(groups,([letter,items])=>
              <section key={letter}>
                <h3 id={'visa-'+letter} tabIndex={-1}>{letter}</h3>
                <ul>{items.map(p=><li key={p.sku}>
                  <Link prefetch={false} href={p.path}>{p.name}</Link>
                </li>)}</ul>
                <a href="#destinations">Back to A–Z ↑</a>
              </section>
            )}
          </div>
        </section>
        <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your personalised guide and optional assisted filing quote are delivered digitally via WhatsApp." />
      </div>
    </main>
  </PageShell>;
}
