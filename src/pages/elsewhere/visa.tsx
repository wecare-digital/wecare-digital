import { scheduleRequest } from '../../lib/scheduleRequest';
import Button from '../../components/ui/Button';
import PolicyDetails from '../../components/public/PolicyDetails';
import { productPolicyCopy } from '../../content/productCommerce';
import Link from 'next/link';
import Pagination from '../../components/ui/Pagination';
import React, { useState } from 'react';
import PageShell from '../../components/public/PageShell';
import products from '../../content/visaProducts.json';
import { PublicSearchLabel } from '../../components/PublicSearchControls';
import SearchClearButton from '../../components/SearchClearButton';
import BlogSearch from '../../components/BlogSearch';
import BrandLockup from '../../components/BrandLockup';
import Select from '../../components/ui/Select';
import { ShopCard } from '../../components/ShopListingView';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../lib/publicHeroRotation';
import { guideReleased } from '../../config/productCheckout';
import styles from './visa.module.css';

const aliases: Record<string,string> = { AE:'UAE Dubai Abu Dhabi', GB:'UK England Scotland', US:'USA America', SG:'Singapur Singapour', TH:'Tailand', MV:'Maldives Maldive', KR:'South Korea', VN:'Vietnam', TR:'Turkey', SZ:'Swaziland', CI:'Ivory Coast', CG:'Brazzaville', CD:'Kinshasa' };
const normalize = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

const featured = ['SG','JP','FR','CA'];
const ordered = [...featured.flatMap(code => products.filter(p => p.code === code)),
  ...products.filter(p => !featured.includes(p.code))];

const palette = new Map(ordered.map((p,i)=>[p.code, PUBLIC_SHELF_CARD_PALETTE[i%4]]));
const continents:Record<string,string> = {
  "Asia": "AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE",
  "Europe": "AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE LOCAL-KOSOVO LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB",
  "Africa": "DZ AO BJ BW IO BF BI CV CM CF TD KM CD CG CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW",
  "North America": "AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR BL KN LC MF PM VC SX TT TC US VI",
  "South America": "AR BO BR CL CO EC FK GF GY PY PE SR UY VE",
  "Oceania": "AS AU CX CC CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV UM VU WF",
  "Antarctica": "AQ BV TF GS HM"
};
const byCode=new Map(Object.entries(continents).flatMap(([region,codes])=>codes.split(' ').map(code=>[code,region] as const)));

// The compact result pager is interactive. The directory must also work without scripts.
const alphabet = [...products].sort((a,b)=>a.name.localeCompare(b.name,'en'));
const directory = Array.from(new Set(alphabet.map(p=>normalize(p.name)[0])),letter=>({
  letter, guides:alphabet.filter(p=>normalize(p.name)[0]===letter),
}));

