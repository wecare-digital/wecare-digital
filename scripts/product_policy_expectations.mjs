import { readFileSync } from 'node:fs';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
export const productDataPolicies = read('../src/content/productDataPolicies.json');

// Resolve the URL the browser actually reached, including signed-out redirects
// and generated catalogue/editorial pages, not the originally requested URL.
export function policyForPublicPath(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return undefined; // Home retains its registry entry, but renders no disclosure.
  if (Object.hasOwn(productDataPolicies, path)) return productDataPolicies[path];
  if (/^\/elsewhere\/visa\/[^/]+$/.test(path)) return productDataPolicies['/elsewhere/visa/[country]'];
  const shop = path.match(/^\/shop\/([^/]+)$/);
  if (shop) return productDataPolicies['/shop/[slug]'];
  if (/^\/post\/[^/]+$/.test(path)) return productDataPolicies['/post/[slug]'];
  if (/^\/blog\/topic\/[^/]+$/.test(path)) return productDataPolicies['/blog/topic/[topic]'];
  return undefined;
}
