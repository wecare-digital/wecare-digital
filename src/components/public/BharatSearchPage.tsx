import React, { useEffect, useMemo, useState } from 'react';
import PageMeta from '../PageMeta';
import ProductBuyBox from '../ProductBuyBox';
import RotatingHero from '../RotatingHero';
import { BHARAT_SEARCH_HEROES, type BharatHeroPage } from '../../content/bharatSearchHeroes';
import BharatStateProfile, { BharatStateSelector, BharatNationalProfile } from './BharatStateProfile';
import { BHARAT_STATES, findBharatState, readBharatState, supportsBharatState } from '../../lib/bharatGeography';
import PublicControlShelf, { type PublicControlItem } from './PublicControlShelf';
import ActionDisclosure from '../ui/ActionDisclosure';
import PublicDataResults from './PublicDataResults';
import { BHARAT_SOURCES, bharatTab, type BharatPage } from '../../lib/bharatSearch';
import { rankPickerOptions } from '../../lib/navigationSearch';
import { PUBLIC_CONTROL_SELECTION_EVENT } from '../../lib/publicControlRoutes';
import { symbol, type MaterialSymbol } from '../../config/materialSymbols';

const glyphs: Record<string, MaterialSymbol> = {
  Discover: 'inventory_2', Track: 'assignment', Search: 'folder_open', Compare: 'description',
  Explore: 'folder_open', Review: 'description', Filter: 'assignment', Measure: 'assignment',
  Verify: 'check', Check: 'check', Visualize: 'inventory_2', Download: 'arrow_forward',
};

