/** Shared result interpretation. Void remains valid for completed legacy commands;
 * explicit failure results must not be painted as success. Callers still own
 * server/provider acknowledgement, pending states and domain-specific validation. */
export function actionResultFailed(result: unknown): boolean {
  return result === false || (
    typeof result === 'object' && result !== null && 'ok' in result && result.ok === false
  );
}

/** Refusals or uncertain write outcomes with explicit server metadata must not
 * re-execute the attempted callback. Legacy boolean/throwing callers still own
 * their domain-specific recovery and should adopt structured outcomes. */
export function actionResultCanRetry(result: unknown): boolean {
  if (typeof result !== 'object' || result === null) return true;
  const record = result as Record<string, unknown>;
  const failure = typeof record.failure === 'object' && record.failure !== null
    ? record.failure as Record<string, unknown> : record;
  return !actionResultUnknown(result) && failure.retryable !== false;
}

/** Explicit uncertain write outcomes must be reconciled before another submission. */
export function actionResultUnknown(result: unknown): boolean {
  if (typeof result !== 'object' || result === null) return false;
  const r = result as Record<string, unknown>;
  const failure = r.failure;
  return r.outcomeUnknown === true || (typeof failure === 'object' && failure !== null && (failure as Record<string, unknown>).outcomeUnknown === true);
}

/** The one outcome model shared by useActionStatus and useContextualFeedback. */
export type ActionOutcome = 'done' | 'failed' | 'unknown';
/** Interpret a returned result: uncertain writes are 'unknown', never silently 'failed' or 'done'. */
export function classifyActionResult(result: unknown): ActionOutcome {
  if (actionResultUnknown(result)) return 'unknown';
  return actionResultFailed(result) ? 'failed' : 'done';
}
/** Interpret a thrown error: only an explicit uncertain outcome is 'unknown'. */
export function classifyActionError(error: unknown): Exclude<ActionOutcome, 'done'> {
  return actionResultUnknown(error) ? 'unknown' : 'failed';
}
