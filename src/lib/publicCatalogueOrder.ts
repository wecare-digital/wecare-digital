import type { NavColumn, NavLink } from './publicNavigation';
import type { ShopListing } from '../content/shopProducts';

export type ShopDisplayListing = ShopListing & {
  discoveryStatus?: 'Pricing not listed' | 'Not launched' | 'Free tool' | 'Sign-in required';
};

const keyFor = (href: string): string => {
  const index = href.search(/[?#]/);
  const path = index < 0 ? href : href.slice(0,index);
  return path.replace(/\/+$/, '') + (index < 0 ? '' : href.slice(index));
};

/** Derive the shelf from the same navigation tree as the header. Commerce
 * records win over discovery-only metadata; never synthesize an offer. */
export function buildPublicShopShelf(
  columns: readonly NavColumn[],
  commerce: readonly ShopDisplayListing[],
  discovery: readonly ShopDisplayListing[],
  resolveHref: (label: string, href: string) => string,
): ShopDisplayListing[] {
  const result: ShopDisplayListing[] = [];
  const seen = new Set<string>();
  const knownPaths = new Set(commerce.map(row => keyFor(row.href)));
  const knownSlugs = new Set(commerce.map(row => row.slug));
  const known = [...commerce, ...discovery.filter(row => !knownSlugs.has(row.slug) && !knownPaths.has(keyFor(row.href)))];
  const add = (row: ShopDisplayListing) => {
    if (seen.has(row.slug)) return;
    seen.add(row.slug);
    result.push(row);
  };
  const roots: {link: NavLink; request: boolean}[] = [];
  for (const column of columns) for (const section of column.sections) {
    if (section.heading === 'Products' || section.heading === 'Request') {
      for (const link of section.links) roots.push({link,request:section.heading === 'Request'});
    } else if (section.heading === 'Refer & Earn') {
      for (const link of section.links) if (link.label === 'Partner') roots.push({link,request:false});
    }
  }
  const menuPaths = new Set<string>();
  const collect = (link: NavLink) => {
    if (link.href && !link.external) menuPaths.add(keyFor(resolveHref(link.label,link.href)));
    for (const child of link.children || []) collect(child);
  };
  roots.forEach(({link})=>collect(link));
  const visit = (link: NavLink, family: string[], request: boolean) => {
    if (link.href && !link.external && link.href.startsWith('/') && !link.href.startsWith('//')) {
      const href = resolveHref(link.label, link.href);
      const key = keyFor(href);
      const matches = known.filter(row => keyFor(row.href) === key);
      if (matches.length) matches.forEach(add);
      else add({
        slug: 'browse:' + key, name: [...family,link.label].join(' · '),
        href, source:'catalogue',
        blurb: request || href.startsWith('/orders') ? 'Open the existing customer action. Sign in to continue.' : 'Open the product page for details and availability.',
        discoveryStatus: request || href.startsWith('/orders') ? 'Sign-in required' : 'Pricing not listed',
      });
      // Existing tools nested under a menu destination stay next to their parent.
      if (!/[?#]/.test(key) && key !== '/orders') {
        known.filter(row => keyFor(row.href).startsWith(key + '/') && !menuPaths.has(keyFor(row.href))).forEach(add);
      }
    }
    for (const child of link.children || []) visit(child, [...family,link.label], request);
  };
  roots.forEach(({link,request})=>visit(link, [], request));
  // Contribution and any authoritative products not yet in the menu stay
  // discoverable. A new menu entry immediately moves its matching card.
  known.forEach(add);
  return result;
}
