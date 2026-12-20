import Button from '../../components/ui/Button';
import PolicyDetails from '../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../content/productCommerce';
import Link from 'next/link';
import React, { useState } from 'react';
import PageShell from '../../components/public/PageShell';
import products from '../../content/visaProducts.json';
import BrandLockup from '../../components/BrandLockup';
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
  const matches = ordered.filter(p => normalize([p.name,p.sku,p.code,aliases[p.code]].join(' ')).includes(normalize(term)));
  const last = Math.ceil(matches.length/4)-1;
  return <PageShell title="DIY visa guides by destination" description="Choose a destination for a personalised visa checklist, fee review and assisted filing quote on WhatsApp." canonical="/elsewhere/visa/">
    <main className={styles.page}>
      <Link href="/shop/">Shop</Link> / Elsewhere
      <p>Visa services</p>
      <h1>Where are you <mark>travelling?</mark></h1>
      <label htmlFor="visa-search">Search by destination or SKU</label>
      <input id="visa-search" type="search" placeholder="Try UAE, Japan or France" value={term} onChange={e=>{setTerm(e.target.value);setPage(0); }} />
      <p role="status">{matches.length ? matches.length+(matches.length===1?' destination':' destinations') : 'No matches. Try another name or clear the search.'}</p>
      <div className={styles.cards}>{matches.slice(page*4,page*4+4).map((p,i)=>{
        const palette=PUBLIC_SHELF_CARD_PALETTE[i];
        return <article key={p.sku} className="shop-card" data-public-shelf-card="" data-public-shelf-palette="commerce"
          style={{background:palette.fill,'--shop-card-fill':palette.fill,'--shop-card-accent':palette.accent} as React.CSSProperties}>
          <div className={styles.logo} aria-hidden="true"><BrandLockup compact iconOnly /></div>
          <h2 className="shop-card-name">{p.name}</h2>
          <span>DIY Visa Kit</span>
          <b>{PRODUCT_CHECKOUT[p.slug]?.formattedPrice}</b>
          <small data-wc-no-translate="">SKU {p.sku}</small>
          {!guideReleased(p.sku) && <small>Under review</small>}
          <Link href={p.path} prefetch={false} data-wc-action="primary" data-wc-action-arrow="" aria-label={'Open '+p.name}>Open</Link>
        </article>;
      })}</div>
      {last>0 && <nav className={styles.pager} aria-label="Destinations">
        <Button variant="bare" type="button" disabled={!page} aria-label="Previous destinations" onClick={()=>setPage(page-1)}>←</Button>
        <input type="range" aria-label="Destination page" min={1} max={last+1} value={page+1} onChange={e=>setPage(Number(e.target.value)-1)} />
        <span aria-live="polite">{page+1}/{last+1}</span>
        <Button variant="bare" type="button" disabled={page===last} aria-label="Next destinations" onClick={()=>setPage(page+1)}>→</Button>
      </nav>}
      <p>Each kit starts at ₹899 before taxes and charges. Open a destination to see the total. Official fees and assisted filing are separate.</p>
      <details><summary>All destinations</summary>
        <ul>{ordered.map(p => <li key={p.sku}><Link prefetch={false} href={p.path}>{p.name}</Link></li>)}</ul>
      </details>
    <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your personalised guide and optional assisted filing quote are delivered digitally via WhatsApp." />
    </main>
  </PageShell>;
}
