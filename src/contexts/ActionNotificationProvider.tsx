/**
 * ONE action-notification state machine and ONE in-flow feedback region per mounted route.
 *
 * Public and Workspace keep compatibility hooks, but neither creates another
 * timer, queue, visible toast or independent renderer. Contextual validation,
 * uncertain payments/WhatsApp, OTP and Vault access stay inline in their pages.
 */
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { useRouter } from 'next/router';
import { createPortal } from 'react-dom';
import { ActionFeedbackSlots, type FeedbackSlotKind } from './ActionFeedbackSlot';
import ActionFeedbackNotice from '../components/ui/ActionFeedbackNotice';
import { normalizeActionNotification } from '../lib/actionNotificationText';

export type ActionNotificationType = 'success' | 'error' | 'warning' | 'info';
type ActionNotificationScope = 'public' | 'workspace';

interface ActionNotificationOptions {
  /** Zero pins a contextual action until replaced, cleared or route changed. */
  durationMs?: number;
  /** Do not let an old async result replace a newer action or new page. */
  ownerId?: number;
}

interface ActiveNotification {
  id: number;
  type: ActionNotificationType;
  message: string;
}

interface ActionNotificationAPI {
  show: (type: ActionNotificationType, message: unknown, options?: ActionNotificationOptions) => number;
  hide: (ownerId?: number) => void;
}

const ActionContext = createContext<ActionNotificationAPI | null>(null);

export { normalizeActionNotification } from '../lib/actionNotificationText';

export function useActionNotification(): ActionNotificationAPI {
  const value = useContext(ActionContext);
  if (!value) throw new Error('ActionNotificationProvider is required');
  return value;
}

export function ActionNotificationProvider({
  children, scope,
}: { children: React.ReactNode; scope: ActionNotificationScope }): React.ReactElement {
  const router = useRouter();
  const activeType = useRef<ActionNotificationType | null>(null);
  const [active, setActive] = useState<ActiveNotification | null>(null);
  const [slots, setSlots] = useState<{ node: HTMLDivElement; kind: FeedbackSlotKind }[]>([]);
  const register = useCallback((node: HTMLDivElement, kind: FeedbackSlotKind) => {
    setSlots(current => [...current.filter(slot => slot.node !== node), { node, kind }]);
    return () => setSlots(current => current.filter(slot => slot.node !== node));
  }, []);
  const nextId = useRef(0);
  const activeId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const hide = useCallback((ownerId?: number) => {
    // A completed old request must not dismiss a newer action's result.
    if (ownerId !== undefined && ownerId !== activeId.current) return;
    stopTimer();
    activeId.current = 0;
    activeType.current = null;
    setActive(null);
  }, [stopTimer]);

  const show = useCallback((
    type: ActionNotificationType, message: unknown,
    options: ActionNotificationOptions = {},
  ): number => {
    const normalized = normalizeActionNotification(message, type);
    if (!normalized) return 0;
    // 0 is the "no pending toast" sentinel, never a valid action owner.
    // Otherwise idle state could mistakenly admit a result with ownerId: 0.
    if (options.ownerId !== undefined
      && (!Number.isSafeInteger(options.ownerId) || options.ownerId < 1
        || options.ownerId !== activeId.current)) return 0;
    // A persistent error/warning is never silently replaced by an unrelated
    // success or info result; only another error/warning or a dismiss clears it.
    if ((activeType.current === 'error' || activeType.current === 'warning')
      && (type === 'success' || type === 'info') && options.ownerId === undefined) return 0;
    stopTimer();
    const id = ++nextId.current;
    activeId.current = id;
    activeType.current = type;
    setActive({ id, type, message: normalized });

    // Public errors are persistent. Workspace errors and warnings also stay
    // readable until dismissed/replaced. Ordinary success/info lasts 5 seconds.
    const requested = options.durationMs;
    // Callers cannot accidentally auto-dismiss an error by passing a timeout.
    // Processing (info) can still explicitly request durationMs: 0.
    const duration = (type === 'error' || type === 'warning') ? 0
      : typeof requested === 'number' && Number.isFinite(requested)
        ? Math.min(60000, Math.max(0, requested))
        : 5000;
    if (duration > 0) {
      timer.current = setTimeout(() => {
        if (activeId.current !== id) return;
        activeId.current = 0;
        activeType.current = null;
        timer.current = null;
        setActive(current => current?.id === id ? null : current);
      }, duration);
    }
    return id;
  }, [stopTimer]);

  // Never carry "Done." or a pending state across an unrelated route.
  useEffect(() => {
    // Shallow query updates stay on the same page; keep a persistent result.
    const onChange = (_url: string, opts?: { shallow?: boolean }) => { if (!opts?.shallow) hide(); };
    router.events.on('routeChangeStart', onChange);
    return () => router.events.off('routeChangeStart', onChange);
  }, [router.events, hide]);
  useEffect(() => () => stopTimer(), [stopTimer]);

  const api = useMemo(() => ({ show, hide }), [show, hide]);
  const target = [...slots].reverse().find(slot => slot.kind === 'dialog')
    ?? [...slots].reverse().find(slot => slot.kind === 'page');
  // One renderer. Closing a dialog moves the existing result to the page slot;
  // never claim it belongs to an unrelated control or lose a persistent error.
  const notice = active ? <div data-wc-unified-action-notice-host="true" data-wc-feedback-scope={scope}>
    <ActionFeedbackNotice key={active.id} type={active.type} message={active.message} onDismiss={() => hide(active.id)} />
  </div> : null;
  return <ActionContext.Provider value={api}>
    <ActionFeedbackSlots.Provider value={register}>
      {children}
      {notice && (target ? createPortal(notice, target.node) : notice)}
    </ActionFeedbackSlots.Provider>
  </ActionContext.Provider>;
}
