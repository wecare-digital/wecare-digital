import { MATTERCOUNT_TOOLS } from '../content/mattercountTools.ts';
import directory from '../content/bharatSearch.json' with { type: 'json' };
import { readBharatState, supportsBharatState } from './bharatGeography.ts';

/** Public feature identifiers only. Never include form, account or portfolio data. */
export const ACTIVITY_MODES = ['flights', 'hotels', 'activities', 'car'] as const;
export type ActivityMode = typeof ACTIVITY_MODES[number];
export const DEFAULT_ACTIVITY_MODE: ActivityMode = 'activities';
export const PUBLIC_CONTROL_SELECTION_EVENT = 'wecare:public-control-selection';

export function readActivityMode(search: string): ActivityMode {
  const values = new URLSearchParams(search).getAll('mode');
  return ACTIVITY_MODES.find(mode => values.length === 1 && values[0] === mode) ?? DEFAULT_ACTIVITY_MODE;
}

export function readMatterCountTool(search: string): typeof MATTERCOUNT_TOOLS[number]['id'] {
  const values = new URLSearchParams(search).getAll('tool');
  return MATTERCOUNT_TOOLS.find(tool => values.length === 1 && values[0] === tool.id)?.id ?? 'overview';
}

/** Canonical page sharing remains the default. Only known public tab IDs may cross it. */
export function publicControlShareUrl(canonical: string, current: string): string {
  try {
    const base = new URL(canonical);
    const live = new URL(current);
    base.search = '';
    base.hash = '';
    const path = base.pathname.replace(/\/+$/, '');
    if (path !== live.pathname.replace(/\/+$/, '')) return base.href;
    const bharat = directory.pages.find(page => path === '/bharat-search/' + page.id);
    const rule = path === '/atmos/mattercount'
      ? { key: 'tool', allowed: MATTERCOUNT_TOOLS.map(tool => tool.id) }
      : path === '/elsewhere/activities'
        ? { key: 'mode', allowed: ACTIVITY_MODES }
        : bharat ? { key: 'tab', allowed: bharat.tabs.map(tab => tab.id) } : null;
    if (rule) {
      const values = live.searchParams.getAll(rule.key);
      if (values.length === 1 && rule.allowed.some(id => id === values[0])) base.searchParams.set(rule.key, values[0]);
    }
    if(bharat&&supportsBharatState(bharat.id)){
      const state=readBharatState(live.search);if(state)base.searchParams.set('state',state);
    }
    return base.href;
  } catch {
    return canonical;
  }
}
