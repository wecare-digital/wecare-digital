/**
 * Copy-to-clipboard controls for WhatsApp/Meta diagnostics.
 * Contextual feedback: the button label swaps to Copied (no floating toast).
 * The fbtrace_id never appears in a notification or a backend request.
 */
import React from 'react';
import { useActionCopy } from '../../hooks/useActionCopy';
import { CopyAnnouncer } from '../ui/ContextualFeedback';
import Button from '../ui/Button';

export const CopyToClipboardButton: React.FC<{
  text: string; label?: string; size?: 'sm' | 'md';
}> = ({ text, label = 'Copy', size = 'sm' }) => {
  const copy = useActionCopy();
  return (
    <span style={{display:'inline-flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
      <Button size={size} icon="copy" variant="secondary" onClick={() => { void copy(text); }}
        status={copy.isCopied(text) ? 'done' : copy.isFailed(text) ? 'failed' : 'idle'}
        statusLabels={{done:'Copied',failed:'Copy failed'}}>{label}</Button>
      <CopyAnnouncer copied={copy.isCopied(text)} failed={copy.isFailed(text)} />
    </span>
  );
};

// Meta error trace IDs may be copied to a support ticket; never toast the ID.
export const FbTraceIdCopy: React.FC<{ traceId?: string }> = ({ traceId }) => {
  if (!traceId) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#666' }}>
      <span>fbtrace_id:</span>
      <code style={{ background: '#f3f4f6', padding: '2px 6px', borderRadius: 4 }}>{traceId}</code>
      <CopyToClipboardButton text={traceId} label="Copy" />
    </div>
  );
};
