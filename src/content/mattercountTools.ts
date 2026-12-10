/** Detail-page tools, not separate Shop products or purchasable variants. */
export const MATTERCOUNT_TOOLS = [
  { label: 'Energy calculator', href: '/atmos/mattercount/energy-calculator/', description: 'Factory energy saving estimates' },
  { label: 'Permit tracker', href: '/atmos/mattercount/permit-tracker/', description: 'Permit limits and renewal dates' },
  { label: 'Scope 1 and 2 inventory', href: '/atmos/mattercount/scope-1-2-inventory/', description: 'Activity-data inventory' },
  { label: 'CBAM supplier pack', href: '/atmos/mattercount/cbam-supplier-pack/', description: 'Supplier data preparation' },
  { label: 'Cases', href: '/atmos/mattercount/cases/', description: 'Assessment evidence, checks and versions' },
] as const;

export const MATTERCOUNT_TOOL_SEARCH_TERMS = MATTERCOUNT_TOOLS.flatMap(tool => [tool.label, tool.description]);
export function isMatterCountToolPath(href: string): boolean {
  const path = href.split(/[?#]/, 1)[0].replace(/\/+$/, '');
  return MATTERCOUNT_TOOLS.some(tool => tool.href.replace(/\/+$/, '') === path);
}
