// Only destinations with a concrete WS operations page. Preserve the raw
// suffix so repeated query keys, encoded record references and hashes survive.
const targets = new Map([
  ['/workspace/commerce', '/ws/operations/commerce'],
  ['/workspace/service', '/ws/operations/service'],
  ['/workspace/payments', '/ws/operations/payments'],
  ['/workspace/communications', '/ws/operations/communications'],
  ['/workspace/engage/channels', '/ws/operations/engage-channels'],
]);

export function wsOperationHref(pathname: string, href: string): string {
  if (!pathname.startsWith('/ws/operations/')) return href;
  const path = href.split(/[?#]/, 1)[0];
  const target = targets.get(path.replace(/\/$/, ''));
  return target ? target + href.slice(path.length) : href;
}
