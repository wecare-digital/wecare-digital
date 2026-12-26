import React from 'react';

export type StatusTone = 'neutral' | 'success' | 'pending' | 'info' | 'failed' | 'critical';
const paint: Record<StatusTone, {background: string; color: string}> = {
  neutral: {background:'var(--status-queued-bg)',color:'var(--text-muted)'},
  success: {background:'var(--status-read-bg)',color:'var(--status-read-fg)'},
  pending: {background:'var(--status-pending-bg)',color:'var(--status-pending-fg)'},
  info: {background:'var(--status-sent-bg)',color:'var(--status-sent-fg)'},
  failed: {background:'var(--status-failed-bg)',color:'var(--status-failed-fg)'},
  critical: {background:'var(--danger-light)',color:'var(--danger)'},
};
export interface StatusBadgeProps {
  children: React.ReactNode;
  tone?: StatusTone;
  title?: string;
  className?: string;
}
/** Domain adapters supply the meaning. Colour never substitutes for text. */
export default function StatusBadge({children,tone='neutral',title,className}:StatusBadgeProps) {
  return <span data-status-tone={tone} title={title} className={className} style={{
    display:'inline-flex',alignItems:'center',boxSizing:'border-box',minWidth:0,maxWidth:'100%',
    padding:'2px 8px',borderRadius:'var(--radius-full)',fontSize:'var(--text-xs)',
    fontWeight:600,lineHeight:1.5,overflowWrap:'normal',wordBreak:'normal',...paint[tone],
  }}>{children}</span>;
}
