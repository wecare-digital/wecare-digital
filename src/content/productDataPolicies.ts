import registry from './productDataPolicies.json';
import shopRoutes from './shopProductDataPolicyRoutes.json';

export interface ProductPolicyRow {
  label: string;
  text: string;
  links?: readonly { label: string; href: string }[];
}
export interface ProductDataPolicy {
  commerce: boolean;
  rows: readonly ProductPolicyRow[];
  delivery?: string;
  footer?: string;
}

// The public copy describes customer rights and actual service conditions only.
// The internal source-rights evidence index is intentionally not imported.
const policies: Readonly<Record<string, ProductDataPolicy>> = registry;

const shopAliases: Readonly<Record<string, string>> = shopRoutes;

export function productDataPolicyForRoute(pathname: string, productSlug?: string): ProductDataPolicy | undefined {
  const route = pathname.endsWith('/') && pathname !== '/' ? pathname.slice(0, -1) : pathname;
  const policyRoute = route === '/shop/[slug]' && productSlug && Object.hasOwn(shopAliases, productSlug) ? shopAliases[productSlug] : route;
  return Object.hasOwn(policies, policyRoute) ? policies[policyRoute] : undefined;
}
