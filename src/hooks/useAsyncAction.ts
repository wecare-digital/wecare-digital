/**
 * Shared async-action state for Button: processing, success, failure and retry. While
 * processing, Button stays focusable (aria-disabled) and swallows repeat clicks, so no
 * separate disabled flag is needed.
 * Built on useActionStatus. It carries no copy: callers pass their own labels to Button.
 *
 *   const save = useAsyncAction( () => api.save( draft ) );
 *   <Button { ...save.buttonProps } statusLabels={ { processing, done, failed } }>{ label }</Button>
 *
 * An explicit retry repeats the attempted callback, not the latest render's callback.
 * Callers should capture immutable inputs; explicit new submissions use run().
 * Thrown errors are reported through onError, explicit failure results via status.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useActionStatus, type ActionStatus } from './useActionStatus';

export interface AsyncActionOptions {
  resetMs?: number;
  onError?: (error: unknown) => void;
}

export function useAsyncAction<T>(task: () => Promise<T>, { resetMs, onError }: AsyncActionOptions = {}) {
  const { status, execute, reset: resetStatus } = useActionStatus(resetMs);
  const taskRef = useRef(task);
  const attemptedTask = useRef<(() => Promise<T>) | null>(null);
  useEffect(() => { taskRef.current = task; });
  const invoke = useCallback(async (submitted: () => Promise<T>): Promise<T | undefined> => {
    attemptedTask.current = submitted;
    try {
      return await execute(submitted);
    } catch (error) {
      onError?.(error);
      return undefined;
    }
  }, [execute, onError]);
  const run = useCallback(() => invoke(taskRef.current), [invoke]);
  const retry = useCallback((): Promise<T | undefined> => attemptedTask.current ? invoke(attemptedTask.current) : Promise.resolve(undefined), [invoke]);
  const reset = useCallback(() => { attemptedTask.current = null; resetStatus(); }, [resetStatus]);
  const buttonProps = {
    status: status as ActionStatus,
    onClick: () => { void run(); },
  };
  return { status, run, retry, reset, busy: status === 'processing', failed: status === 'failed', buttonProps };
}
