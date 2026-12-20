import products from '../content/visaProducts.json';
import { PUBLIC_SHELF_CARD_PALETTE } from './publicHeroRotation';

// Keep each destination's colour stable across filtering, sorting and checkout.
const featured = ['SG','JP','FR','CA'];
export const ordered = [...featured.flatMap(code => products.filter(p => p.code === code)),
  ...products.filter(p => !featured.includes(p.code))];

export const palette = new Map(ordered.map((p,i)=>[p.code, PUBLIC_SHELF_CARD_PALETTE[i % PUBLIC_SHELF_CARD_PALETTE.length]]));
