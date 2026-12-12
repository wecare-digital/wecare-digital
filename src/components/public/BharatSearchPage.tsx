import React, { useEffect, useMemo, useState } from 'react';
import PageMeta from '../PageMeta';
import BrandBadge from '../BrandBadge';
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
  const path = '/bharat-search/' + page.id + '/';
  const prefix = 'bharat-' + page.id;
  useEffect(() => {
    const sync = () => { setActive(bharatTab(page, window.location.search)); setQuery(''); };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [page]);
  const choose = (id: string) => {
    if (!page.tabs.some(tab => tab.id === id)) return;
    setQuery('');
    if (active === id) return;
    const url = new URL(window.location.href);
    if (id === page.tabs[0].id) url.searchParams.delete('tab');
    else url.searchParams.set('tab', id);
    window.history.pushState(window.history.state, '', url);
    setActive(id);
    window.dispatchEvent(new Event(PUBLIC_CONTROL_SELECTION_EVENT));
  };
  const tabs = useMemo<PublicControlItem[]>(() => page.tabs.map(tab => ({
    ...tab, tabId: prefix + '-tab-' + tab.id, panelId: prefix + '-panel-' + tab.id,
    keywords: [...tab.keywords, ...tab.sourceIds.map(id => BHARAT_SOURCES[id].name)],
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
    <main className="bharat-page">
      <BrandBadge label="Bharat Search" />
      <h1>{page.name}</h1>
      <p className="bharat-intro">{page.description}</p>
      <PublicControlShelf items={tabs} activeTab={active} onChange={choose}
        searchLabel={'Search ' + page.name} placeholder={page.placeholder} ariaLabel={page.name + ' topics'}
        queryValue={query} onQueryChange={setQuery} resultNoun="topic" />
      {page.tabs.map(tab => <section key={tab.id} id={prefix + '-panel-' + tab.id} role="tabpanel" aria-labelledby={prefix + '-tab-' + tab.id} hidden={active !== tab.id} tabIndex={0} className="bharat-panel">
        {active === tab.id && <>
          <h2>{searching ? 'Search results' : tab.label}</h2>
          <p className="bharat-description">{searching ? 'Explore matching topics. Published records will appear here after data integration.' : tab.description}</p>
          <PublicDataResults title={tab.label} data={{state:'unpublished'}} />
          <ActionDisclosure summary="Planned data sources" size="sm">
            <p className="bharat-description">Candidate publishers for future integration; these are not retrieved records or confirmation of API access.</p>
            {sources.length ? <ul className="bharat-sources">{sources.map(source => <li key={source.id}>
              <div className="bharat-source-copy"><h3>{source.name}</h3><p>{source.description}</p><p className="bharat-domain">{new URL(source.url).hostname}</p></div>
            </li>)}</ul> : <p>No matching candidate publishers.</p>}
          </ActionDisclosure>
        </>}
      </section>)}
      <aside className="bharat-note" aria-label="Source and privacy notice">
        <h2>About these sources</h2>
        <p>Bharat Search is an independent WECARE.DIGITAL information platform, not a government portal. Search currently matches topics and candidate publishers locally. Published results will appear on this page after authorized data integration. No live records are retrieved. Do not enter Aadhaar, PAN, account numbers or other personal identifiers here.</p>
        {page.id === 'indices' && <p>Market data is not connected. This page does not provide investment recommendations, valuation or trading services.</p>}
        {page.id === 'jan-suvidha' && <p>UMANG and API Setu inform the planned coverage. Personal document access, verification and transactions are not supported here.</p>}
      </aside>
    </main>
    <style jsx>{`
      .bharat-page{max-width:var(--public-travel-measure);margin-inline:auto;padding:calc(var(--public-shell-header-height) + var(--space-4)) var(--public-responsive-gutter) var(--public-card-padding);min-width:0;color:var(--public-heading)}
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
      .bharat-note{margin-block-start:var(--public-card-padding);padding-block-start:var(--public-card-padding);border-block-start:1px solid var(--public-card-hairline)}
      @media print{.bharat-page{padding:0;max-width:none}}
    `}</style>
  </>;
}
