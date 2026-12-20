type Query = Record<string, string | string[] | undefined>;

/** Only explicit create shortcuts leave the payment console. Keep record
 * identifiers and repeated filters, but consume the console's own controls. */
export function wsPaymentHandoff(query: Query, hash: string) {
  const {view, tab, panel, item, ...context} = query;
  if (panel || (tab !== undefined && tab !== 'create')) return null;
  if (view === 'vault' && (!item || item === 'fixed-27')) {
    return {pathname: '/ws/operations/vault', query: context, hash};
  }
  if (view === 'collect' && !item) {
    return {pathname: '/ws/operations/collect', query: context, hash};
  }
  return null;
}
