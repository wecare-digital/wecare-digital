import registry from './productDataPolicies.json';

export interface ProductDataPolicy {
  scope: string;
  rights: string;
  accuracy: string;
  privacy?: string;
}

// Only explicitly reviewed routes get new copy. Dynamic paths use Next's route template.
// Legal documents themselves keep their existing disclosure; Home/404 are excluded by design.
const policies: Readonly<Record<string, ProductDataPolicy>> = registry;

export function productDataPolicyForRoute(pathname: string): ProductDataPolicy | undefined {
  return policies[pathname.replace(/\\/+$|^$/g, '') || '/'];
}
