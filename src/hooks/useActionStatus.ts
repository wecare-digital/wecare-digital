/**
 * V7 contextual action feedback: the control that was pressed reports its own
 * result ("Saved", "Copied", "Processing", "Correction required") instead of a
 * floating toast. Critical failures must also stay readable: callers keep an
 * inline error message or the shared notification for them.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { actionResultFailed, actionResultUnknown } from '../lib/actionOutcome';

export type ActionStatus = 'idle' | 'processing' | 'done' | 'failed' | 'unknown';

export function useActionStatus(resetMs = 2500) {
  const [status, setStatus] = useState<ActionStatus>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useRef(0);
  const clear = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => () => { run.current += 1; clear(); }, []);
  const execute = useCallback(async <T,>(task: () => Promise<T>): Promise<T | undefined> => {
    const id = ++run.current;
    clear();
    setStatus('processing');
    try {
      const result = await task();
      if (id === run.current) {
        if (actionResultUnknown(result)) setStatus('unknown');
        else if (actionResultFailed(result)) setStatus('failed');
        else {
          setStatus('done');
          timer.current = setTimeout(() => {
            if (id === run.current) setStatus('idle');
          }, resetMs);
        }
      }
      return result;
    } catch (error) {
      // A failed state is not auto-cleared: the user must still see it.
      if (id === run.current) setStatus(actionResultUnknown(error) ? 'unknown' : 'failed');
      throw error;
    }
  }, [resetMs]);
  const reset = useCallback(() => { run.current += 1; clear(); setStatus('idle'); }, []);
  return { status, execute, reset };
}
