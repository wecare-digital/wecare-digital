/**
 * EmptyState Component - WECARE.DIGITAL
 * Consistent empty state pattern for inner pages
 */

import React from 'react';
import Button from './Button';

import { glyphs } from '../../lib/iconGlyphs';
// Simple icon components for empty states
const EmptyIcons: Record<string, React.FC<{ size?: number }>> = {
  campaign: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.activity}</svg>
  ),
  message: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.message}</svg>
  ),
  contact: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  ),
  order: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.document}</svg>
  ),
  payment: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
      <line x1="1" y1="10" x2="23" y2="10" />
    </svg>
  ),
  call: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.phone}</svg>
  ),
  search: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.search}</svg>
  ),
  default: ({ size = 48 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{glyphs.info}</svg>
  ),
};

interface EmptyStateAction {
  label: string;
  onClick: () => void;
}

interface EmptyStateProps {
  icon?: keyof typeof EmptyIcons;
  title: string;
  description?: string;
  action?: EmptyStateAction;
  className?: string;
  /** 'error' announces as an alert; 'default' as a status. */
  tone?: 'default' | 'error';
  /** Tighter spacing for use inside cards and panels. */
  compact?: boolean;
  /** Set false for blocks present at first render so they are not extra live regions. */
  announce?: boolean;
}

const EmptyState: React.FC<EmptyStateProps> = ({
  icon = 'default',
  title,
  description,
  action,
  className = '',
  tone = 'default',
  compact = false,
  announce = true,
}) => {
  const IconComponent = EmptyIcons[icon] || EmptyIcons.default;

  return (
    <div className={`empty-state ${className}`} role={announce ? ( tone === 'error' ? 'alert' : 'status' ) : undefined} data-empty-tone={tone === 'error' ? 'error' : undefined} data-empty-compact={compact ? '' : undefined}>
      <div className="empty-state-icon" aria-hidden="true">
        <IconComponent size={48} />
      </div>
      <h3 className="empty-state-title">{title}</h3>
      {description && <p className="empty-state-description">{description}</p>}
      {action && (
        <Button variant="primary" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
};

export default EmptyState;
