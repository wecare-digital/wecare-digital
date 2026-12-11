/** Tabs on the MatterCount page, with legacy slugs retained for redirects. */
export const MATTERCOUNT_PATH = '/atmos/mattercount/';

export const MATTERCOUNT_TOOLS = ([
  { id: 'energy-calculator', tab: 'Energy', label: 'Energy calculator', icon: 'electric_bolt', description: 'Factory energy saving estimates' },
  { id: 'permit-tracker', tab: 'Permits', label: 'Permit tracker', icon: 'assignment', description: 'Permit limits and renewal dates' },
  { id: 'scope-1-2-inventory', tab: 'Scope 1 & 2', label: 'Scope 1 and 2 inventory', icon: 'inventory_2', description: 'Activity-data inventory' },
  { id: 'cbam-supplier-pack', tab: 'CBAM', label: 'CBAM supplier pack', icon: 'description', description: 'Supplier data preparation' },
  { id: 'cbam-calculation', tab: 'Embedded emissions', label: 'CBAM embedded emissions worksheet', icon: 'description', description: 'Installation and precursor emissions per tonne' },
  { id: 'cases', tab: 'Cases', label: 'Cases', icon: 'folder_open', description: 'Assessment evidence, checks and versions' },
  { id: 'overview', tab: 'Overview', label: 'MatterCount overview', icon: 'assignment', description: 'Environmental accounting workspace' },
  { id: 'scope-3-inventory', tab: 'Scope 3', label: 'Scope 3 value chain inventory', icon: 'group', description: 'All 15 value chain categories' },
  { id: 'resources', tab: 'Resources', label: 'Water and waste activity register', icon: 'inventory_2', description: 'Water and waste records' },
  { id: 'reports', tab: 'Reports', label: 'Organisation, facilities and reporting', icon: 'assignment', description: 'Facility consolidation, intensity and reduction planning' },
  { id: 'estimates', tab: 'Estimates', label: 'Emission estimates and product footprints', icon: 'assignment', description: 'Source-based activity and lifecycle estimates' },
  { id: 'management', tab: 'Management', label: 'Environmental management dashboard', icon: 'assignment', description: 'Selected activity trends, reduction actions and disclosure preparation' },
  { id: 'industrial', tab: 'Industrial', label: 'Industrial environmental workspace', icon: 'assignment', description: 'Organisation, facility, supplier and environmental dashboard records' },
  { id: 'methods', tab: 'Methods', label: 'Methods and emission factors', icon: 'description', description: 'Reviewed emission factor catalogue' },
] as const).map(tool => ({ ...tool, href: MATTERCOUNT_PATH + '?tool=' + tool.id }));

export const MATTERCOUNT_TOOL_SEARCH_TERMS = MATTERCOUNT_TOOLS.flatMap(tool => [tool.label, tool.description]);

export function isMatterCountToolPath(href: string): boolean {
  const [target] = href.split('#', 1);
  const path = target.split('?', 1)[0].replace(/\/+$/, '');
  return MATTERCOUNT_TOOLS.some(tool => tool.href === target || MATTERCOUNT_PATH + tool.id === path);
}
