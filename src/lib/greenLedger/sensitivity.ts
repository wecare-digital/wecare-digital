// Sensitivity grid over tariff and operating hours. Every cell is computed by the same engine
// (calculate) on a modified copy of the inputs, so there is no second formula. Steps are percent
// changes chosen by the user. A blank base value stays blank, so UNKNOWN propagates.
import * as D from './decimal.ts';
import { calculate } from './engine.ts';
import type { AssessmentInput, LineInput, RawNumber } from './engine.ts';
import { normaliseText } from './engine.ts';
import type { PaybackValue, Value } from './value.ts';

export interface SensitivityCell {
  tariff_pct: string;
  hours_pct: string;
  net_annual_saving_inr: Value;
  simple_payback_years: PaybackValue;
  npv_inr: Value;
}

export interface SensitivityGrid {
  tariff_steps_pct: string[];
  hours_steps_pct: string[];
  hours_axis_applies: boolean;
  cells: SensitivityCell[];
  errors: { code: 'SENSITIVITY_STEP_INVALID'; step: string; message: string }[];
}

// base * (1 + pct/100), exact. A blank or unparseable base is returned unchanged.
const scale = (raw: RawNumber, pct: D.Decimal): RawNumber => {
  const text = normaliseText(raw);
  if (text === null || !D.isDecimalText(text)) {
    return raw;
  }
  const factor = D.add(D.ONE, D.div(pct, D.fromInteger(100)));
  return D.toString(D.mul(D.parseDecimal(text), factor));
};

const adjustLine = (line: LineInput, tariffPct: D.Decimal, hoursPct: D.Decimal): LineInput => ({
  ...line,
  tariff_inr_per_unit: scale(line.tariff_inr_per_unit, tariffPct),
  hours_per_period: line.mode === 'B' ? scale(line.hours_per_period, hoursPct) : line.hours_per_period,
});

const parseStep = (step: string): D.Decimal | null => {
  const text = step.trim();
  if (!D.isDecimalText(text)) {
    return null;
  }
  const value = D.parseDecimal(text);
  // A step below -100 percent would make the price or hours negative.
  return D.compare(value, D.fromInteger(-100)) < 0 ? null : value;
};

export const sensitivityGrid = (
  input: AssessmentInput,
  tariffStepsPct: readonly string[],
  hoursStepsPct: readonly string[],
): SensitivityGrid => {
  const errors: SensitivityGrid['errors'] = [];
  const parse = (steps: readonly string[]): { text: string; value: D.Decimal }[] =>
    steps.flatMap((s) => {
      const v = parseStep(s);
      if (v === null) {
        errors.push({ code: 'SENSITIVITY_STEP_INVALID', step: s, message: 'A step must be a plain decimal percent of -100 or more.' });
        return [];
      }
      return [{ text: D.toString(v), value: v }];
    });
  const tariffs = parse(tariffStepsPct);
  const hours = parse(hoursStepsPct);
  const cells: SensitivityCell[] = [];
  for (const t of tariffs) {
    for (const h of hours) {
      const result = calculate({ ...input, lines: input.lines.map((l) => adjustLine(l, t.value, h.value)) });
      cells.push({
        tariff_pct: t.text,
        hours_pct: h.text,
        net_annual_saving_inr: result.net_annual_saving_inr,
        simple_payback_years: result.simple_payback_years,
        npv_inr: result.npv_inr,
      });
    }
  }
  return {
    tariff_steps_pct: tariffs.map((t) => t.text),
    hours_steps_pct: hours.map((h) => h.text),
    hours_axis_applies: input.lines.some((l) => l.mode === 'B'),
    cells,
    errors,
  };
};
