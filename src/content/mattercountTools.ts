/** Tabs on the MatterCount page, with legacy slugs retained for redirects. */
export const MATTERCOUNT_PATH = '/atmos/mattercount/';

export const MATTERCOUNT_TOOLS = ([
  { id: 'energy-calculator', tab: 'Energy', label: 'Energy calculator', icon: 'electric_bolt', description: 'Factory energy saving estimates' },
  { id: 'permit-tracker', tab: 'Permits', label: 'Permit tracker', icon: 'assignment', description: 'Permit limits and renewal dates' },
  { id: 'scope-1-2-inventory', tab: 'Inventory', label: 'Scope 1 and 2 inventory', icon: 'inventory_2', description: 'Activity-data inventory' },
  { id: 'cbam-supplier-pack', tab: 'CBAM', label: 'CBAM supplier pack', icon: 'description', description: 'Supplier data preparation' },
  { id: 'cases', tab: 'Cases', label: 'Cases', icon: 'folder_open', description: 'Assessment evidence, checks and versions' },
] as const).map(tool => ({ ...tool, href: MATTERCOUNT_PATH + '?tool=' + tool.id }));

export const MATTERCOUNT_TOOL_SEARCH_TERMS = MATTERCOUNT_TOOLS.flatMap(tool => [tool.label, tool.description]);

export function isMatterCountToolPath(href: string): boolean {
  const [target] = href.split('#', 1);
  const path = target.split('?', 1)[0].replace(/\/+$/, '');
  return MATTERCOUNT_TOOLS.some(tool => tool.href === target || MATTERCOUNT_PATH + tool.id === path);
}
