// Emissions path. With the production bundle (zero factors) the result is always UNKNOWN with
// NO_AUTHORISED_FACTOR. The compute path runs only when the registry resolves a factor through
// every use-time check, and it records the factor and method versions used.
//
// Emission change convention: change = -(annual saving) x factor, so a reduction is negative.
import * as D from './decimal.ts';
import { resolveFactor } from './registry/loader.ts';
import type { ResolveOptions } from './registry/loader.ts';
import type { RegistryBundle, Rejection } from './registry/types.ts';
import { convert } from './units.ts';
import { isKnown } from './value.ts';
import type { AssessmentInput, AssessmentResult } from './engine.ts';

export const NO_FACTOR_MESSAGE = 'No registered, reviewed emission factor is available in this version';

export interface EmissionsContext {
  geography: string;
  method_id: string;
  method_version: string;
  gwp_basis: string;
}

// Context the calculator page supplies today. Every field is blank because the page has no
// geography, method or GWP basis inputs yet. Blank fields count as missing, so a factor that is
// registered later gives UNKNOWN with the missing items named, never a number from a guessed context.
export const BLANK_EMISSIONS_CONTEXT: EmissionsContext = { geography: '', method_id: '', method_version: '', gwp_basis: '' };

const CONTEXT_FIELDS: Array<keyof EmissionsContext> = ['geography', 'method_id', 'method_version', 'gwp_basis'];

export interface FactorReference {
  factor_id: string;
  factor_version: string;
  method_id: string;
  method_version: string;
  gwp_basis: string;
  bundle_version: string;
  bundle_hash: string;
  warnings: string[];
}

export interface EmissionsLine {
  line_id: string;
  annual_change: string;
  unit_out: string;
  factor: FactorReference;
}

export type EmissionsResult =
  | {
      status: 'UNKNOWN';
      code: 'NO_AUTHORISED_FACTOR' | 'EMISSIONS_CONTEXT_MISSING' | 'ENERGY_UNKNOWN' | string;
      message: string;
      missing: string[];
      rejections: Rejection[];
    }
  | {
      status: 'KNOWN';
      lines: EmissionsLine[];
      // Present only when every line shares one output unit. Never a sum across units.
      total_annual_change: { value: string; unit_out: string } | null;
    };

const unknownResult = (code: string, message: string, missing: string[] = [], rejections: Rejection[] = []): EmissionsResult => ({
  status: 'UNKNOWN',
  code,
  message,
  missing,
  rejections,
});

export const calculateEmissions = (
  input: AssessmentInput,
  result: AssessmentResult,
  registry: RegistryBundle,
  context: EmissionsContext | null,
  options: ResolveOptions = {},
): EmissionsResult => {
  const period = input.project.activity_period ?? null;
  const missingContext: string[] = [];
  if (context === null) {
    missingContext.push('emissions_context');
  } else {
    for (const f of CONTEXT_FIELDS) {
      if (context[f].trim() === '') {
        missingContext.push(`emissions_context.${f}`);
      }
    }
  }
  if (period === null) {
    missingContext.push('project.activity_period');
  }

  // No candidate entry for any carrier means there is nothing to check: NO_AUTHORISED_FACTOR.
  const carriers = new Set(input.lines.map((l) => l.carrier));
  const hasCandidate = registry.entries.some((e) => carriers.has(e.activity_type));
  if (!hasCandidate) {
    return unknownResult('NO_AUTHORISED_FACTOR', NO_FACTOR_MESSAGE);
  }
  if (context === null || period === null || missingContext.length > 0) {
    return unknownResult(
      'EMISSIONS_CONTEXT_MISSING',
      `A reviewed emission factor exists for this energy type, but it cannot be applied because these are not provided: ${missingContext.join(', ')}. Emissions need the activity period, site geography, method and GWP basis.`,
      missingContext,
    );
  }

  const lines: EmissionsLine[] = [];
  for (const line of result.lines) {
    if (!isKnown(line.annual_saving)) {
      return unknownResult('ENERGY_UNKNOWN', `Annual saving for ${line.id} is UNKNOWN, so its emission change is UNKNOWN.`, [...(line.annual_saving.kind === 'UNKNOWN' ? line.annual_saving.missing : [])]);
    }
    const resolved = resolveFactor(
      registry,
      {
        activity_type: line.carrier,
        activity_unit: line.unit,
        period_start: period.start,
        period_end: period.end,
        geography: context.geography,
        method_id: context.method_id,
        method_version: context.method_version,
        gwp_basis: context.gwp_basis,
      },
      options,
    );
    if (!resolved.ok) {
      return unknownResult(resolved.code, resolved.message, [], resolved.rejections);
    }
    const entry = resolved.entry;
    const qty = convert(line.annual_saving.value, line.unit, entry.unit_in);
    if (!qty.ok) {
      return unknownResult('UNIT_INCOMPATIBLE', qty.message);
    }
    const change = D.neg(D.mul(qty.value, D.parseDecimal(entry.factor_value)));
    lines.push({
      line_id: line.id,
      annual_change: D.toString(change),
      unit_out: entry.unit_out,
      factor: {
        factor_id: entry.id,
        factor_version: entry.version,
        method_id: entry.calculation_method,
        method_version: entry.calculation_method_version,
        gwp_basis: entry.gwp_basis,
        bundle_version: registry.bundleVersion,
        bundle_hash: registry.bundleHash,
        warnings: resolved.warnings,
      },
    });
  }
  const units = new Set(lines.map((l) => l.unit_out));
  let total: { value: string; unit_out: string } | null = null;
  if (lines.length > 0 && units.size === 1) {
    total = {
      value: D.toString(lines.reduce((acc, l) => D.add(acc, D.parseDecimal(l.annual_change)), D.ZERO)),
      unit_out: lines[0].unit_out,
    };
  }
  return { status: 'KNOWN', lines, total_annual_change: total };
};
