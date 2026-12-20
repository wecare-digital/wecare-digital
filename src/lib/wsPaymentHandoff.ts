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

/** Changing an invoice preset must not discard the recipient or repeated filters. */
export function wsPaymentItemLocation(query: Query, item: string, hash: string) {
  const context = {...query};
  for (const key of ['panel', 'ledger', 'section']) delete context[key];
  return {pathname:'/ws/operations/payments', query:{...context, view:'collect', tab:'create', item}, hash};
}
