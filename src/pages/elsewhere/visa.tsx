import PolicyDetails from '../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../content/productCommerce';
import Link from 'next/link';
import React, { useState } from 'react';
import PageShell from '../../components/public/PageShell';
import products from '../../content/visaProducts.json';
import styles from './visa.module.css';

const aliases: Record<string,string> = { AE:'UAE Dubai Abu Dhabi', GB:'UK England Scotland', US:'USA America', TR:'Turkey', SZ:'Swaziland', CI:'Ivory Coast', CG:'Brazzaville', CD:'Kinshasa' };
const normalize = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

export default function VisaDirectory() {
  const [term,setTerm] = useState('');
  const matches = products.filter(p => normalize([p.name,p.sku,p.code,aliases[p.code]].join(' ')).includes(normalize(term)));
  return <PageShell title="DIY visa guides by destination" description="Choose a destination for a personalised visa checklist, fee review and assisted filing quote on WhatsApp." canonical="/elsewhere/visa/">
    <main className={styles.page}>
      <Link href="/shop/">Shop</Link> / Elsewhere
      <h1>Visa guides</h1>
      <p>Choose where you’re going. We’ll check your travel plans and send a personalised PDF and a separate filing quote on WhatsApp.</p>
      <label htmlFor="visa-search">Search by destination or SKU</label>
      <input id="visa-search" type="search" placeholder="Try UAE, Japan or France" value={term} onChange={e=>setTerm(e.target.value)} />
      <p role="status">{matches.length ? matches.length+(matches.length===1?' destination':' destinations') : 'No matches. Try another name or clear the search.'}</p>
      <div className={styles.grid}>{matches.map(p=><a key={p.sku} href={p.path}>
        <small>{p.sku}</small><strong>{p.name}</strong><span>View DIY guide →</span>
      </a>)}</div>
    <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your personalised guide and optional assisted filing quote are delivered digitally via WhatsApp." />
    </main>
  </PageShell>;
}
