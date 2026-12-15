/**
 * Shared async-action state for Button: processing, success, failure and retry. While
 * processing, Button stays focusable (aria-disabled) and swallows repeat clicks, so no
 * separate disabled flag is needed.
 * Built on useActionStatus. It carries no copy: callers pass their own labels to Button.
 *
 *   const save = useAsyncAction( () => api.save( draft ) );
 *   <Button { ...save.buttonProps } statusLabels={ { processing, done, failed } }>{ label }</Button>
 *
 * Only a failed attempt may be retried. An explicit retry repeats its callback, not the latest render's callback.
 * Callers should capture immutable inputs; explicit new submissions use run().
 * Thrown errors are reported through onError, explicit failure results via status.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useActionStatus, type ActionStatus } from './useActionStatus';
import { actionResultFailed, actionResultCanRetry, actionResultUnknown } from '../lib/actionOutcome';

export interface AsyncActionOptions {
  resetMs?: number;
  onError?: (error: unknown) => void;
}

export function useAsyncAction<T>(task: () => Promise<T>, { resetMs, onError }: AsyncActionOptions = {}) {
  const { status, execute, reset: resetStatus } = useActionStatus(resetMs);
  const taskRef = useRef(task);
  const attemptedTask = useRef<(() => Promise<T>) | null>(null);
  const inFlight = useRef(false);
  const unresolved = useRef(false);
  const revision = useRef(0);
  useEffect(() => { taskRef.current = task; });
  useEffect(() => () => { revision.current += 1; attemptedTask.current = null; }, []);
  const invoke = useCallback(async (submitted: () => Promise<T>): Promise<T | undefined> => {
    // Claim before awaiting or rendering: double clicks and direct run() calls
    // must not submit a second operation. This is not server-side idempotency.
    if (inFlight.current || unresolved.current) return undefined;
    inFlight.current = true;
    const id = ++revision.current;
    attemptedTask.current = null;
    try {
      const result = await execute(submitted);
      if (id === revision.current && actionResultUnknown(result)) unresolved.current = true;
      else if (id === revision.current && actionResultFailed(result) && actionResultCanRetry(result)) attemptedTask.current = submitted;
      return result;
    } catch (error) {
      if (id === revision.current) {
        if (actionResultUnknown(error)) unresolved.current = true;
        else if (actionResultCanRetry(error)) attemptedTask.current = submitted;
        onError?.(error);
      }
      return undefined;
    } finally {
      inFlight.current = false;
    }
  }, [execute, onError]);
  const run = useCallback(() => invoke(taskRef.current), [invoke]);
  const retry = useCallback((): Promise<T | undefined> => attemptedTask.current ? invoke(attemptedTask.current) : Promise.resolve(undefined), [invoke]);
  const reset = useCallback(() => {
    // A reset is not cancellation. Keep real processing visible and locked.
    if (inFlight.current || unresolved.current) return;
    revision.current += 1; attemptedTask.current = null; resetStatus();
  }, [resetStatus]);
  // Caller supplies an authorized, authoritative read of the operation's identity.
  // Reconciliation does not replay the original write, even when not applied.
  const reconcile = useCallback(async (verify: () => Promise<'applied' | 'not-applied' | 'unknown'>) => {
    if (!unresolved.current || inFlight.current) return false;
    inFlight.current = true;
    const id = ++revision.current;
    try {
      const result = await verify();
      if (id !== revision.current || (result !== 'applied' && result !== 'not-applied')) return false;
      unresolved.current = false;
      attemptedTask.current = null;
      resetStatus();
      return true;
    } catch { return false; }
    finally { inFlight.current = false; }
  }, [resetStatus]);
  const buttonProps = {
    status: status as ActionStatus,
    onClick: () => { void run(); },
  };
  return { status, run, retry, reset, reconcile, reconciliationRequired: status === 'unknown', busy: status === 'processing', failed: status === 'failed', buttonProps };
}
