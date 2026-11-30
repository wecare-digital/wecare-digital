// Display rounding policy. Chosen in Stage B and flagged for Gate 9 expert review (risk R-36).
// The report states this policy. Calculation always runs at full decimal precision.
import { DIVISION_SCALE } from './decimal.ts';

export const ROUNDING_POLICY = {
  mode: 'half-even',
  internalDivisionScale: DIVISION_SCALE,
  inrPlaces: 2,
  quantityPlaces: 3,
  yearsPlaces: 2,
  statement:
    'Calculations use full decimal precision. Figures are rounded only for display: INR to 2 decimal places, quantities to 3, years to 2, using round half to even. Rounded figures are never used in a later calculation.',
} as const;
