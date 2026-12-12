import { readFileSync } from 'node:fs';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
export const productDataPolicies = read('../src/content/productDataPolicies.json');
export const shopPolicyRoutes = read('../src/content/shopProductDataPolicyRoutes.json');

// Resolve the URL the browser actually reached, including signed-out redirects
// and generated catalogue/editorial pages, not the originally requested URL.
export function policyForPublicPath(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (Object.hasOwn(productDataPolicies, path)) return productDataPolicies[path];
  if (/^\/shop\/page\/[^/]+$/.test(path)) return productDataPolicies['/shop/page/[page]'];
  const shop = path.match(/^\/shop\/([^/]+)$/);
  if (shop) return productDataPolicies[Object.hasOwn(shopPolicyRoutes, shop[1]) ? shopPolicyRoutes[shop[1]] : '/shop/[slug]'];
  if (/^\/post\/[^/]+$/.test(path)) return productDataPolicies['/post/[slug]'];
  if (/^\/blog\/topic\/[^/]+\/page\/[^/]+$/.test(path)) return productDataPolicies['/blog/topic/[topic]/page/[page]'];
  if (/^\/blog\/topic\/[^/]+$/.test(path)) return productDataPolicies['/blog/topic/[topic]'];
  if (/^\/blog\/page\/[^/]+$/.test(path)) return productDataPolicies['/blog/page/[page]'];
  return undefined;
}
