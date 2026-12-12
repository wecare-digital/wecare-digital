import directory from '../content/bharatSearch.json';

export interface BharatSource { name: string; url: string; description: string }
export interface BharatTab { id: string; label: string; contextLabel: string; description: string; sourceIds: string[]; keywords: string[] }
export interface BharatPage { id: string; name: string; description: string; placeholder: string; tabs: BharatTab[] }

export const BHARAT_PAGES: readonly BharatPage[] = directory.pages;
export const BHARAT_SOURCES: Readonly<Record<string, BharatSource>> = directory.sources;
export function bharatPage(id: string): BharatPage {
  const page = BHARAT_PAGES.find(item => item.id === id);
  if (!page) throw new Error('Unknown Bharat Search page: ' + id);
  return page;
}
export function bharatTab(page: BharatPage, search: string): string {
  const values = new URLSearchParams(search).getAll('tab');
  return page.tabs.find(tab => values.length === 1 && tab.id === values[0])?.id ?? page.tabs[0].id;
}
