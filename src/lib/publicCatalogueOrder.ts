import type { NavColumn, NavLink } from './publicNavigation';
import type { ShopListing } from '../content/shopProducts';
import { isMatterCountToolPath } from '../content/mattercountTools.ts';
import { validateShelfDisplaySkus } from './catalogueDisplaySku.ts';
import directory from '../content/bharatSearch.json' with { type: 'json' };

export type ShopDisplayListing = ShopListing & {
  discoveryStatus?: 'Pricing not listed' | 'Not launched' | 'Free tool' | 'Sign-in required';
};

/** Information destinations use the same product metadata as their public pages. */
export function bharatSearchDiscoveryListings(): ShopDisplayListing[] {
  return directory.pages.map<ShopDisplayListing>(page => ({
    slug: 'bharat-search-' + page.id,
    name: 'Bharat Search · ' + page.name,
    href: '/bharat-search/' + page.id + '/',
    blurb: page.description,
    source: 'catalogue',
    discoveryStatus: 'Free tool',
  }));
}

const keyFor = (href: string): string => {
  const index = href.search(/[?#]/);
  const path = index < 0 ? href : href.slice(0,index);
  return path.replace(/\/+$/, '') + (index < 0 ? '' : href.slice(index));
};

const isContribution = (row: ShopDisplayListing): boolean =>
  row.slug === 'contribute' || keyFor(row.href) === '/shop/contribute';

/** Keep the contribution destination last without disturbing other ordering. */
export function pinContributionLast(rows: readonly ShopDisplayListing[]): ShopDisplayListing[] {
  return [...rows.filter(row => !isContribution(row)), ...rows.filter(isContribution)];
}

/** Apply the approved repeating palette to the final, unfiltered shelf.
 * Insertion/removal/reordering recomputes every subsequent slot. Search may
 * reuse the resulting map so a matched product retains its current colour. */
export function cataloguePaletteBySlug<T>(rows: readonly ShopDisplayListing[], palette: readonly T[]): Map<string,T> {
  return palette.length ? new Map(rows.map((row,index) => [row.slug,palette[index % palette.length]] as const)) : new Map<string,T>();
}

/** The Header navigation is the discovery/order authority; catalogue records
 * supply metadata only. Detail tools stay on their parent product page, and
 * removing a menu entry must not reintroduce it as a loose record. */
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
    if (seen.has(row.slug) || isContribution(row) || isMatterCountToolPath(row.href)) return;
    seen.add(row.slug);
    result.push(row);
  };
  const roots: {link: NavLink; request: boolean}[] = [];
  for (const column of columns) for (const section of column.sections) {
    if (['Products', 'Request', 'Refer & Earn'].includes(section.heading)) {
      for (const link of section.links) roots.push({link,request:section.heading === 'Request'});
    }
  }
  const visit = (link: NavLink, family: string[], request: boolean) => {
    if (link.href && !link.external && link.href.startsWith('/') && !link.href.startsWith('//')) {
      const href = resolveHref(link.label, link.href);
      const key = keyFor(href);
      // Contribute always uses the existing detail page, never a menu checkout link.
      if (key !== '/shop/contribute' && link.label !== 'Contribute' && !isMatterCountToolPath(href)) {
        const matches = known.filter(row => keyFor(row.href) === key && !isContribution(row));
        if (matches.length) matches.forEach(add);
        else add({
          slug: 'browse:' + key, name: [...family,link.label].join(' · '),
          href, source:'catalogue',
          blurb: request || href.startsWith('/orders') ? 'Open the existing customer action. Sign in to continue.' : 'Open the product page for details and availability.',
          discoveryStatus: request || href.startsWith('/orders') ? 'Sign-in required' : 'Pricing not listed',
        });
      }
    }
    const nextFamily = [...family,link.label];
    for (const child of link.children || []) visit(child, nextFamily, request);
    // Retired non-navigable identity retained only while its family is in the menu.
    if (link.shopIdentitySlug) {
      const identity = known.find(row => row.slug === link.shopIdentitySlug);
      if (identity) add(identity);
    }
  };
  roots.forEach(({link,request})=>visit(link, [], request));
  const contribution = known.find(row => row.slug === 'contribute' && keyFor(row.href) === '/shop/contribute')
    || known.find(row => keyFor(row.href) === '/shop/contribute');
  result.push(contribution || {
    slug:'contribute', name:'Contribute', href:'/shop/contribute/', source:'catalogue',
    blurb:'Support WECARE.DIGITAL', discoveryStatus:'Pricing not listed',
  });
  validateShelfDisplaySkus(result);
  return result;
}
