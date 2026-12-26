/**
 * THE card table: one row per slot, in the approved 1-2-3-4-5 order. A card's row comes from its
 * position in the shelf, and the shelf follows the menu, so adding, removing or moving a product
 * re-deals colours and marks by itself. Fills and accents stay in PUBLIC_SHELF_CARD_PALETTE (the
 * blog shares them) in the same order.
 */
export const SHOP_CARD_TABLE = [
  { colour: 'amber', ink: '#dba32b', mark: 'arcs' },
  { colour: 'purple', ink: '#a97de2', mark: 'zigzag' },
  { colour: 'green', ink: '#65ac71', mark: 'dots' },
  { colour: 'blue', ink: '#6ba1e6', mark: 'sparkle' },
  { colour: 'lime', ink: '#97bc37', mark: 'fan' },
] as const;

export type ShopCardMark = (typeof SHOP_CARD_TABLE)[number]['mark'];

/** Shelf position (0 = first card) to table row. */
export const shopCardSlotIndex = (position: number): number =>
  ((position % SHOP_CARD_TABLE.length) + SHOP_CARD_TABLE.length) % SHOP_CARD_TABLE.length;
