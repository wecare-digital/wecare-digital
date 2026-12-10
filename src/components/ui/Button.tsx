/**
 * Button Component - WECARE.DIGITAL
 * Unified button system with variants, sizes, and optional icons
 * 
 * Variants: primary, secondary, ghost, danger, bare (structural controls with their own class layout)
 * Sizes: sm (44px), md (54px), lg (58px)
 * Icons: semantic circular action glyph at logical end
 */

import React from 'react';
import ActionGlyph from './ActionGlyph';
import { FieldGlyph } from './FieldFeedback';
import type { ActionStatus } from '../../hooks/useActionStatus';

// Icon components (Notion-style, stroke-based)
export const Icons: Record<string, React.FC<{ size: number }>> = {
  refresh: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 9a8 8 0 1 0 1 8M19 3v6h-6" />
    </svg>
  ),
  create: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
  close: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  search: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  ),
  chevronRight: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  ),
  chevronDown: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  ),
  edit: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H6.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C2 6.28 2 7.12 2 8.8v8.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C4.28 22 5.12 22 6.8 22h8.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C20 19.72 20 18.88 20 17.2V13M8 16h1.675c.489 0 .733 0 .963-.055.204-.05.4-.13.579-.24.201-.123.374-.296.72-.642L21.5 5.5a2.121 2.121 0 0 0-3-3l-9.563 9.563c-.346.346-.519.519-.642.72a2 2 0 0 0-.24.579c-.055.23-.055.474-.055.963z" />
    </svg>
  ),
  copy: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
    </svg>
  ),
  download: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />
    </svg>
  ),
  delete: ({ size }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6M3 6h18m-2 0-.701 10.52c-.106 1.583-.158 2.374-.499 2.98a3 3 0 0 1-1.298 1.215C16.56 21 15.767 21 14.182 21H9.818c-1.585 0-2.378 0-2.82-.285a3 3 0 0 1-1.298-1.215c-.341-.606-.393-1.397-.499-2.98L5 6m5 4.5v5m4-5v5" />
    </svg>
  ),
};

/** `bare` keeps the native button behaviour (type default, ref, busy guard) but adds no V6 action look.
 * Use it only for scrims, nav triggers, list rows, options and positioned glyph controls whose own class owns the layout. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'bare';
export type ButtonSize = 'sm' | 'md' | 'lg';
export type ButtonIcon = 'refresh' | 'create' | 'close' | 'search' | 'chevronRight' | 'chevronDown' | 'edit' | 'delete' | 'copy' | 'download';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ButtonIcon;
  iconOnly?: boolean;
  /** Set false for chips, segmented choices and list-row actions that carry no trailing action disc. */
  glyph?: boolean;
  ariaLabel?: string;
  loading?: boolean;
  /** V7 contextual result. Pair with useActionStatus; labels are caller-provided. */
  status?: ActionStatus;
  statusLabels?: Partial<Record<Exclude<ActionStatus, 'idle'>, string>>;
  children?: React.ReactNode;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconOnly = false,
  glyph = true,
  ariaLabel,
  loading: loadingProp = false,
  status = 'idle',
  statusLabels,
  disabled = false,
  children,
  className = '',
  type = 'button',
  onClick,
  ...props
}, ref) {
  const loading = loadingProp || status === 'processing';
  // A busy action stays focusable (aria-disabled + aria-busy) so keyboard and
  // screen-reader users keep their place; clicks and form submits are swallowed.
  const isDisabled = disabled;
  const busyBlocked = loading && !disabled;
  const handleClick: React.MouseEventHandler<HTMLButtonElement> = event => {
    if (busyBlocked) { event.preventDefault(); return; }
    onClick?.(event);
  };
  const statusLabel = status === 'idle' ? undefined : statusLabels?.[status];
  
  // Icon sizes based on button size
  const iconSizes: Record<ButtonSize, number> = {
    sm: 14,
    md: 16,
    lg: 18,
  };
  
  const iconSize = iconSizes[size];
  const IconComponent = icon ? Icons[icon] : null;

  const bare = variant === 'bare';
  // Build class names
  const classes = bare ? [ loading ? 'btn-loading' : '', className ].filter(Boolean).join(' ') : [
    'btn',
    `btn-${variant}`,
    `btn-${size}`,
    iconOnly ? 'btn-icon-only' : '',
    loading ? 'btn-loading' : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <button
      ref={ref}
      type={type}
      className={classes || undefined}
      data-wc-action={bare ? undefined : iconOnly ? 'icon' : variant === 'ghost' ? 'quiet' : variant}
      data-public-ui={bare ? undefined : ''}
      data-wc-action-size={bare ? undefined : size}
      data-wc-action-glyph-less={bare || glyph || iconOnly ? undefined : ''}
      data-wc-icon-tone={iconOnly ? (variant === 'ghost' ? 'quiet' : variant === 'danger' ? 'danger' : undefined) : undefined}
      data-wc-action-status={status === 'idle' ? undefined : status}
      aria-busy={loading || undefined}
      disabled={isDisabled}
      aria-disabled={busyBlocked || undefined}
      onClick={handleClick}
      aria-label={ariaLabel || undefined}
      title={ariaLabel || undefined}
      {...props}
    >
      {bare ? children : <>
      {!iconOnly && (statusLabel || children) && <span aria-live={statusLabel ? (status === 'failed' ? 'assertive' : 'polite') : undefined}>{statusLabel || children}</span>}
      {(bare || !glyph) && !iconOnly && status === 'idle' && !loading ? null : status === 'done' || status === 'failed'
        ? <span data-wc-action-glyph="" aria-hidden="true"><FieldGlyph state={status === 'done' ? 'valid' : 'invalid'} /></span>
        : <ActionGlyph busy={loading}>{IconComponent && <IconComponent size={iconSize} />}</ActionGlyph>}
      </>}
    </button>
  );
});

export default Button;
