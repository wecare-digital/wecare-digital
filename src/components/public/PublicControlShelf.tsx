import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Tabs, { type TabItem } from '../ui/Tabs';
import Button from '../ui/Button';
import SearchMatchText from '../SearchMatchText';
import { SearchResultCopy, SearchResultArrow, searchResultPaint } from '../SearchResultPresentation';
import { PublicSearchAccessories, PublicSearchLabel } from '../PublicSearchControls';
import { PublicProgressSlider } from '../PublicProgress';
import { PUBLIC_SHELF_CARD_PALETTE } from '../../lib/publicHeroRotation';
import { rankPickerOptions } from '../../lib/navigationSearch';
import { usePublicShelf } from './usePublicShelf';

export interface PublicControlItem extends TabItem {
  /** Purpose label above the visible tool name. */
  contextLabel: string;
  description: string;
  keywords?: readonly string[];
}

interface PublicControlShelfProps {
  items: readonly PublicControlItem[];
  activeTab: string;
  onChange: (id: string) => void;
  searchLabel: string;
  placeholder: string;
  ariaLabel: string;
  previewVoice?: boolean;
  /** Opt-in controlled search lets a directory search sources and topics with one field. */
  queryValue?: string;
  onQueryChange?: (value: string) => void;
  resultNoun?: string;
  /** Opt-in: the search card is the caller's place combobox, so it never filters tabs or lists tab matches. */
  placeSearch?: PublicPlaceSearch;
}

export interface PublicPlaceSearch {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  onTranscript: (value: string) => void;
  onFocus?: () => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onSubmit?: () => void;
  expanded: boolean;
  listboxId: string;
  activeDescendant?: string;
  /** Suggestion list and status messages. Rendered outside the scroll rail so the rail never clips them. */
  panel: React.ReactNode;
}