export default function BharatSearchPage({ page }: { page: BharatPage }) {
  const [active, setActive] = useState(page.tabs[0].id);
  const [query, setQuery] = useState('');
  const [stateId,setStateId]=useState('');
  const hero=BHARAT_SEARCH_HEROES[page.id as BharatHeroPage];
  const path = '/bharat-search/' + page.id + '/';
  const prefix = 'bharat-' + page.id;
  useEffect(() => {
    const sync = () => { setActive(bharatTab(page, window.location.search)); setStateId(supportsBharatState(page.id)?readBharatState(window.location.search):''); setQuery(''); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [page]);
  const choose = (id: string) => {
    if (!page.tabs.some(tab => tab.id === id)) return;
    const matchedState=page.id==='geography'&&['my-area','states-and-uts'].includes(id)?findBharatState(query):undefined;
    setQuery('');
    if (active === id && !matchedState) return;
    const url = new URL(window.location.href);
    if(matchedState){url.searchParams.set('state',matchedState.id);setStateId(matchedState.id);}
    if (id === page.tabs[0].id) url.searchParams.delete('tab');
    else url.searchParams.set('tab', id);
    window.history.pushState(window.history.state, '', url);
    setActive(id);
    window.dispatchEvent(new Event(PUBLIC_CONTROL_SELECTION_EVENT));
  };
  const chooseState=(id:string)=>{
    if(id&&!BHARAT_STATES.some(s=>s.id===id))return;
    const url=new URL(window.location.href);
    if(id)url.searchParams.set('state',id);else url.searchParams.delete('state');
    window.history.pushState(window.history.state,'',url);setStateId(id);setQuery('');
    window.dispatchEvent(new Event(PUBLIC_CONTROL_SELECTION_EVENT));
  };
  const tabs = useMemo<PublicControlItem[]>(() => page.tabs.map(tab => ({
    ...tab, tabId: prefix + '-tab-' + tab.id, panelId: prefix + '-panel-' + tab.id,
    keywords: [...tab.keywords, ...tab.sourceIds.map(id => BHARAT_SOURCES[id].name), ...(page.id==='geography'&&['my-area','states-and-uts'].includes(tab.id)?BHARAT_STATES.flatMap(s=>[s.name,...s.aliases]):[])],
    icon: <span className="pcs-material" aria-hidden="true">{symbol(glyphs[tab.contextLabel] || 'description')}</span>,
  })), [page, prefix]);
  const allSources = useMemo(() => Array.from(new Set(page.tabs.flatMap(tab => tab.sourceIds))).map(id => ({
    id, ...BHARAT_SOURCES[id], topics: page.tabs.filter(tab => tab.sourceIds.includes(id)),
  })), [page]);
  const matches = useMemo(() => query.trim() ? rankPickerOptions(allSources, query, row => row.name,
    row => [row.description, ...row.topics.flatMap(tab => [tab.label, ...tab.keywords])], row => row.id) : [], [allSources, query]);
  const selected = page.tabs.find(tab => tab.id === active) || page.tabs[0];
  const searching = Boolean(query.trim());
  const sources = searching ? matches : selected.sourceIds.map(id => ({ id, ...BHARAT_SOURCES[id] }));

  return <>
    <PageMeta title={page.name + ' | Bharat Search | WECARE.DIGITAL'} description={page.description} path={path} />
    <RotatingHero ariaLabel={page.name+' — Bharat Search'} badgeLabel={page.name+' by WECARE.DIGITAL'}
      frame={hero.frame} words={hero.words} sub={hero.sub} compact mobileFoundation>
    <div className="bharat-page">
      <PublicControlShelf items={tabs} activeTab={active} onChange={choose}
        searchLabel={'Search ' + page.name} placeholder={page.placeholder} ariaLabel={page.name + ' topics'}
        queryValue={query} onQueryChange={setQuery} resultNoun="topic" />
      {supportsBharatState(page.id)&&<BharatStateSelector value={stateId} onChange={chooseState}/> }
      {page.tabs.map(tab => <section key={tab.id} id={prefix + '-panel-' + tab.id} role="tabpanel" aria-labelledby={prefix + '-tab-' + tab.id} hidden={active !== tab.id} tabIndex={0} className="bharat-panel">
        {active === tab.id && <>
          <h2>{searching ? 'Search results' : tab.label}</h2>
          <p className="bharat-description">{searching ? 'Explore matching topics. Published records will appear here after data integration.' : tab.description}</p>
          {page.id==='geography' && ['my-area','states-and-uts'].includes(tab.id)
            ? <BharatStateProfile key={stateId||'all'} stateId={stateId} onSelect={chooseState} query={query}/>
            : page.id==='geography'&&tab.id==='india'&&!searching ? <BharatNationalProfile/>
            : <PublicDataResults title={tab.label} data={{state:'unpublished'}} />}
          <ActionDisclosure summary="Planned data sources" size="sm">
            <p className="bharat-description">Candidate publishers for future integration; these are not retrieved records or confirmation of API access.</p>
            {sources.length ? <ul className="bharat-sources">{sources.map(source => <li key={source.id}>
              <div className="bharat-source-copy"><h3>{source.name}</h3><p>{source.description}</p><p className="bharat-domain">{new URL(source.url).hostname}</p></div>
            </li>)}</ul> : <p>No matching candidate publishers.</p>}
          </ActionDisclosure>
        </>}
      </section>)}
      <section className="bharat-paid" aria-labelledby={prefix + '-paid-heading'}>
        <h2 id={prefix + '-paid-heading'}>Paid service</h2>
        <p className="bharat-description">{page.description} Searching on this page stays free.</p>
        <ProductBuyBox slug={'bharat-search-' + page.id} />
      </section>
      <aside className="bharat-note" aria-label="Source and privacy notice">
        <h2>About these sources</h2>
        <p>Bharat Search is an independent WECARE.DIGITAL information platform, not a government portal. Search matches topics and published reference records locally. Historical population counts are identified by their reference year. Other results will appear after authorized data integration; no live records are retrieved. Do not enter Aadhaar, PAN, account numbers or other personal identifiers here.</p>
        {page.id === 'indices' && <p>Market data is not connected. This page does not provide investment recommendations, valuation or trading services.</p>}
        {page.id === 'jan-suvidha' && <p>UMANG and API Setu inform the planned coverage. Personal document access, verification and transactions are not supported here.</p>}
      </aside>
    </div>
    </RotatingHero>
    <style jsx>{`
      .bharat-page{width:100%;min-width:0;color:var(--public-heading)}
      h1{margin:var(--space-2) 0;color:var(--public-heading);font-size:var(--public-section-size);line-height:var(--public-section-leading)}
      .bharat-intro,.bharat-description,.bharat-note p{max-width:var(--public-reading-max);color:var(--public-muted);font-size:var(--public-supporting-size);line-height:1.5}
      .bharat-intro{margin:0 0 var(--public-card-padding)}
      .bharat-panel{margin-block-start:var(--public-card-padding);min-width:0}
      .bharat-panel[hidden]{display:none}
      .bharat-panel:focus-visible{outline:2px solid var(--public-control-focus);outline-offset:2px}
      h2{font-size:var(--public-feature-heading-size);margin:0 0 var(--space-2);line-height:1.3}
      h3{font-size:var(--public-supporting-size);margin:0;font-weight:600}
      .bharat-count,.bharat-domain{font-size:var(--public-supporting-size);color:var(--public-muted)}
      .bharat-sources{list-style:none;padding:0;margin:0}
      .bharat-sources li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--space-3);padding-block:var(--space-3);border-block-end:1px solid var(--public-card-hairline)}
      .bharat-source-copy{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}
      .bharat-source-copy p{margin:var(--space-1) 0;font-size:var(--public-supporting-size);line-height:1.45}
      .bharat-paid{margin-block-start:var(--public-card-padding);min-width:0}
      .bharat-note{margin-block-start:var(--public-card-padding);padding-block-start:var(--public-card-padding);border-block-start:1px solid var(--public-card-hairline)}
      @media print{.bharat-page{padding:0;max-width:none}}
    `}</style>
  </>;
}

// DELIBERATE CI FAILURE (release gate test, never merge)
const releaseGateTestMustFail: number = "not a number";
void releaseGateTestMustFail;
