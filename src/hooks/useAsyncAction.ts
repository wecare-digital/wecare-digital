/**
 * Shared async-action state for Button: processing, success, failure and retry. While
 * processing, Button stays focusable (aria-disabled) and swallows repeat clicks, so no
 * separate disabled flag is needed.
 * Built on useActionStatus. It carries no copy: callers pass their own labels to Button.
 *
 *   const save = useAsyncAction( () => api.save( draft ) );
 *   <Button { ...save.buttonProps } statusLabels={ { processing, done, failed } }>{ label }</Button>
 *
 * A failed run keeps the same task so retry() repeats it. Errors are reported through
 * onError and never swallowed silently.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useActionStatus, type ActionStatus } from './useActionStatus';

export interface AsyncActionOptions {
  resetMs?: number;
  onError?: (error: unknown) => void;
}

export function useAsyncAction<T>(task: () => Promise<T>, { resetMs, onError }: AsyncActionOptions = {}) {
  const { status, execute, reset } = useActionStatus(resetMs);
  const taskRef = useRef(task);
  useEffect(() => { taskRef.current = task; });
  const run = useCallback(async (): Promise<T | undefined> => {
    try {
      return await execute(() => taskRef.current());
    } catch (error) {
      onError?.(error);
      return undefined;
    }
  }, [execute, onError]);
  const buttonProps = {
    status: status as ActionStatus,
    onClick: () => { void run(); },
  };
  return { status, run, retry: run, reset, busy: status === 'processing', failed: status === 'failed', buttonProps };
}