// Restore only this history entry on client-side Back. Never persist search text to storage.
let previous: {key:string;term:string;page:number;region:string;href:string;fromDirectory:boolean} | undefined;
export default function VisaDirectory() {
  const [term,setTerm] = useState('');
  const [page,setPage] = useState(0);
  const [region,setRegion] = useState('');
  React.useEffect(()=>scheduleRequest( () => {
    const saved = previous;
    if (saved?.key && saved.key === window.history.state?.key) {
      setTerm(saved.term);
      setRegion(saved.region);
      setPage(saved.page);
      const frame = requestAnimationFrame(()=>{
        const scope = saved.fromDirectory ? '#guide-directory' : 'main';
        const link = document.querySelector<HTMLAnchorElement>(scope+' a[href="'+saved.href+'"]');
        const group = link?.closest('details');
        if (group) group.open = true;
        link?.focus();
      });
      return ()=>cancelAnimationFrame(frame);
    }
    setTerm((new URLSearchParams(window.location.search).get('q') || '').slice(0,120));
  } ),[]);
  const matches = ordered.filter(p => (!region||byCode.get(p.code)===region) && normalize([p.name,p.sku,p.code,aliases[p.code]].join(' ')).includes(normalize(term)));
  const last = Math.ceil(matches.length/4)-1;
  const start = page*4;
  const current = matches.slice(start,start+4);
  const closed = products.every(p=>!guideReleased(p.sku));
  return <PageShell title="DIY visa guides by destination" description="Find a tourist or work visa guide by destination or continent." canonical="/elsewhere/visa/">
    <main className={styles.page}>
      <div className={styles.badge}><BrandLockup compact iconOnly /> Visa services</div>
      <h1>Where are you <mark style={{background:PUBLIC_SHELF_CARD_PALETTE[2].fill}}>travelling?</mark></h1>
      <div className={styles.flow} onClickCapture={event=>{
        const link = (event.target as Element).closest('a');
        if(link?.pathname.startsWith('/elsewhere/visa/')) {
          previous = {key:window.history.state?.key, term, page, region, href:link.pathname, fromDirectory:!!link.closest('#guide-directory')};
        }
      }}>
        <BlogSearch value={term} onChange={value=>{setPage(0);setTerm(value.slice(0,120));}}
          resultCount={matches.length} totalCount={products.length} action="/elsewhere/visa/"
          inputId="visa-search" label="Search destinations" placeholder="Search destination or SKU" noun="destinations" />
        <details className={styles.manual}>
          <summary>Enter manually</summary>
          <div data-public-search-field="standard">
            <PublicSearchLabel>Destination or SKU</PublicSearchLabel>
            <input id="visa-manual" aria-label="Destination or SKU" type="search" autoComplete="off" maxLength={120}
              placeholder="Singapore or EVD1F093" value={term}
              onKeyDown={event=>{if(event.key==='Escape' && term && !event.nativeEvent.isComposing){event.preventDefault();setPage(0);setTerm('');}}}
              onChange={event=>{setPage(0);setTerm(event.currentTarget.value.slice(0,120));}} />
            <SearchClearButton query={term} placement="inline" onClear={()=>{setPage(0);setTerm('');}} />
          </div>
        </details>
        <div className={styles.tools}>
          <strong>{matches.length} {matches.length===1?'destination':'destinations'}</strong>
          <Select ariaLabel="Filter by continent" value={region} onChange={value=>{setRegion(value);setPage(0);}}
            options={[{value:'',label:'All continents'},...Object.keys(continents).map(value=>({value,label:value}))]} />
        </div>
        {closed && <p>Enquiries only · Online orders are closed.</p>}
        {last<0 && <p role="status">Try a shorter name, remove the continent filter or browse A–Z below.</p>}
        {(term || region) && <Button type="button" variant="secondary" onClick={()=>{setTerm('');setRegion('');setPage(0);}}>Reset filters</Button>}
        <div className={styles.grid}>{current.map(p=>
          <ShopCard key={p.sku} query={term} palette={palette.get(p.code)}
            listing={{name:p.name,slug:p.slug,sku:p.sku,href:p.path,source:'catalogue',blurb:'DIY Visa Kit'}}
            description={!closed&&!guideReleased(p.sku)?'DIY Visa Kit · Enquiry only':'DIY Visa Kit'}
            price="" />
        )}</div>
        {last>0 && <Pagination currentPage={page+1} totalPages={last+1} onPageChange={n=>setPage(n-1)} ariaLabel="Destinations" />}
        <section className={styles.index} id="guide-directory" aria-labelledby="destinations">
          <h2 id="destinations">Browse destinations A–Z</h2>
          {directory.map(({letter,guides})=>
            <details className={styles.fold} key={letter}>
              <summary>{letter.toUpperCase()} ({guides.length})</summary>
              <ul>{guides.map(guide=>
                <li key={guide.sku}><Link prefetch={false} href={guide.path}>{guide.name}</Link></li>
              )}</ul>
            </details>
          )}
        </section>
        <PolicyDetails {...productPolicyCopy('elsewhere-visa', 'DIY Visa Guide')} shipping="Your reviewed guide is delivered digitally through Vault." />
      </div>
    </main>
  </PageShell>;
}