/** V14: local discovery and a single native horizontal rail. Product state belongs to the caller. */
export default function PublicControlShelf({ items, activeTab, onChange, searchLabel, placeholder, ariaLabel, previewVoice = false, queryValue, onQueryChange, resultNoun = 'tool', placeSearch }: PublicControlShelfProps) {
  const [localQuery, setLocalQuery] = useState('');
  const query = placeSearch ? placeSearch.value : queryValue ?? localQuery;
  const setQuery = placeSearch ? placeSearch.onChange : onQueryChange ?? setLocalQuery;
  const inputId = useId();
  const previousActive = useRef(activeTab);
  const { shelfRef, shelfProgress, canScrollShelf, measureShelf, scrollShelf } = usePublicShelf<HTMLDivElement>(items);
  const matches = useMemo(() => query.trim() && !placeSearch
    ? rankPickerOptions(items.filter(item => !item.disabled), query, item => item.label, item => [item.contextLabel, item.description, item.accessibleLabel || '', ...(item.keywords || [])], item => item.id)
    : [], [items, query, placeSearch]);
  const tabs = useMemo<TabItem[]>(() => items.map((item, index) => {
    const palette = PUBLIC_SHELF_CARD_PALETTE[index % PUBLIC_SHELF_CARD_PALETTE.length];
    return {
      ...item,
      // WCAG 2.5.3: the name must contain the visible text (context label, then label), so only override it when a caller supplies one.
      accessibleLabel: item.accessibleLabel ? item.contextLabel + ' ' + item.accessibleLabel : undefined,
      shelfStyle: { '--pcs-fill': palette.fill, '--pcs-accent': palette.accent } as React.CSSProperties,
      shelfContent: <>
        <PublicSearchLabel>{item.contextLabel}</PublicSearchLabel>
        <span className="pcs-tab-body">
          <span className="pcs-tab-name">{item.label}</span>
          {item.icon && <span className="pcs-tab-icon" aria-hidden="true">{item.icon}</span>}
        </span>
      </>,
    };
  }), [items]);

  // Never scroll the document or change the public search position on the first paint.
  const revealTab = useCallback((id: string, focus = false) => {
    const rail = shelfRef.current;
    if (!rail) return;
    const tab = Array.from(rail.querySelectorAll<HTMLElement>('[data-tab-id]')).find(node => node.dataset.tabId === id);
    if (!tab) return;
    if (focus) tab.focus({ preventScroll: true });
    const frame = rail.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    const search = rail.querySelector<HTMLElement>('.pcs-search');
    const sticky = search && getComputedStyle(search).position === 'sticky';
    const rtl = getComputedStyle(rail).direction === 'rtl';
    const offset = sticky && search ? search.getBoundingClientRect().width + 8 : 0;
    const left = frame.left + (rtl ? 0 : offset);
    const right = frame.right - (rtl ? offset : 0);
    const delta = rect.left < left ? rect.left - left : rect.right > right ? rect.right - right : 0;
    if (Math.abs(delta) > 1) rail.scrollTo({ left: rail.scrollLeft + delta, behavior: 'auto' });
    measureShelf();
  }, [shelfRef, measureShelf]);

  useEffect(() => {
    let frame = 0;
    const reveal = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => revealTab(activeTab));
    };
    if (previousActive.current !== activeTab) reveal();
    previousActive.current = activeTab;
    const observer = new MutationObserver(reveal);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['dir', 'lang'] });
    const directionOwner = shelfRef.current?.closest('[dir]');
    if (directionOwner && directionOwner !== document.documentElement) observer.observe(directionOwner, { attributes: true, attributeFilter: ['dir'] });
    const list = shelfRef.current?.querySelector('.public-control-tabs');
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureShelf);
    if (list) resizeObserver?.observe(list);
    return () => { observer.disconnect(); resizeObserver?.disconnect(); window.cancelAnimationFrame(frame); };
  }, [activeTab, revealTab, shelfRef, measureShelf]);

  const selectResult = (id: string) => {
    onChange(id);
    setQuery('');
    window.requestAnimationFrame(() => revealTab(id, true));
  };

  return <div data-public-control-shelf="" className="pcs">
    <div ref={shelfRef} className="pcs-track" onScroll={measureShelf}>
      <form className="pcs-search" data-public-task-frame-exempt="V14 compact search/navigation rail; search and results use unframed shared typography." role="search" aria-label={searchLabel} onSubmit={event => { event.preventDefault(); if (placeSearch) placeSearch.onSubmit?.(); else if (matches[0]) selectResult(matches[0].id); }}>
        <div data-public-search-field="standard" className="pcs-search-field">
          <PublicSearchLabel>{searchLabel}</PublicSearchLabel>
          {placeSearch
            ? <input id={inputId} type="search" role="combobox" aria-label={searchLabel} aria-controls={placeSearch.listboxId} aria-expanded={placeSearch.expanded} aria-activedescendant={placeSearch.activeDescendant} aria-autocomplete="list" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={120} placeholder={placeholder} value={query}
              onChange={event => placeSearch.onChange(event.currentTarget.value)} onFocus={placeSearch.onFocus} onKeyDown={placeSearch.onKeyDown} />
            : <input id={inputId} type="search" aria-label={searchLabel} autoComplete="off" maxLength={120} placeholder={placeholder} value={query}
              onChange={event => setQuery(event.currentTarget.value)}
              onKeyDown={event => { if (event.key === 'Escape' && !event.nativeEvent.isComposing && query) { event.preventDefault(); setQuery(''); } }} />}
          <PublicSearchAccessories query={query} onClear={placeSearch ? placeSearch.onClear : () => setQuery('')} onTranscript={placeSearch ? placeSearch.onTranscript : previewVoice ? undefined : transcript => setQuery(transcript.slice(0, 120))} previewVoice={previewVoice} ariaLabel={'Search ' + ariaLabel + ' by voice'} />
        </div>
      </form>
      <Tabs variant="shelf" items={tabs} activeTab={activeTab} onChange={id => { onChange(id); if (!placeSearch) setQuery(''); }} ariaLabel={ariaLabel} />
    </div>
    {canScrollShelf && <div className="pcs-progress" data-public-shelf-progress="">
      <PublicProgressSlider value={shelfProgress} step={0.1} onChange={scrollShelf} aria-label={'Scroll ' + ariaLabel} />
    </div>}
    {placeSearch && <div className="pcs-place-panel">{placeSearch.panel}</div>}
    {query.trim() && !placeSearch && <section className="pcs-results" data-public-search-results="" aria-label={'Matching ' + ariaLabel}>
      <p data-public-search-result-status="" role="status">{matches.length ? matches.length + ' matching ' + (matches.length === 1 ? resultNoun : resultNoun + 's') : 'No matching ' + resultNoun + 's.'}</p>
      {matches.length > 0 && <ul>{matches.map((item,index) => <li key={item.id}>
        <Button variant="bare" glyph={false} onClick={() => selectResult(item.id)} className="pcs-result" data-public-search-result-row="" data-public-search-result-layout="stacked" style={searchResultPaint(index)} aria-describedby={inputId+'-result-detail-'+index} aria-pressed={activeTab === item.id}>
          <SearchResultCopy><strong data-public-search-result-title=""><SearchMatchText text={item.label} query={query}/></strong><span data-public-search-result-detail="">{item.contextLabel}</span><span hidden id={inputId+'-result-detail-'+index}>{item.description}</span></SearchResultCopy>
          <SearchResultArrow selected={activeTab === item.id} />
        </Button>
      </li>)}</ul>}
    </section>}
  </div>;
}
