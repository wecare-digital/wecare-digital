/** Shared result interpretation. Void remains valid for completed legacy commands;
 * explicit failure results must not be painted as success. Callers still own
 * server/provider acknowledgement, pending states and domain-specific validation. */
export function actionResultFailed(result: unknown): boolean {
  return result === false || (
    typeof result === 'object' && result !== null && 'ok' in result && result.ok === false
  );
}
