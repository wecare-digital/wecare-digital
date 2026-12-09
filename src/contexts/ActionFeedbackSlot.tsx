import React, { createContext, useContext, useEffect, useRef } from 'react';

export type FeedbackSlotKind = 'page' | 'dialog';
type RegisterSlot = (node: HTMLDivElement, kind: FeedbackSlotKind) => () => void;
export const ActionFeedbackSlots = createContext<RegisterSlot | null>(null);

/** Explicit in-flow destination. No floating overlay and no guessed action owner. */
export function ActionFeedbackSlot({ kind = 'page', className }: { kind?: FeedbackSlotKind; className?: string }) {
  const register = useContext(ActionFeedbackSlots);
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!register || !node.current) return;
    return register(node.current, kind);
  }, [register, kind]);
  return <div ref={node} className={className} data-wc-action-feedback-slot={kind} />;
}
