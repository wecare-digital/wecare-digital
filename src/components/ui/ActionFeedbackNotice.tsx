import React from 'react';
import ContextualFeedback, { type ContextualFeedbackKind } from './ContextualFeedback';
import { publicActionText } from '../../lib/publicActionNotices';

export type ActionFeedbackTone = 'success' | 'error' | 'warning' | 'info';

/** Compatibility adapter. All outcomes render the same contextual card. */
export default function ActionFeedbackNotice({ type, message, subtitle, onDismiss }: {
  type: ActionFeedbackTone; message: string; subtitle?: string; onDismiss?: () => void;
}) {
  const kind: ContextualFeedbackKind = type === 'success' ? 'saved'
    : type === 'error' || type === 'warning' ? 'retry'
      : message === publicActionText('processing') ? 'processing' : 'info';
  return <ContextualFeedback kind={kind} type={type} title={message} subtitle={subtitle || (kind === 'info' ? 'Information' : undefined)} onDismiss={onDismiss} />;
}
